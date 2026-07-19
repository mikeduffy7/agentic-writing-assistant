import type { ToolDefinition } from './types.js';
import { getStoryBibleTool, updateStoryBibleTool } from './storyBible.js';
import { getLearningProgressTool, updateLearningProgressTool } from './learningProgress.js';

export const tools: ToolDefinition[] = [
    getStoryBibleTool,
    updateStoryBibleTool,
    getLearningProgressTool,
    updateLearningProgressTool,
];
