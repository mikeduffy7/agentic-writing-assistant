import Anthropic from '@anthropic-ai/sdk';
import path from 'node:path';
import type { ToolDefinition } from './types.js';
import { readJsonFile, writeJsonFile } from './jsonStore.js';

type EntryCategory = 'character' | 'place' | 'fact' | 'event' | 'other';

interface StoryBibleEntry {
    category: EntryCategory;
    name: string;
    details: string;
    createdAt: string;
    updatedAt: string;
}

interface StoryBibleFile {
    entries: StoryBibleEntry[];
}

const STORY_BIBLE_PATH = path.resolve('data', 'story-bible.json');

interface GetStoryBibleInput {
    category?: EntryCategory;
    search?: string;
}

const getStoryBibleSchema = {
    "name": "getStoryBible",
    "description": "Read entries from the story bible - the persisted store of characters, places, and established facts for this story. Call this before writing new material to check established canon, or to answer questions about what has already been established. Returns all entries by default.",
    "input_schema": {
        "type": "object",
        "properties": {
            "category": {
                "type": "string",
                "enum": ["character", "place", "fact", "event", "other"],
                "description": "Only return entries in this category. Omit to return entries from every category."
            },
            "search": {
                "type": "string",
                "description": "Case-insensitive substring to match against each entry's name or details. Omit to return all entries (optionally filtered by category)."
            }
        },
        "required": []
    } as Anthropic.Tool.InputSchema,
};

function getStoryBible(input: GetStoryBibleInput) {
    const { entries } = readJsonFile<StoryBibleFile>(STORY_BIBLE_PATH, { entries: [] });
    const search = input.search?.toLowerCase();
    const filtered = entries.filter((e) => {
        if (input.category && e.category !== input.category) return false;
        if (search && !e.name.toLowerCase().includes(search) && !e.details.toLowerCase().includes(search)) return false;
        return true;
    });
    return { entries: filtered };
}

export const getStoryBibleTool: ToolDefinition = {
    name: getStoryBibleSchema.name,
    description: getStoryBibleSchema.description,
    input_schema: getStoryBibleSchema.input_schema,
    execute: (input) => getStoryBible(input),
};

interface UpdateStoryBibleInput {
    category: EntryCategory;
    name: string;
    details: string;
}

const updateStoryBibleSchema = {
    "name": "updateStoryBible",
    "description": "Add a new entry to the story bible, or update an existing one. Use this whenever the user establishes a new character, place, fact, or event about the story world, or corrects/expands an existing entry. Matches an existing entry by category + name (case-insensitive) and overwrites its details if found; otherwise creates a new entry.",
    "input_schema": {
        "type": "object",
        "properties": {
            "category": {
                "type": "string",
                "enum": ["character", "place", "fact", "event", "other"],
                "description": "What kind of story-bible entry this is."
            },
            "name": {
                "type": "string",
                "description": "The name of the character or place, or a short label for the fact/event being recorded."
            },
            "details": {
                "type": "string",
                "description": "The information to store about this entry. Replaces any previously stored details for this name/category."
            }
        },
        "required": ["category", "name", "details"]
    } as Anthropic.Tool.InputSchema,
};

function updateStoryBible(input: UpdateStoryBibleInput) {
    const data = readJsonFile<StoryBibleFile>(STORY_BIBLE_PATH, { entries: [] });
    const now = new Date().toISOString();
    const idx = data.entries.findIndex(
        (e) => e.category === input.category && e.name.toLowerCase() === input.name.toLowerCase()
    );

    let entry: StoryBibleEntry;
    let status: 'created' | 'updated';
    const existing = idx === -1 ? undefined : data.entries[idx];
    if (existing === undefined) {
        entry = { category: input.category, name: input.name, details: input.details, createdAt: now, updatedAt: now };
        data.entries.push(entry);
        status = 'created';
    } else {
        entry = { ...existing, details: input.details, updatedAt: now };
        data.entries[idx] = entry;
        status = 'updated';
    }

    writeJsonFile(STORY_BIBLE_PATH, data);
    return { status, entry };
}

export const updateStoryBibleTool: ToolDefinition = {
    name: updateStoryBibleSchema.name,
    description: updateStoryBibleSchema.description,
    input_schema: updateStoryBibleSchema.input_schema,
    execute: (input) => updateStoryBible(input),
};
