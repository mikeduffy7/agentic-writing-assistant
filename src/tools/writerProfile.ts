import Anthropic from '@anthropic-ai/sdk';
import type { ToolDefinition } from './types.js';
import { dataPath, readJsonFile, writeJsonFile } from './jsonStore.js';

interface TouchstoneAuthor {
    name: string;
    // What this author is actually good at. Deliberately per-technique:
    // writers are uneven, and recording "strong at X" prevents the agent
    // from holding one author up as a general-purpose model.
    strongAt: string;
}

interface WriterProfile {
    genre?: string;
    subgenres?: string[];
    touchstoneAuthors?: TouchstoneAuthor[];
    goals?: string[];
    updatedAt?: string;
}

const WRITER_PROFILE_PATH = dataPath('writer-profile.json');

const getWriterProfileSchema = {
    "name": "getWriterProfile",
    "description": "Read the author's profile - their genre, subgenres, touchstone authors (with what each one is specifically good at), and current craft goals. Call this at the start of any critique, practice, or teaching conversation so feedback is calibrated to the genre they actually write and the writers they actually measure themselves against.",
    "input_schema": {
        "type": "object",
        "properties": {},
        "required": []
    } as Anthropic.Tool.InputSchema,
};

function getWriterProfile() {
    return readJsonFile<WriterProfile>(WRITER_PROFILE_PATH, {});
}

export const getWriterProfileTool: ToolDefinition = {
    name: getWriterProfileSchema.name,
    description: getWriterProfileSchema.description,
    input_schema: getWriterProfileSchema.input_schema,
    execute: () => getWriterProfile(),
};

interface UpdateWriterProfileInput {
    genre?: string;
    subgenres?: string[];
    touchstoneAuthors?: TouchstoneAuthor[];
    goals?: string[];
}

const updateWriterProfileSchema = {
    "name": "updateWriterProfile",
    "description": "Create or update the author's profile. Every field is optional and only the fields you pass are changed - omitted fields keep their existing values. Use this when the user states or revises their genre, names a writer they want to be measured against, or describes a craft goal they're working on.",
    "input_schema": {
        "type": "object",
        "properties": {
            "genre": {
                "type": "string",
                "description": "The primary genre the author writes, e.g. 'horror'."
            },
            "subgenres": {
                "type": "array",
                "items": { "type": "string" },
                "description": "More specific modes within the genre, e.g. ['psychological', 'cosmic']. Replaces the existing list."
            },
            "touchstoneAuthors": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string", "description": "The author's name." },
                        "strongAt": {
                            "type": "string",
                            "description": "The specific techniques this author excels at, e.g. 'dread escalation, unreliable interiority'. Be specific rather than general - this is what makes them a useful comparison for some problems and not others."
                        }
                    },
                    "required": ["name", "strongAt"]
                },
                "description": "Writers the author wants their work measured against, each recorded with what they are specifically good at. Replaces the existing list."
            },
            "goals": {
                "type": "array",
                "items": { "type": "string" },
                "description": "Craft goals the author is currently working on, e.g. ['macro structure']. Replaces the existing list."
            }
        },
        "required": []
    } as Anthropic.Tool.InputSchema,
};

function updateWriterProfile(input: UpdateWriterProfileInput) {
    const existing = readJsonFile<WriterProfile>(WRITER_PROFILE_PATH, {});

    // Merge rather than replace: a call that only sets `genre` must not wipe
    // out touchstoneAuthors. Individual array fields DO replace wholesale,
    // which is what the schema descriptions promise.
    const profile: WriterProfile = {
        ...existing,
        ...(input.genre !== undefined && { genre: input.genre }),
        ...(input.subgenres !== undefined && { subgenres: input.subgenres }),
        ...(input.touchstoneAuthors !== undefined && { touchstoneAuthors: input.touchstoneAuthors }),
        ...(input.goals !== undefined && { goals: input.goals }),
        updatedAt: new Date().toISOString(),
    };

    writeJsonFile(WRITER_PROFILE_PATH, profile);
    return { status: 'saved', profile };
}

export const updateWriterProfileTool: ToolDefinition = {
    name: updateWriterProfileSchema.name,
    description: updateWriterProfileSchema.description,
    input_schema: updateWriterProfileSchema.input_schema,
    execute: (input) => updateWriterProfile(input),
};
