import type { ToolDefinition } from './types.js';
import { getStoryBibleTool, updateStoryBibleTool } from './storyBible.js';
import { getLearningProgressTool, updateLearningProgressTool } from './learningProgress.js';
import { getWriterProfileTool, updateWriterProfileTool } from './writerProfile.js';
import { getPracticeLogTool, logPracticeSessionTool } from './practiceLog.js';

export const tools: ToolDefinition[] = [
    getStoryBibleTool,
    updateStoryBibleTool,
    getLearningProgressTool,
    updateLearningProgressTool,
    getWriterProfileTool,
    updateWriterProfileTool,
    getPracticeLogTool,
    logPracticeSessionTool,
];
