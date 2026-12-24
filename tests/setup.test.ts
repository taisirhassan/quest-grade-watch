import assert from 'node:assert/strict';
import test from 'node:test';
import { askSettings, likelyTerm, parseCourses, parseTerm } from '../src/setup.ts';

const answering = (...answers: string[]) => async () => answers.shift() ?? assert.fail('asked too many questions');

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

test('pressing Return throughout picks private defaults', async () => {
  const config = await askSettings(answering('', '', '', ''), null, 'chrome', new Date(2026, 11, 24));
  assert.equal(config.term, 'Fall 2026');
  assert.deepEqual(config.watch, []);
  assert.equal(config.ntfyTopic, null);
  assert.equal(config.showGrades, true);
});

test('asks again after a bad answer, and keeps an existing phone topic', async () => {
  const first = await askSettings(answering('Fall 2026', 'oops', 'CS 135', 'y', 'n'), null, 'chrome');
  assert.deepEqual(first.watch, ['CS 135']);
  assert.equal(first.showGrades, false);
  assert.match(first.ntfyTopic ?? '', /^qgw-[0-9a-f]{32}$/);
  const second = await askSettings(answering('Winter 2027', '', 'yes', ''), first, 'chrome');
  assert.equal(second.ntfyTopic, first.ntfyTopic);
});
