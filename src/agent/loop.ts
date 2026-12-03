import { createConversation } from './conversation.js';

/**
 * One-shot convenience wrapper: runs a single exchange in a throwaway
 * conversation. Use createConversation() directly for anything multi-turn -
 * a Socratic dialogue or a practice/critique/revise cycle needs the
 * conversation to persist between turns.
 */
export async function runAgentLoop(userMessage: string): Promise<string> {
    return createConversation().send(userMessage);
}
