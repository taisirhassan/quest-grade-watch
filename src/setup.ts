import { confirm, group, text, type CommonOptions } from '@clack/prompts';
import { newTopic } from './config.ts';
import { ConfigSchema, type Config } from './types.ts';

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

/** Ask for everything needed. An existing private phone topic is kept, so the phone stays subscribed. */
export async function askSettings(old: Config | null, browser: Config['browser'], now = new Date(), io: CommonOptions = {}): Promise<Config> {
  const suggested = likelyTerm(now);
  const { term, watch, phone, showGrades } = await group({
    term: () => text({
      ...io,
      message: 'Which term?',
      placeholder: suggested,
      defaultValue: suggested,
      validate: (value) => (value && !parseTerm(value) ? 'Type a season and year, such as Fall 2026.' : undefined),
    }),
    watch: () => text({
      ...io,
      message: 'Which courses? Leave empty for all of them.',
      placeholder: 'CS 135, MATH 137',
      defaultValue: '',
      validate: (value) => (value && !parseCourses(value) ? 'Type course codes separated by commas, such as CS 135, MATH 137.' : undefined),
    }),
    phone: () => confirm({ ...io, message: 'Send alerts to your phone too, with the free ntfy app?', initialValue: false }),
    showGrades: () => confirm({ ...io, message: 'Show the grade itself in alerts?' }),
  }, { onCancel: () => { throw new Error('Setup cancelled. Nothing was changed.'); } });
  return ConfigSchema.parse({
    ...old,
    term: parseTerm(term),
    watch: parseCourses(watch),
    browser,
    showGrades,
    ntfyTopic: phone ? old?.ntfyTopic ?? newTopic() : null,
  });
}
