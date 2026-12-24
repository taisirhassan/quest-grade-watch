import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { platform } from '../src/platform/index.ts';
import { quoteUnitArgument } from '../src/platform/linux.ts';
import { quoteArgument } from '../src/platform/windows.ts';

// These use the real scheduler and notifications, under a separate job name.
const real = { skip: process.env.QGW_REAL_SYSTEM ? false : 'set QGW_REAL_SYSTEM=1 to run' };

test('quotes arguments for Windows and systemd', () => {
  assert.equal(quoteArgument('C:\\My Files\\node.exe'), '"C:\\My Files\\node.exe"');
  assert.equal(quoteArgument('ends in \\'), '"ends in \\\\"');
  assert.equal(quoteArgument('say "hi"'), '"say \\"hi\\""');
  assert.equal(quoteUnitArgument('/home/a b/100%/$x'), '"/home/a b/100%%/$$x"');
});

test('the scheduler really runs a job from a folder with spaces, then stops it', { ...real, timeout: 300_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qgw real test '));
  const script = join(folder, 'job.mjs');
  const output = join(folder, 'ran.txt');
  writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[2], process.argv[3]);`);
  const name = `quest-grade-watch-test-${process.pid}`;
  try {
    platform.schedule({ name, command: [process.execPath, script, output, 'replaced'], minutes: 60 });
    platform.schedule({ name, command: [process.execPath, script, output, 'it ran'], minutes: 1 });
    assert.equal(platform.isScheduled(name), true);
    for (let i = 0; i < 130 && !existsSync(output); i += 1) await sleep(1000);
    assert.equal(readFileSync(output, 'utf8'), 'it ran', 'the second schedule replaced the first');
    rmSync(output);
    for (let i = 0; i < 130 && !existsSync(output); i += 1) await sleep(1000);
    assert.equal(existsSync(output), true, 'it runs again, not just once');
    if (process.platform === 'win32') {
      const duration = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-ScheduledTask -TaskName '${name}').Triggers[0].Repetition.Duration`], { encoding: 'utf8' });
      assert.equal(duration.trim(), '', 'an empty duration repeats with no end date');
    }
  } finally {
    platform.unschedule(name);
  }
  assert.equal(platform.isScheduled(name), false);
  platform.unschedule(name); // Stopping twice is fine.
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('the system accepts a notification', { ...real, timeout: 60_000 }, async () => {
  await platform.notify('Quest Grade Watch test', 'CS 135: 71 → 72 & "quotes" <ok>');
});
