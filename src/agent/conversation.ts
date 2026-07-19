import Anthropic from '@anthropic-ai/sdk';
import { client } from '../client.js';
import { tools } from '../tools/index.js';
import { SYSTEM_PROMPT } from './systemPrompt.js';

const toolMap = new Map(tools.map(t => [t.name, t]));
function runTool(name: string, input: Record<string, unknown>) {
    const tool = toolMap.get(name);
    if (tool === undefined) {
        return { error: `Unknown tool: ${name}` };
    }

    return tool.execute(input);
}

const webSearchTool: Anthropic.ToolUnion = {
    type: 'web_search_20260209',
    name: 'web_search',
    max_uses: 5,
};

const apiTools: Anthropic.ToolUnion[] = [...tools, webSearchTool];

/**
 * A single ongoing conversation. `messages` lives in the closure and persists
 * across send() calls - it IS the whole state of the world, since the API is
 * stateless and every request replays the full transcript.
 *
 * This is the primitive; runAgentLoop() in loop.ts is a one-shot wrapper over
 * it for scripts that only need a single exchange.
 */
export function createConversation() {
    const messages: Anthropic.MessageParam[] = [];

    // Note: disable_parallel_tool_use is deliberately NOT set. The API
    // rejects it outright ("cannot be used with programmatic tool calling")
    // once web_search_20260209's dynamic filtering is in the tools array,
    // since that filtering runs as code execution under the hood. That
    // means Claude may legitimately return multiple tool_use blocks in one
    // response, so all of them must be handled per turn (see below) rather
    // than assuming just one.
    const send = () => client.messages.create({
        model: "claude-sonnet-5",
        max_tokens: 8192,
        system: SYSTEM_PROMPT,
        tools: apiTools,
        tool_choice: { type: "auto" },
        messages
    });

    async function sendMessage(userMessage: string): Promise<string> {
        messages.push({ role: "user", content: userMessage });

        let response = await send();

        while (response.stop_reason === "tool_use" || response.stop_reason === "pause_turn") {
            messages.push({ role: "assistant", content: response.content });

            if (response.stop_reason === "pause_turn") {
                // Server-side tool (web_search) hit its internal round-trip cap.
                // Re-send unchanged - no tool_result, no synthetic "Continue"
                // message - the API detects the trailing server_tool_use block
                // and resumes the same turn automatically.
                response = await send();
                continue;
            }

            const toolUses = response.content.filter(
                (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
            );

            // All tool_results for this turn must go back in a single user
            // message - splitting them across messages silently trains Claude
            // to stop making parallel calls.
            const toolResults: Anthropic.ToolResultBlockParam[] = toolUses.map((toolUse) => {
                const result = runTool(toolUse.name, toolUse.input as Record<string, unknown>);
                const isError = typeof result === 'object' && result !== null && 'error' in result;
                return {
                    type: "tool_result",
                    tool_use_id: toolUse.id,
                    content: JSON.stringify(result),
                    is_error: isError
                };
            });

            messages.push({ role: "user", content: toolResults });

            response = await send();
        }

        // The assistant's final turn has to go into the transcript too, or the
        // next send() would replay a history where Claude never answered.
        messages.push({ role: "assistant", content: response.content });

        return response.content
            .filter((block): block is Anthropic.TextBlock => block.type === "text")
            .map(block => block.text)
            .join('\n');
    }

    return {
        send: sendMessage,
        getMessages: () => messages,
    };
}
