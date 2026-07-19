import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Single source of truth for "where is the project root".
//
// Anything resolved against process.cwd() breaks the moment the tool is run
// from somewhere other than the project directory - which is exactly how a
// writer would use it, invoking it from wherever their manuscript lives.
// That failure is silent for data files (you get a second, empty store) and
// loud for .env (no API key), so both resolve from here instead.
//
// This file lives at <root>/src/, hence '..'.
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DATA_DIR = path.join(PROJECT_ROOT, 'data');

export const ENV_PATH = path.join(PROJECT_ROOT, '.env');
