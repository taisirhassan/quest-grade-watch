import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const SQLITE_BUSY = 5;
const REPAIR = 'Fix the file, or delete it and run "npm start".';

/** Saved data that matches the schema, or null when the file does not exist. Anything else throws. */
export function readSaved<Schema extends z.ZodType>(path: string, schema: Schema): z.infer<Schema> | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return null;
    throw error;
  }
  let saved: unknown;
  try {
    saved = JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON. ${REPAIR}`);
  }
  const result = schema.safeParse(saved);
  if (!result.success) throw new Error(`${path} has a problem:\n${z.prettifyError(result.error)}\n${REPAIR}`);
  return result.data;
}

const hasCode = (error: unknown, code: string) => error instanceof Error && 'code' in error && error.code === code;

/** Write a file only this user can read, replacing any old one atomically. */
export function writePrivate(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  // A fixed name means a copy left by a crash is overwritten next time, not piled up.
  const temp = tempFor(path);
  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, path);
}

export const tempFor = (path: string) => `${path}.tmp`;
export const writeJson = (path: string, value: unknown) => writePrivate(path, `${JSON.stringify(value, null, 2)}\n`);

/**
 * Take the lock and return its release function, or null if it is already held.
 * SQLite locks files on every system, and the lock ends with the process, so a crash cannot leave it stuck.
 */
export function acquireLock(path: string): (() => void) | null {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path, { timeout: 0 });
  try {
    database.exec('BEGIN EXCLUSIVE');
    return () => database.close();
  } catch (error) {
    database.close();
    if (error instanceof Error && 'errcode' in error && error.errcode === SQLITE_BUSY) return null;
    throw error;
  }
}

/** Delete a file or folder. A browser that just closed can hold its files for a moment on Windows. */
export const remove = (path: string) => rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
