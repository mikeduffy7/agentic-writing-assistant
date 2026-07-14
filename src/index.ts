import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
   apiKey: process.env['ANTHROPIC_API_KEY'],
});

const userMessage = 'Whats the time of day in boston, MA';
const tools: Anthropic.Tool[] = [
    {
        "name": "get_time_of_day",
        "description": "This is a test tool that will return the time of day",
        "input_schema": {
            "type": "object",
            "properties": {
                "location": {
                    "type": "string",
                    "description": "where in the world I am"
                }
            }
        }
    }
];

function runTool(name: string, input: Record<string, unknown>) {
    if(name === "get_time_of_day") {
        return { time: "7:25PM" };
    }
    return { error: `Unknown Tool: ${name}` }
}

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

    messages.push({role: "assistant", content: response.content});
    messages.push({
        role: "user",
        content: [
            {
                type: "tool_result",
                tool_use_id: toolUse.id,
                content: JSON.stringify(result)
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