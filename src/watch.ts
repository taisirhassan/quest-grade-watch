import { compareGrades, type GradeEvent } from './grades.ts';
import { queueAlert } from './notify.ts';
import { platform } from './platform/index.ts';
import type { Config, ReadResult, State } from './types.ts';

const FAILURES_BEFORE_ALERT = 4;
const REMIND_MS = 24 * 60 * 60 * 1000;

export const newState = (): State => ({
  grades: null, pending: null, done: false, failures: 0, problemAlerts: {}, loggedInAt: null, lastOkAt: null, outbox: [],
});

/** Each alert is about one course only. */
function describe({ course, description, grade, previous }: GradeEvent, showGrades: boolean) {
  const action = previous ? 'changed' : 'posted';
  const name = description || course;
  if (!showGrades) return { title: `${course} grade ${action}`, message: `${name}. Open Quest to see it.` };
  return { title: `${course}: ${previous ? `${previous} → ${grade}` : grade}`, message: `${name} grade ${action}.` };
}

type AlertConfig = Pick<Config, 'watch' | 'showGrades' | 'ntfyTopic'>;

/** Update state from one read of Quest and queue any alerts. Returns a log line. */
export function applyResult(state: State, result: ReadResult, config: AlertConfig, now = Date.now()): string {
  if (result.status === 'ok') {
    const compared = compareGrades(state.grades, result.rows, config.watch);
    if (compared.problem !== null) return applyResult(state, { status: 'error', reason: compared.problem }, config, now);
    const { events, grades, pending } = compared;
    const done = !pending.length;
    const firstRead = !state.grades;
    Object.assign(state, { grades, pending, done, failures: 0, problemAlerts: {}, lastOkAt: now });
    // A problem alert that never got through is out of date now.
    state.outbox = state.outbox.filter((alert) => !alert.untilGoodRead);
    for (const event of events) queueAlert(state, config, { ...describe(event, config.showGrades), priority: 4 });
    if (done && !firstRead) queueAlert(state, config, { title: 'All grades are in', message: 'Nothing left to check.' });
    return `ok: ${events.map((e) => `${e.course} ${e.previous ? 'changed' : 'posted'}`).join(', ') || 'no change'}`;
  }

  state.failures += 1;
  const needsLogin = result.status === 'login';
  // Each kind of problem has its own reminder clock: only a login alert says how to fix a logout.
  const lastAlert = state.problemAlerts[result.status];
  const due = lastAlert === undefined || now - lastAlert >= REMIND_MS;
  if (due && (needsLogin || state.failures >= FAILURES_BEFORE_ALERT)) {
    state.problemAlerts[result.status] = now;
    const text = needsLogin
      ? { title: 'Quest needs you to log in', message: `Your grades can't be read until you do. ${platform.loginHowto}` }
      : { title: 'Quest grade checks are failing', message: 'Check Quest yourself for now. Details are in watch.log.' };
    queueAlert(state, config, { ...text, untilGoodRead: true });
  }
  return result.status === 'login' ? 'login needed' : `error: ${result.reason}`;
}
