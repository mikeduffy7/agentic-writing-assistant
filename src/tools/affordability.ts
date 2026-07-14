import Anthropic from '@anthropic-ai/sdk';
import type { ToolDefinition } from './types.js';

interface AffordabilityInput {
    housePrice: number;
    downPaymentAmount: number;
    annualInterestRatePercent: number;
    closingCostEstimates?: number;
    monthlyBudget: number;
}

const affordabilityToolSchema = {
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
    } as Anthropic.Tool.InputSchema, 
};

const loanTermYears = 30;
function calculateAffordability(input: AffordabilityInput) {
    const principal = input.housePrice - input.downPaymentAmount;
    const monthlyRate = (input.annualInterestRatePercent / 100) / 12;
    const totalPayments = loanTermYears * 12;

    if (monthlyRate === 0) {
        const flatPayment = Math.round((principal / totalPayments) * 100) / 100;
        return { estimatedMonthlyPayment: flatPayment, monthlyBudget: input.monthlyBudget, withinBudget: input.monthlyBudget > flatPayment, difference: input.monthlyBudget - flatPayment };
    }

    const ratePow = Math.pow(1 + monthlyRate, totalPayments);
    const monthlyPI = principal * (monthlyRate * ratePow) / (ratePow - 1);

    const result = Math.round(monthlyPI * 100) / 100; 

    return { estimatedMonthlyPayment: result, monthlyBudget: input.monthlyBudget, withinBudget: input.monthlyBudget > result, difference: input.monthlyBudget - result};
}

export const affordabilityTool: ToolDefinition = {
    name: affordabilityToolSchema.name,
    description: affordabilityToolSchema.description,
    input_schema: affordabilityToolSchema.input_schema,
    execute: (input) => calculateAffordability(input)
};