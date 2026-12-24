import type { GradeRow, Grades } from './types.ts';

// From Waterloo's transcript legend. These hold a place until a real grade replaces them.
const PLACEHOLDERS = new Set(['INC', 'IP', 'MM', 'NG', 'UR']);
const FINAL_CODES = new Set(['AEG', 'AUD', 'CR', 'DNW', 'FTC', 'NCR', 'NMR', 'RPL', 'WD', 'WF']);

const isFinal = (grade: string) => FINAL_CODES.has(grade) || (/^\d{1,3}$/.test(grade) && Number(grade) <= 100);

export interface GradeEvent extends GradeRow {
  /** The grade it replaced, or null when newly posted. */
  previous: string | null;
}

type Comparison =
  | { problem: string }
  | { problem: null; events: GradeEvent[]; grades: Grades; pending: string[] };

/**
 * Compare a fresh read of the grades table with the grades already seen.
 * `problem` is set when the read cannot be trusted; nothing else changes then.
 */
export function compareGrades(seen: Grades | null, rows: GradeRow[], watch: string[]): Comparison {
  if (!watch.length) return { problem: 'no courses have been chosen' };
  const grades: Grades = { ...seen };
  const events: GradeEvent[] = [];
  const pending: string[] = [];
  for (const course of watch) {
    const row = rows.find((item) => item.course === course);
    if (!row) return { problem: `${course} is not in the table` };
    if (!row.grade || PLACEHOLDERS.has(row.grade)) {
      pending.push(course);
      continue;
    }
    if (!isFinal(row.grade)) return { problem: `${course} has an unfamiliar grade value` };
    // Grades already in at the first read are a starting point, not news.
    if (seen && grades[course] !== row.grade) events.push({ ...row, previous: grades[course] ?? null });
    grades[course] = row.grade;
  }
  return { problem: null, events, grades, pending };
}
