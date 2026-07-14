import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
const client = new Anthropic({
   apiKey: process.env['ANTHROPIC_API_KEY'],
});

interface AffordabilityInput {
    housePrice: number;
    downPaymentAmount: number;
    annualInterestRatePercent: number;
    closingCostEstimates?: number;
    monthlyBudget: number;
}

const loanTermYears = 30;
function calculateAffordability(input: AffordabilityInput) {
    const principal = input.housePrice - input.downPaymentAmount;
    const monthlyRate = (input.annualInterestRatePercent / 100) / 12;
    const totalPayments = loanTermYears * 12;

    if (monthlyRate === 0) { return principal / totalPayments };

    const ratePow = Math.pow(1 + monthlyRate, totalPayments);
    const monthlyPI = principal * (monthlyRate * ratePow) / (ratePow - 1);

    const result = Math.round(monthlyPI * 100) / 100; 

    return { estimatedMonthlyPayment: result, monthlyBudget: input.monthlyBudget, withinBudget: input.monthlyBudget > result, difference: input.monthlyBudget - result};
}

const userMessage = 'Can I afford a $450,000 house with a $50,000 down payment, a 6.5% interest rate, and a monthly budget of $3000?';
const tools: Anthropic.Tool[] = [
    {
        "name": "affordability",
        "description": "Based off of my downpayment, monthly budget supplied, the houses price, and legal terms of the loan, can I afford this house?",
        "input_schema": {
            "type": "object",
            "properties": {
                "housePrice": {
                    "type": "number",
                    "description": "the asking price for the house"
                },
                "downPaymentAmount": {
                    "type": "number",
                    "description": "the dollar amount being put down upfront to buy the house"
                },
                "annualInterestRatePercent": {
                    "type": "number",
                    "description": "the annual interest rate stated in the loan, as a percent"
                },
                "closingCostEstimates": {
                    "type": "number",
                    "description": "fees associated with inspections and closings"
                },
                "monthlyBudget": {
                    "type": "number",
                    "description": "the maximum amount the user can afford to spend on housing per month"
                },
                // for tool
                // "maintenanceBuffer": {
                //     "type": "number",
                //     "description": "an added cost for unexpected maintenance. often 3% of a houses purchase price, anually"
                // }
            },
            "required": ["housePrice", "downPaymentAmount", "annualInterestRatePercent", "monthlyBudget"]
        },
        
    }
];

function runTool(name: string, input: Record<string, unknown>) {
    if(name === "affordability") {
        return calculateAffordability(input as unknown as AffordabilityInput)
    }

    return { error: `Unknown tool: ${name}` };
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
                content: JSON.stringify(result),
                is_error: 'error' in result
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