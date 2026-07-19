import Anthropic from '@anthropic-ai/sdk';
import type { ToolDefinition } from './types.js';
import { dataPath, readJsonFile, writeJsonFile } from './jsonStore.js';

type PracticeMode = 'outline' | 'prose';
type PracticeAssessment = 'landed' | 'improving' | 'struggling';

interface PracticeSession {
    technique: string;
    mode: PracticeMode;
    exercise: string;
    attempt: string;
    critique: string;
    exemplar?: string;
    assessment: PracticeAssessment;
    createdAt: string;
}

interface PracticeLogFile {
    sessions: PracticeSession[];
}

const PRACTICE_LOG_PATH = dataPath('practice-log.json');

const getPracticeLogSchema = {
    "name": "getPracticeLog",
    "description": "Read past practice attempts - what technique was practiced, what the author wrote, and how it was assessed. Call this before setting a new exercise or giving critique, so you can spot patterns across attempts ('you pulled away from the reveal the same way last time') and see whether they are actually improving at a technique rather than judging each attempt in isolation. Returns the most recent sessions first.",
    "input_schema": {
        "type": "object",
        "properties": {
            "technique": {
                "type": "string",
                "description": "Case-insensitive substring to match against the technique practiced. Omit to return sessions across all techniques."
            },
            "limit": {
                "type": "number",
                "description": "Maximum number of sessions to return, most recent first. Defaults to 5."
            }
        },
        "required": []
    } as Anthropic.Tool.InputSchema,
};

interface GetPracticeLogInput {
    technique?: string;
    limit?: number;
}

function getPracticeLog(input: GetPracticeLogInput) {
    const { sessions } = readJsonFile<PracticeLogFile>(PRACTICE_LOG_PATH, { sessions: [] });
    const technique = input.technique?.toLowerCase();
    const matched = technique
        ? sessions.filter((s) => s.technique.toLowerCase().includes(technique))
        : sessions;

    const limit = input.limit ?? 5;
    // Stored oldest-first (append-only); return newest-first for relevance.
    const recent = matched.slice(-limit).reverse();
    return { sessions: recent, totalMatching: matched.length };
}

export const getPracticeLogTool: ToolDefinition = {
    name: getPracticeLogSchema.name,
    description: getPracticeLogSchema.description,
    input_schema: getPracticeLogSchema.input_schema,
    execute: (input) => getPracticeLog(input),
};

interface LogPracticeSessionInput {
    technique: string;
    mode: PracticeMode;
    exercise: string;
    attempt: string;
    critique: string;
    exemplar?: string;
    assessment: PracticeAssessment;
}

const logPracticeSessionSchema = {
    "name": "logPracticeSession",
    "description": "Record one completed practice exchange after you have critiqued the author's attempt. This log is append-only history, not current state - it exists so later sessions can compare a new attempt against earlier ones at the same technique and show real progression. Log the author's actual text, not a paraphrase.",
    "input_schema": {
        "type": "object",
        "properties": {
            "technique": {
                "type": "string",
                "description": "The specific technique practiced, e.g. 'withholding the monster' or 'act two midpoint reversal'. Keep naming consistent across sessions so progression on the same technique can be tracked."
            },
            "mode": {
                "type": "string",
                "enum": ["outline", "prose"],
                "description": "'outline' if the author wrote beats, 'prose' if they wrote the actual passage."
            },
            "exercise": {
                "type": "string",
                "description": "The exercise you set, including its constraint."
            },
            "attempt": {
                "type": "string",
                "description": "The author's actual attempt, verbatim. Not a summary - comparing attempt one to attempt three is the point of this log."
            },
            "critique": {
                "type": "string",
                "description": "Summary of the feedback you gave: what landed, what didn't, and which structural choice caused each."
            },
            "exemplar": {
                "type": "string",
                "description": "The published work or author you compared against for this specific technique, and briefly why that one. Omit if no comparison was drawn."
            },
            "assessment": {
                "type": "string",
                "enum": ["landed", "improving", "struggling"],
                "description": "How the attempt actually went. Base this on the writing itself, not on encouragement."
            }
        },
        "required": ["technique", "mode", "exercise", "attempt", "critique", "assessment"]
    } as Anthropic.Tool.InputSchema,
};

function logPracticeSession(input: LogPracticeSessionInput) {
    const data = readJsonFile<PracticeLogFile>(PRACTICE_LOG_PATH, { sessions: [] });

    // Append-only, unlike the other stores here. The story bible and learning
    // tracker answer "what is currently true" (so they upsert); this answers
    // "how has this changed over time", which needs the history kept.
    const session: PracticeSession = {
        technique: input.technique,
        mode: input.mode,
        exercise: input.exercise,
        attempt: input.attempt,
        critique: input.critique,
        ...(input.exemplar !== undefined && { exemplar: input.exemplar }),
        assessment: input.assessment,
        createdAt: new Date().toISOString(),
    };

    data.sessions.push(session);
    writeJsonFile(PRACTICE_LOG_PATH, data);

    const priorAtTechnique = data.sessions.filter(
        (s) => s.technique.toLowerCase() === input.technique.toLowerCase()
    ).length - 1;

    return { status: 'logged', session, priorAttemptsAtThisTechnique: priorAtTechnique };
}

export const logPracticeSessionTool: ToolDefinition = {
    name: logPracticeSessionSchema.name,
    description: logPracticeSessionSchema.description,
    input_schema: logPracticeSessionSchema.input_schema,
    execute: (input) => logPracticeSession(input),
};
