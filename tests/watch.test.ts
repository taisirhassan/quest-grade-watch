import assert from 'node:assert/strict';
import test from 'node:test';
import { deliverAlerts, queueAlert } from '../src/notify.ts';
import { applyResult, newState } from '../src/watch.ts';
import type { Config, Grades, ReadResult, State } from '../src/types.ts';

const config: Config = {
  watch: ['CS 135', 'MATH 137', 'PHYS 121'],
  url: '',
  term: 'Fall 2026',
  browser: 'chrome',
  showGrades: true,
  intervalMinutes: 30,
  ntfyServer: '',
  ntfyTopic: 'test',
};
const table = (grades: Grades = {}): ReadResult => ({
  status: 'ok',
  rows: ['CS 135', 'PHIL 145', 'MATH 137', 'PHYS 121', 'ENGL 109']
    .map((course) => ({ course, description: `${course} name`, grade: ({ 'ENGL 109': '72', ...grades } as Grades)[course] ?? '' })),
});
const started = (): State => {
  const state = newState();
  applyResult(state, table(), config);
  return state;
};
const titles = (state: State) => state.outbox.map((alert) => alert.title);

test('courses that are not watched never alert', () => {
  const state = started();
  applyResult(state, table(), config);
  applyResult(state, table({ 'ENGL 109': '86' }), config);
  assert.deepEqual(titles(state), []);
});

test('grades already in at the first read are a starting point, not alerts', () => {
  const state = newState();
  applyResult(state, table({ 'CS 135': '70', 'MATH 137': '80', 'PHYS 121': '77' }), config);
  assert.deepEqual(titles(state), []);
  assert.equal(state.done, true);
});

test('posted and changed grades alert once each', () => {
  const state = started();
  applyResult(state, table(), config);
  applyResult(state, table({ 'MATH 137': '91' }), config);
  applyResult(state, table({ 'MATH 137': '91' }), config);
  applyResult(state, table({ 'MATH 137': '86' }), config);
  assert.deepEqual(titles(state), ['MATH 137: 91', 'MATH 137: 91 → 86']);
  assert.deepEqual(state.outbox.map((alert) => alert.message), [
    'MATH 137 name grade posted.',
    'MATH 137 name grade changed.',
  ]);
});

test('a grade that briefly disappears is not announced twice', () => {
  const state = started();
  applyResult(state, table({ 'MATH 137': '91' }), config);
  applyResult(state, table(), config);
  applyResult(state, table({ 'MATH 137': '91' }), config);
  assert.deepEqual(titles(state), ['MATH 137: 91']);
});

test('finishes only when every watched course has a real grade', () => {
  const state = started();
  applyResult(state, table({ 'CS 135': '70', 'MATH 137': '91', 'PHYS 121': 'INC' }), config);
  assert.equal(state.done, false);
  applyResult(state, table({ 'CS 135': '70', 'MATH 137': '91', 'PHYS 121': '77' }), config);
  assert.equal(state.done, true);
  assert.equal(state.outbox.at(-1)?.title, 'All grades are in');
  assert.equal(state.outbox.at(-1)?.message, 'Nothing left to check.');
});

test('a table missing a watched course counts as a failure', () => {
  const state = newState();
  const summary = applyResult(state, { status: 'ok', rows: [{ course: 'ENGL 109', description: '', grade: '72' }] }, config);
  assert.match(summary, /CS 135 is not in the table/);
  assert.equal(state.grades, null);
});

test('login alerts go out at once, then daily, and reset after a good read', () => {
  const state = started();
  const hour = 3_600_000;
  for (const at of [1, 2, 24, 25]) applyResult(state, { status: 'login' }, config, at * hour);
  assert.equal(state.outbox.length, 2);
  applyResult(state, table(), config, 26 * hour);
  state.outbox = [];
  applyResult(state, { status: 'login' }, config, 27 * hour);
  assert.deepEqual(titles(state), ['Quest needs you to log in']);
});

test('other failures alert only after four in a row', () => {
  const state = started();
  for (let i = 0; i < 3; i += 1) applyResult(state, { status: 'error', reason: 'x' }, config);
  assert.equal(state.outbox.length, 0);
  applyResult(state, { status: 'error', reason: 'x' }, config);
  assert.equal(state.outbox.length, 1);
});

test('only the channel that failed is retried', async () => {
  const state = newState();
  const sent: string[] = [];
  let online = false;
  const via = {
    computer: async () => { sent.push('computer'); },
    phone: async () => { if (!online) throw new Error('offline'); sent.push('phone'); },
  };
  queueAlert(state, config, { title: 't', message: 'm' });
  await deliverAlerts(state, config, { log: () => {}, via });
  assert.deepEqual(state.outbox[0]?.channels, ['phone']);
  online = true;
  await deliverAlerts(state, config, { log: () => {}, via });
  assert.deepEqual(sent, ['computer', 'phone']);
  assert.equal(state.outbox.length, 0);
});

test('a finished course going blank again keeps the watcher running', () => {
  const state = started();
  applyResult(state, table({ 'CS 135': '80', 'MATH 137': '81' }), config);
  applyResult(state, table({ 'MATH 137': '81', 'PHYS 121': '79' }), config);
  assert.equal(state.done, false);
  assert.deepEqual(state.pending, ['CS 135']);
  assert.equal(state.outbox.at(-1)?.message, 'PHYS 121 name grade posted.');
});

test('a placeholder is not announced, and the real grade counts as posted', () => {
  const state = started();
  applyResult(state, table({ 'CS 135': 'INC' }), config);
  assert.deepEqual(titles(state), []);
  applyResult(state, table({ 'CS 135': '75' }), config);
  assert.deepEqual(titles(state), ['CS 135: 75']);
});

test('an unfamiliar value rejects the whole read', () => {
  for (const bad of ['Error', '720', '72.5x']) {
    const state = started();
    const summary = applyResult(state, table({ 'CS 135': '70', 'MATH 137': '80', 'PHYS 121': bad }), config);
    assert.match(summary, /error: PHYS 121 has an unfamiliar grade value/);
    assert.equal(state.done, false);
    assert.deepEqual(titles(state), []);
  }
});

test('a logout is announced even just after a general failure alert', () => {
  const state = started();
  for (let i = 0; i < 4; i += 1) applyResult(state, { status: 'error', reason: 'x' }, config);
  applyResult(state, { status: 'login' }, config);
  assert.deepEqual(titles(state), ['Quest grade checks are failing', 'Quest needs you to log in']);
});

test('switching between logout and page errors does not repeat alerts', () => {
  const state = started();
  for (let i = 0; i < 10; i += 1) {
    applyResult(state, i % 2 ? { status: 'login' } : { status: 'error', reason: 'x' }, config, i * 1_800_000);
  }
  assert.deepEqual(titles(state), ['Quest needs you to log in', 'Quest grade checks are failing']);
});

test('undelivered problem alerts are dropped once checks work, but grade alerts are kept', () => {
  const state = started();
  applyResult(state, table({ 'MATH 137': '80' }), config);
  applyResult(state, { status: 'login' }, config);
  assert.equal(state.outbox.length, 2);
  applyResult(state, table({ 'MATH 137': '80' }), config);
  assert.deepEqual(titles(state), ['MATH 137: 80']);
});

test('a channel that fails gets grades in order later, but problem alerts still go out', async () => {
  const state = newState();
  const phone: string[] = [];
  let fails = 1;
  const via = {
    computer: async () => {},
    phone: async ({ title }: { title: string }) => {
      if (fails) { fails -= 1; throw new Error('offline'); }
      phone.push(title);
    },
  };
  queueAlert(state, config, { title: 'MATH 137: 71', message: '' });
  queueAlert(state, config, { title: 'MATH 137: 71 → 72', message: '' });
  queueAlert(state, config, { title: 'login', message: '', untilGoodRead: true });
  await deliverAlerts(state, config, { log: () => {}, via });
  assert.deepEqual(phone, ['login']);
  await deliverAlerts(state, config, { log: () => {}, via });
  assert.deepEqual(phone, ['login', 'MATH 137: 71', 'MATH 137: 71 → 72']);
});

test('turning grades off also covers alerts that are already queued', async () => {
  const state = started();
  applyResult(state, table({ 'MATH 137': '91' }), config);
  const sent: string[] = [];
  const send = async ({ title, message }: { title: string; message: string }) => { sent.push(`${title} | ${message}`); };
  await deliverAlerts(state, { ...config, showGrades: false }, { log: () => {}, via: { computer: send, phone: send } });
  assert.deepEqual(sent, Array(2).fill('MATH 137 grade posted | MATH 137 name. Open Quest to see it.'));
});

test('an empty course list never counts as finished', () => {
  const state = newState();
  assert.match(applyResult(state, table(), { ...config, watch: [] }), /no courses/);
  assert.equal(state.done, false);
});

test('phone alerts queued before the phone was turned off are dropped', async () => {
  const state = newState();
  queueAlert(state, config, { title: 't', message: 'm' });
  const sent: string[] = [];
  const via = { computer: async () => { sent.push('computer'); }, phone: async () => { sent.push('phone'); } };
  await deliverAlerts(state, { ...config, ntfyTopic: null }, { log: () => {}, via });
  assert.deepEqual(sent, ['computer']);
  assert.equal(state.outbox.length, 0);
});

test('letter grades from Laurier and graduate results count as final', () => {
  const state = started();
  applyResult(state, table({ 'CS 135': 'B+', 'MATH 137': 'ACC', 'PHYS 121': 'T' }), config);
  assert.deepEqual(titles(state), ['CS 135: B+', 'MATH 137: ACC', 'PHYS 121: T', 'All grades are in']);
});

test('an undelivered completion alert is dropped if another course is then watched', () => {
  const state = started();
  applyResult(state, table({ 'CS 135': '70', 'MATH 137': '80', 'PHYS 121': '77' }), config);
  Object.assign(state, { done: false, pending: null }); // What setup does.
  applyResult(state, table({ 'CS 135': '70', 'MATH 137': '80', 'PHYS 121': '77', 'PHIL 145': '' }), { ...config, watch: [...config.watch, 'PHIL 145'] });
  assert.deepEqual(titles(state), ['CS 135: 70', 'MATH 137: 80', 'PHYS 121: 77']);
});
