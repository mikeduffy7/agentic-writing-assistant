import Anthropic from '@anthropic-ai/sdk';

export interface ToolDefinition {
    name: string;
    description: string;
    input_schema: Anthropic.Tool.InputSchema;
    execute: (input: any) => unknown;
}