import { paths } from './config.ts';
import { acquireLock, readSaved, remove, tempFor, writeJson } from './files.ts';
import { deliverAlerts } from './notify.ts';
import { applyResult, newState } from './watch.ts';
import { StateSchema, type Config, type Log, type ReadResult, type Senders, type State } from './types.ts';

export const loadState = (): State => readSaved(paths.state, StateSchema) ?? newState();

interface RunOptions {
  login: boolean;
  visit: () => Promise<ReadResult>;
  schedule: { start: () => void; stop: () => void };
  log: Log;
  via?: Senders;
}

/**
 * One visit to Quest, from reading grades to sending alerts and updating the schedule.
 * Returns null when another run is in progress.
 */
export async function runOnce(
  config: Config,
  { login, visit, via, schedule, log }: RunOptions,
): Promise<{ state: State; ok: boolean; summary: string } | null> {
  const release = acquireLock(paths.lock);
  if (!release) {
    log('skipped: another check or login is running');
    return null;
  }
  const state = loadState();
  const save = () => writeJson(paths.state, state);
  let ok = state.done;
  let summary = 'already finished';
  let finished = false;
  try {
    if (!state.done) {
      summary = applyResult(state, await visit(), config);
      ok = state.failures === 0;
      if (login && ok) state.loggedInAt = Date.now();
      log(`${login ? 'login' : 'check'} ${summary}`);
      // Save before sending, so a crash repeats an alert rather than losing it.
      save();
    }
    // Schedule before sending: if this is interrupted, the background checks still deliver what is queued.
    if (login && ok && (!state.done || state.outbox.length)) schedule.start();
    await deliverAlerts(state, config, { log, save, via });
    finished = state.done && !state.outbox.length;
    if (finished) {
      for (const path of [paths.session, tempFor(paths.session), paths.profile]) {
        remove(path);
      }
      log('finished: all grades are in, saved Quest login deleted');
    }
  } finally {
    release();
  }
  if (finished) schedule.stop();
  return { state, ok, summary };
}

/** Settle with `fallback` if the work hangs, so a stuck browser is still reported as a failure. */
export async function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => { timer = setTimeout(resolve, ms, fallback); });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
