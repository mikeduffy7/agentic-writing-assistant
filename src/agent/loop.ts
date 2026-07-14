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




export async function runAgentLoop(userMessage: string) {
    const messages: Anthropic.MessageParam[] = [
        {
            role: "user",
            content: userMessage
        },
    ];

    let response = await client.messages.create({
        model: "claude-sonnet-5",
        max_tokens: 1024,
        tools,
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages
    });

    while(response.stop_reason === "tool_use") {
        const toolUse = response.content.find(
            (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
        )!;
        const result = runTool(toolUse.name, toolUse.input as Record<string, unknown>);
        const isError = typeof result === 'object' && result !== null && 'error' in result;
    
        messages.push({role: "assistant", content: response.content});
        messages.push({
            role: "user",
            content: [
                {
                    type: "tool_result",
                    tool_use_id: toolUse.id,
                    content: JSON.stringify(result),
                    is_error: isError
                }
            ],
        });
    
        response = await client.messages.create({
            model: 'claude-sonnet-5',
            max_tokens: 1024,
            tools,
            tool_choice: { type: "auto", disable_parallel_tool_use: true },
            messages
        });
    }
    
    for(const block of response.content) {
        if(block.type === "text") {
            console.log(block.text)
        }
    }
}