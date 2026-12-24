import { newTopic } from './config.ts';
import { ConfigSchema, type Config } from './types.ts';

export type Ask = (question: string) => Promise<string>;

/** The term most likely to be awaiting grades: marks for a term keep posting into the month after it. */
export function likelyTerm(now: Date): string {
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1);
  const season = ['Winter', 'Spring', 'Fall'][Math.floor(lastMonth.getMonth() / 4)];
  return `${season} ${lastMonth.getFullYear()}`;
}

export function parseTerm(text: string): string | null {
  const [, season, year] = /^(winter|spring|fall)\s+(\d{4})$/i.exec(text.trim()) ?? [];
  return season && year ? `${season[0]?.toUpperCase()}${season.slice(1).toLowerCase()} ${year}` : null;
}

/** "cs135, Math 137" becomes ["CS 135", "MATH 137"]. Null when any part is not a course code. */
export function parseCourses(text: string): string[] | null {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  const courses = parts.map((part) => /^([a-z]+)\s*(\d+[a-z]*)$/i.exec(part));
  if (courses.includes(null)) return null;
  return [...new Set(courses.map((match) => `${match?.[1]} ${match?.[2]}`.toUpperCase()))];
}

const parseYesNo = (text: string): boolean | null => {
  if (/^y(es)?$/i.test(text.trim())) return true;
  return /^no?$/i.test(text.trim()) ? false : null;
};

async function askUntil<T>(ask: Ask, question: string, fallback: T, parse: (text: string) => T | null): Promise<T> {
  for (;;) {
    const text = await ask(question);
    if (!text.trim()) return fallback;
    const value = parse(text);
    if (value !== null) return value;
    question = `Sorry, I didn't understand that. ${question.replace(/^Sorry.*?that\. /, '')}`;
  }
}

/** Ask for everything needed. An existing private phone topic is kept, so the phone stays subscribed. */
export async function askSettings(ask: Ask, old: Config | null, browser: Config['browser'], now = new Date()): Promise<Config> {
  const suggested = likelyTerm(now);
  const term = await askUntil(ask, `Term to watch [${suggested}]: `, suggested, parseTerm);
  const watch = await askUntil(ask, 'Courses, such as CS 135, MATH 137 [all of them]: ', [], parseCourses);
  const phone = await askUntil(ask, 'Send alerts to your phone too, with the free ntfy app? [y/N]: ', false, parseYesNo);
  const showGrades = await askUntil(ask, 'Show the grade itself in alerts? [Y/n]: ', true, parseYesNo);
  const ntfyTopic = phone ? old?.ntfyTopic ?? newTopic() : null;
  return ConfigSchema.parse({ ...old, term, watch, browser, showGrades, ntfyTopic });
}
