import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../paths.js';

export function dataPath(filename: string): string {
    return path.join(DATA_DIR, filename);
}

export function readJsonFile<T>(filePath: string, fallback: T): T {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf-8')) as T;
}

export function writeJsonFile<T>(filePath: string, data: T): void {
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}
