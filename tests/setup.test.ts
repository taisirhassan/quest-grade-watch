import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { askSettings, likelyTerm, parseCourses, parseTerm } from '../src/setup.ts';

/** Type each answer once its question, or complaint, is on screen. */
function answering(...script: [prompt: string, keys: string][]) {
  const input = new PassThrough();
  const output = new PassThrough().setEncoding('utf8');
  let screen = '';
  output.on('data', (text: string) => {
    screen += text;
    const [prompt, keys] = script[0] ?? [];
    if (!prompt || !keys || !screen.includes(prompt)) return;
    script.shift();
    screen = '';
    setImmediate(() => input.write(keys));
  });
  return { input, output };
}

test('suggests the term whose grades are due', () => {
  const at = (month: number) => likelyTerm(new Date(2026, month - 1, 15));
  assert.equal(at(1), 'Fall 2025');
  assert.equal(at(4), 'Winter 2026');
  assert.equal(at(5), 'Winter 2026');
  assert.equal(at(8), 'Spring 2026');
  assert.equal(at(9), 'Spring 2026');
  assert.equal(at(12), 'Fall 2026');
});

test('tidies terms and course codes, and rejects anything else', () => {
  assert.equal(parseTerm(' fall  2026 '), 'Fall 2026');
  assert.equal(parseTerm('Autumn 2026'), null);
  assert.deepEqual(parseCourses('cs135, Math 137,WKRPT 200m, CS 135'), ['CS 135', 'MATH 137', 'WKRPT 200M']);
  assert.equal(parseCourses('CS 135, calculus'), null);
});

test('pressing Return throughout picks private defaults', { timeout: 10_000 }, async () => {
  const config = await askSettings(null, 'chrome', new Date(2026, 11, 24), answering(
    ['Which term?', '\r'], ['Which courses?', '\r'], ['ntfy app?', '\r'], ['Show the grade', '\r'],
  ));
  assert.equal(config.term, 'Fall 2026');
  assert.deepEqual(config.watch, []);
  assert.equal(config.ntfyTopic, null);
  assert.equal(config.showGrades, true);
});

test('asks again after a bad answer, and keeps an existing phone topic', { timeout: 10_000 }, async () => {
  const first = await askSettings(null, 'chrome', new Date(), answering(
    ['Which term?', 'fall 2026\r'],
    ['Which courses?', 'CS 135, oops\r'],
    ['Type course codes', `${'\x7f'.repeat(6)}\r`],
    ['ntfy app?', 'y'],
    ['Show the grade', 'n'],
  ));
  assert.equal(first.term, 'Fall 2026');
  assert.deepEqual(first.watch, ['CS 135']);
  assert.equal(first.showGrades, false);
  assert.match(first.ntfyTopic ?? '', /^qgw-[0-9a-f]{32}$/);
  const second = await askSettings(first, 'chrome', new Date(), answering(
    ['Which term?', 'Winter 2027\r'], ['Which courses?', '\r'], ['ntfy app?', 'y'], ['Show the grade', '\r'],
  ));
  assert.equal(second.term, 'Winter 2027');
  assert.equal(second.ntfyTopic, first.ntfyTopic);
});

test('Ctrl+C cancels setup', { timeout: 10_000 }, async () => {
  const io = answering(['Which term?', '\r'], ['Which courses?', '\x03']);
  await assert.rejects(askSettings(null, 'chrome', new Date(), io), /cancelled/);
});
