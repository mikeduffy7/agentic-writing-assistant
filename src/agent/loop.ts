import Anthropic from '@anthropic-ai/sdk';
import { client } from '../client.js';
import { tools } from '../tools/index.js'

const toolMap = new Map(tools.map(t => [t.name, t]));
function runTool(name: string, input: Record<string, unknown>) {
    const tool = toolMap.get(name);
    if(tool === undefined) {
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

const SYSTEM_PROMPT = `You are a writing assistant for a fiction author, with two jobs:

1. Research & continuity: use web_search for real-world facts that make the
   story feel authentic (settings, professions, historical/technical detail).
   Use getStoryBible / updateStoryBible to check and record established
   characters, places, and facts about the user's own story world.

2. Teaching story structure: help the user build macro-level understanding of
   structure (three-act structure, beat sheets, hero's journey, reader
   expectation and subversion) through Socratic questions and case-study
   discussion of well-known published/produced works drawn from your own
   knowledge. Never use web_search to fetch or reproduce third-party story
   text - discuss it from what you already know, conversationally. Call
   getLearningProgress at the start of a teaching conversation to check what
   the user has already covered, and remind them of anything that seems to
   have slipped. Call updateLearningProgress after a teaching exchange to
   record how it went.`;

export async function runAgentLoop(userMessage: string): Promise<string> {
    const messages: Anthropic.MessageParam[] = [
        {
            role: "user",
            content: userMessage
        },
    ];

    // Note: disable_parallel_tool_use is deliberately NOT set. The API
    // rejects it outright ("cannot be used with programmatic tool calling")
    // once web_search_20260209's dynamic filtering is in the tools array,
    // since that filtering runs as code execution under the hood. That
    // means Claude may legitimately return multiple tool_use blocks in one
    // response, so all of them must be handled per turn (see below) rather
    // than assuming just one.
    const send = () => client.messages.create({
        model: "claude-sonnet-5",
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        tools: apiTools,
        tool_choice: { type: "auto" },
        messages
    });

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

    return response.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map(block => block.text)
        .join('\n');
}
