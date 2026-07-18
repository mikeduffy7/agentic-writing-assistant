import Anthropic from '@anthropic-ai/sdk';
import path from 'node:path';
import type { ToolDefinition } from './types.js';
import { readJsonFile, writeJsonFile } from './jsonStore.js';

type UnderstandingLevel = 'introduced' | 'developing' | 'solid';

interface LearningConcept {
    name: string;
    understanding: UnderstandingLevel;
    notes: string;
    lastDiscussed: string;
    timesDiscussed: number;
}

interface LearningProgressFile {
    concepts: LearningConcept[];
}

const LEARNING_PROGRESS_PATH = path.resolve('data', 'learning-progress.json');

interface GetLearningProgressInput {
    name?: string;
    understanding?: UnderstandingLevel;
}

const getLearningProgressSchema = {
    "name": "getLearningProgress",
    "description": "Read your tracked progress on story-structure concepts covered in past teaching sessions - what's been introduced, how well it stuck, and notes on recurring blind spots. Call this at the start of a structure-teaching conversation to check what's already been covered before introducing something new, and to decide whether to remind the user of a concept they seem to have forgotten.",
    "input_schema": {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "Case-insensitive substring to match against a concept's name. Omit to return all tracked concepts."
            },
            "understanding": {
                "type": "string",
                "enum": ["introduced", "developing", "solid"],
                "description": "Only return concepts at this understanding level. Omit to return concepts at every level."
            }
        },
        "required": []
    } as Anthropic.Tool.InputSchema,
};

function getLearningProgress(input: GetLearningProgressInput) {
    const { concepts } = readJsonFile<LearningProgressFile>(LEARNING_PROGRESS_PATH, { concepts: [] });
    const name = input.name?.toLowerCase();
    const filtered = concepts.filter((c) => {
        if (input.understanding && c.understanding !== input.understanding) return false;
        if (name && !c.name.toLowerCase().includes(name)) return false;
        return true;
    });
    return { concepts: filtered };
}

export const getLearningProgressTool: ToolDefinition = {
    name: getLearningProgressSchema.name,
    description: getLearningProgressSchema.description,
    input_schema: getLearningProgressSchema.input_schema,
    execute: (input) => getLearningProgress(input),
};

interface UpdateLearningProgressInput {
    name: string;
    understanding: UnderstandingLevel;
    notes: string;
}

const updateLearningProgressSchema = {
    "name": "updateLearningProgress",
    "description": "Record or update your tracked understanding of a story-structure concept after discussing it with the user. Use this after a teaching exchange - a Socratic dialogue, a case-study breakdown, or feedback tied to a structural principle - to log what was covered, how well the user seemed to grasp it, and any specific notes on where they struggled. Matches an existing concept by name (case-insensitive) and updates it if found; otherwise creates a new tracked concept.",
    "input_schema": {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "The story-structure concept being tracked, e.g. 'three-act structure' or 'reader expectation and subversion'."
            },
            "understanding": {
                "type": "string",
                "enum": ["introduced", "developing", "solid"],
                "description": "Your assessment of how well the user currently grasps this concept, based on this conversation."
            },
            "notes": {
                "type": "string",
                "description": "Specific observations - what clicked, what didn't, recurring confusion, a good example that landed. Replaces any previously stored notes for this concept."
            }
        },
        "required": ["name", "understanding", "notes"]
    } as Anthropic.Tool.InputSchema,
};

function updateLearningProgress(input: UpdateLearningProgressInput) {
    const data = readJsonFile<LearningProgressFile>(LEARNING_PROGRESS_PATH, { concepts: [] });
    const now = new Date().toISOString();
    const idx = data.concepts.findIndex((c) => c.name.toLowerCase() === input.name.toLowerCase());

    let concept: LearningConcept;
    let status: 'created' | 'updated';
    const existing = idx === -1 ? undefined : data.concepts[idx];
    if (existing === undefined) {
        concept = {
            name: input.name,
            understanding: input.understanding,
            notes: input.notes,
            lastDiscussed: now,
            timesDiscussed: 1,
        };
        data.concepts.push(concept);
        status = 'created';
    } else {
        concept = {
            ...existing,
            understanding: input.understanding,
            notes: input.notes,
            lastDiscussed: now,
            timesDiscussed: existing.timesDiscussed + 1,
        };
        data.concepts[idx] = concept;
        status = 'updated';
    }

    writeJsonFile(LEARNING_PROGRESS_PATH, data);
    return { status, concept };
}

export const updateLearningProgressTool: ToolDefinition = {
    name: updateLearningProgressSchema.name,
    description: updateLearningProgressSchema.description,
    input_schema: updateLearningProgressSchema.input_schema,
    execute: (input) => updateLearningProgress(input),
};
