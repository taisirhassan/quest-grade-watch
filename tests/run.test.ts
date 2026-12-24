import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { afterEach, beforeEach } from 'node:test';
import type { Config, ReadResult } from '../src/types.ts';

const home = mkdtempSync(join(tmpdir(), 'qgw-test-'));
process.env.QGW_HOME = home;
const { paths } = await import('../src/config.ts');
const { acquireLock, writePrivate } = await import('../src/files.ts');
const { loadState, runOnce, withTimeout } = await import('../src/run.ts');

const config: Config = {
  watch: ['CS 135', 'MATH 137'], browser: 'chrome', showGrades: true, intervalMinutes: 30, url: '', term: 'Fall 2026', ntfyServer: '', ntfyTopic: 'test',
};
const read = (a: string, b: string) => async (): Promise<ReadResult> => ({ status: 'ok', rows: [{ course: 'CS 135', description: '', grade: a }, { course: 'MATH 137', description: '', grade: b }] });
let calls: string[];
let phoneUp: boolean;
const go = (login: boolean, visit: () => Promise<ReadResult>) => runOnce(config, {
  login,
  visit,
  log: () => {},
  schedule: { start: () => { calls.push('start'); }, stop: () => { calls.push('stop'); } },
  via: {
    computer: async ({ title }) => { calls.push(`computer: ${title}`); },
    phone: async () => { if (!phoneUp) throw new Error('offline'); },
  },
});

beforeEach(() => { calls = []; phoneUp = true; writePrivate(paths.session, '[]'); });
afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

test('a good login starts the schedule, a failed one does not', async () => {
  assert.equal((await go(true, async () => ({ status: 'error', reason: 'x' })))?.ok, false);
  assert.deepEqual(calls, []);
  assert.equal((await go(true, read('', '')))?.ok, true);
  assert.deepEqual(calls, ['start']);
});

test('finishing sends the alerts, then deletes the login and schedule', async () => {
  await go(false, read('', ''));
  await go(false, read('80', '81'));
  assert.deepEqual(calls, [
    'computer: CS 135: 80', 'computer: MATH 137: 81', 'computer: All grades are in', 'stop',
  ]);
  assert.equal(existsSync(paths.session), false);
});

test('a first login with every grade in has nothing to watch', async () => {
  const result = await go(true, read('80', '81'));
  assert.equal(result?.state.done, true);
  assert.deepEqual(calls.filter((call) => call !== 'start'), ['stop']);
});

test('grades posted before a new login keep the schedule until the phone gets its alerts', async () => {
  await go(true, read('', ''));
  calls = [];
  phoneUp = false;
  await go(true, read('80', '81'));
  assert.equal(calls[0], 'start', 'scheduled before sending');
  assert.equal(calls.includes('stop'), false);
  assert.equal(existsSync(paths.session), true);

  calls = [];
  phoneUp = true;
  await go(false, async () => assert.fail('no need to visit Quest again'));
  assert.deepEqual(calls, ['stop'], 'nothing is resent to the computer');
  assert.equal(existsSync(paths.session), false);
});

test('a hung browser is recorded as a failure', async () => {
  const hung = () => withTimeout<ReadResult>(new Promise(() => {}), 20, { status: 'error', reason: 'stuck' });
  for (let i = 0; i < 4; i += 1) await go(false, hung);
  assert.equal(loadState().failures, 4);
  assert.deepEqual(calls, ['computer: Quest grade checks are failing']);
});

test('the lock has one owner and is freed when its process is killed', async () => {
  const files = new URL('../src/files.ts', import.meta.url).href;
  // The child keeps the release function, as a real check does. Otherwise the lock could be garbage collected.
  const child = spawn(process.execPath, ['--input-type=module', '-e',
    `import { acquireLock } from '${files}'; const release = acquireLock(process.argv[1]); console.log(release !== null); setInterval(() => release, 1000);`,
    paths.lock], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    const [line] = await once(child.stdout, 'data');
    assert.equal(String(line).trim(), 'true');
    assert.equal(acquireLock(paths.lock), null);
    assert.equal(await go(false, read('', '')), null);
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
  const release = acquireLock(paths.lock);
  assert.ok(release);
  release();
});
