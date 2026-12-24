import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qgw-test-'));
process.env.QGW_HOME = home;
after(() => rmSync(home, { recursive: true, force: true }));
const { loadConfig, paths } = await import('../src/config.ts');
const { writeJson, writePrivate } = await import('../src/files.ts');
const { loadState } = await import('../src/run.ts');

const saved = { term: 'Fall 2026', watch: ['CS 135'], browser: 'chrome', ntfyTopic: null };

test('there are no settings before setup', () => assert.equal(loadConfig(), null));

test('older settings are filled in with defaults', () => {
  const older = { ...saved, browser: undefined };
  writeJson(paths.config, older);
  const config = loadConfig();
  assert.equal(config?.showGrades, true);
  assert.equal(config?.intervalMinutes, 30);
  assert.ok(config?.browser);
});

test('bad settings are refused with a message that names the problem', () => {
  writeJson(paths.config, { ...saved, intervalMinutes: 1 });
  assert.throws(loadConfig, /must be 30 or more[\s\S]*intervalMinutes/);
  writeJson(paths.config, { ...saved, watch: 'CS 135' });
  assert.throws(loadConfig, /watch/);
  writePrivate(paths.config, '{ oops');
  assert.throws(loadConfig, /config\.json is not valid JSON/);
});

test('saved progress survives a round trip, and fields it no longer uses are ignored', () => {
  writeJson(paths.state, { grades: { 'CS 135': '88' }, pending: [], problem: null });
  const state = loadState();
  assert.deepEqual(state.grades, { 'CS 135': '88' });
  assert.deepEqual(state.outbox, []);
  assert.equal('problem' in state, false);
});
