import assert from 'node:assert/strict';
import test from 'node:test';
import { base, expected, openBrowser, read } from './fake-quest.ts';
import type { ReadResult } from '../src/types.ts';

const noTable = (path: string): ReadResult => ({
  status: 'error', reason: `no Fall 2026 grades table at ${new URL(base).host}${path}`,
});

test('reads grades through every route, and tells logout apart from a broken page', async () => {
  const context = await openBrowser();
  try {
    // Each route gets its own tab, so they can run side by side.
    await Promise.all(([
      ['/grades?term=Fall+2026', expected, 'opened directly'],
      ['/framed', expected, 'term list inside a frame'],
      ['/grades', expected, 'opened on the wrong term'],
      ['/sso', { status: 'login' }, 'sent to the login site'],
      ['/login', { status: 'login' }, 'password box on Quest'],
      ['/hidden', noTable('/hidden'), 'grades table present but hidden'],
      ['/broken', noTable('/broken'), 'server error that still contains a table'],
      ['/broken-parent', noTable('/broken-parent'), 'good frame inside a failed page'],
      ['/hidden-frame', noTable('/hidden-frame'), 'grades inside a hidden frame'],
      ['/hidden-rows', noTable('/hidden-rows'), 'table header showing but rows hidden'],
      ['/hidden-grade', noTable('/hidden-grade'), 'one grade cell hidden'],
      ['/unnamed-course', noTable('/unnamed-course'), 'a row whose course has not loaded'],
      ['/missing-cell', noTable('/missing-cell'), 'a row with a cell missing'],
      ['/blank-row', noTable('/blank-row'), 'a course row that has not loaded at all'],
      ['/spacer-row', expected, 'a blank line across the table'],
      ['/no-units', expected, 'courses whose units have not loaded still count'],
      ['/expired', { status: 'login' }, 'logout notice above an old table'],
      ['/logged-off', { status: 'login' }, 'logged-off notice above an old table'],
      ['/second-password', { status: 'login' }, 'hidden password box before a visible one'],
      ['/empty', noTable('/empty'), 'page without grades'],
    ] satisfies [string, ReadResult, string][]).map(async ([path, want, label]) => assert.deepEqual(await read(context, path, { timeoutMs: 8000 }), want, label)));
  } finally {
    await context.close();
  }
});
