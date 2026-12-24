import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { platform } from '../src/platform/index.ts';
import { quoteUnitArgument } from '../src/platform/linux.ts';
import { quoteArgument } from '../src/platform/windows.ts';

// These use the real scheduler and notifications, under a separate job name.
const real = { skip: process.env.QGW_REAL_SYSTEM === '1' ? false : 'set QGW_REAL_SYSTEM=1 to run' };

test('quotes arguments for Windows and systemd', () => {
  assert.equal(quoteArgument('C:\\My Files\\node.exe'), '"C:\\My Files\\node.exe"');
  assert.equal(quoteArgument('ends in \\'), '"ends in \\\\"');
  assert.equal(quoteArgument('say "hi"'), '"say \\"hi\\""');
  assert.equal(quoteUnitArgument('/home/a b/100%/$x'), '"/home/a b/100%%/$$x"');
});

// Does what a real check does: alert, record it, and turn the schedule off from inside once finished.
const JOB = `
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [output, name, source] = process.argv.slice(2);
const { platform } = await import(source);
const runs = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : [];
const alert = await platform.notify('CS 135: 71 → 72', '"Quotes" & <tags>').then(() => 'sent', String);
writeFileSync(output, JSON.stringify([...runs, alert]));
if (runs.length) platform.unschedule(name);
`;

test('a scheduled job runs repeatedly, sends alerts and can stop itself', { ...real, timeout: 400_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qgw test é '));
  const [script, output] = [join(folder, 'job.mjs'), join(folder, 'runs.json')];
  const source = new URL('../src/platform/index.ts', import.meta.url).href;
  const name = `quest-grade-watch-test-${process.pid}`;
  writeFileSync(script, JOB);
  const runs = (): string[] => (existsSync(output) ? JSON.parse(readFileSync(output, 'utf8') || '[]') : []);
  try {
    platform.schedule({ name, command: [process.execPath, script, 'an earlier schedule'], minutes: 60 });
    platform.schedule({ name, command: [process.execPath, script, output, name, source], minutes: 1 });
    assert.equal(platform.isScheduled(name), true);
    if (process.platform === 'win32') {
      const duration = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-ScheduledTask -TaskName '${name}').Triggers[0].Repetition.Duration`], { encoding: 'utf8' });
      assert.equal(duration.trim(), '', 'an empty duration repeats with no end date');
    }
    for (let i = 0; i < 300 && runs().length < 2; i += 1) await sleep(1000);
    assert.deepEqual(runs(), ['sent', 'sent']);
    for (let i = 0; i < 30 && platform.isScheduled(name); i += 1) await sleep(1000);
    assert.equal(platform.isScheduled(name), false, 'the job stopped itself');
  } finally {
    platform.unschedule(name); // Stopping twice is fine.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

const onGitHub = { skip: process.env.GITHUB_ACTIONS === 'true' ? real.skip : 'would remove the schedule of a real install' };

test('uninstall deletes only its own files', onGitHub, () => {
  const folder = mkdtempSync(join(tmpdir(), 'qgw-test-'));
  const uninstall = () => execFileSync(process.execPath, ['src/cli.ts', 'uninstall'], { env: { ...process.env, QGW_HOME: folder } });
  try {
    for (const name of ['config.json', 'session.json.tmp', 'watch.log', 'notes.txt']) writeFileSync(join(folder, name), '');
    mkdirSync(join(folder, 'browser-profile'));
    uninstall();
    assert.deepEqual(readdirSync(folder), ['notes.txt']);
    rmSync(join(folder, 'notes.txt'));
    uninstall();
    assert.equal(existsSync(folder), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
