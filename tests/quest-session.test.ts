import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import test from 'node:test';
import { base, expected, openBrowser, paths, read, saveSession } from './fake-quest.ts';

test('session cookies survive closing the browser, in a private file', async () => {
  let context = await openBrowser();
  await (await context.newPage()).goto(`${base}/set-session`);
  await saveSession(context);
  await context.close();
  // Windows keeps the file private through the folder it is in, not through file modes.
  if (process.platform !== 'win32') assert.equal(statSync(paths.session).mode & 0o777, 0o600);

  context = await openBrowser();
  try {
    assert.deepEqual(await read(context, '/needs-session'), expected);
  } finally {
    await context.close();
  }
});
