import { appendFileSync, readdirSync, rmdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { confirm } from '@clack/prompts';
import type { BrowserContext } from 'playwright-core';
import { HOME, loadConfig, paths, saveConfig } from './config.ts';
import { acquireLock, remove, tempFor, writeJson } from './files.ts';
import { deliverAlerts, queueAlert } from './notify.ts';
import { findBrowser, platform } from './platform/index.ts';
import { openBrowser, readGrades, saveSession } from './quest.ts';
import { loadState, runOnce, withTimeout } from './run.ts';
import { askSettings } from './setup.ts';
import type { Config, ReadResult } from './types.ts';
import { newState } from './watch.ts';

const LOGIN_TIMEOUT_MS = 15 * 60_000;
const CHECK_TIMEOUT_MS = 2 * 60_000;
const HANG_GRACE_MS = 60_000;
const JOB = 'quest-grade-watch';
const BUSY = 'A check or login is running right now. Close its browser window, or try again in a minute.';

const when = (time: number | null) => (time ? new Date(time).toLocaleString('en-CA') : 'never');
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function log(line: string): void {
  const text = `${new Date().toISOString()} ${line}`;
  appendFileSync(paths.log, `${text}\n`, { mode: 0o600 });
  if (process.stdout.isTTY) console.log(text);
}

async function visitQuest(config: Config, { login }: { login: boolean }): Promise<ReadResult> {
  let context: BrowserContext | undefined;
  try {
    context = await openBrowser(config.browser, { headless: !login });
    const page = context.pages()[0] ?? await context.newPage();
    const result = await readGrades(page, config, {
      timeoutMs: login ? LOGIN_TIMEOUT_MS : CHECK_TIMEOUT_MS,
      waitForLogin: login,
    });
    if (result.status === 'ok') {
      await saveSession(context);
      if (!config.watch.length) {
        // Fix the list now, so a course missing from a later read is noticed.
        config.watch = [...new Set(result.rows.map(({ course }) => course))];
        saveConfig(config);
      }
    }
    return result;
  } catch (error) {
    return { status: 'error', reason: messageOf(error).split('\n')[0] ?? '' };
  } finally {
    await context?.close().catch(() => {});
  }
}

const run = (config: Config, { login }: { login: boolean }) => runOnce(config, {
  login,
  log,
  schedule: {
    start: () => platform.schedule({
      name: JOB,
      command: [process.execPath, fileURLToPath(import.meta.url), 'check'],
      minutes: config.intervalMinutes,
    }),
    stop: () => platform.unschedule(JOB),
  },
  visit: () => withTimeout(
    visitQuest(config, { login }),
    (login ? LOGIN_TIMEOUT_MS : CHECK_TIMEOUT_MS) + HANG_GRACE_MS,
    { status: 'error', reason: 'the browser stopped responding' },
  ),
});

/** Run something that must not overlap with a check or login. */
function exclusively(action: () => void): void {
  const release = acquireLock(paths.lock);
  if (!release) throw new Error(BUSY);
  try {
    action();
  } finally {
    release();
  }
}

function requireConfig(): Config {
  const config = loadConfig();
  if (!config) throw new Error('Run "npm start" first to choose what to watch.');
  return config;
}

async function sendTest(config: Config): Promise<void> {
  const state = newState();
  queueAlert(state, config, { title: 'Quest grade watch test', message: 'Alerts are working.' });
  const failures: string[] = [];
  await deliverAlerts(state, config, { log: (line) => failures.push(line) });
  if (failures.length) throw new Error(failures.join('\n'));
  console.log(`Test alert sent to your ${platform.computer}${config.ntfyTopic ? ' and phone' : ''}.`);
}

async function setup(): Promise<Config> {
  const old = loadConfig();
  const config = await askSettings(old, findBrowser());
  if (config.ntfyTopic) {
    console.log(`\nIn the ntfy app, subscribe to this topic and keep it private:\n\n  ${config.ntfyTopic}\n`);
    const subscribed = await confirm({ message: 'Subscribed?', active: 'Yes', inactive: 'Cancel setup' });
    if (subscribed !== true) throw new Error('Setup cancelled. Nothing was changed.');
  }
  // Saved only now, so background checks keep the old settings until every question is answered.
  exclusively(() => {
    const state = old?.term === config.term ? loadState() : newState();
    const outbox = state.outbox.filter((alert) => !alert.untilGoodRead);
    saveConfig(config);
    writeJson(paths.state, { ...state, done: false, pending: null, outbox });
  });
  await sendTest(config).catch((error) => console.log(`The test alert failed: ${messageOf(error)}`));
  console.log(`No alert on your ${platform.computer}? ${platform.alertHelp}\n`);
  return config;
}

async function login(config: Config): Promise<void> {
  if (!loadState().done) {
    console.log('Sign in to Quest in the browser window. It closes by itself once your grades load.');
  }
  const result = await run(config, { login: true });
  if (!result) throw new Error(BUSY);
  if (!result.ok) throw new Error(`Could not read your grades (${result.summary}).`);
  const { done, grades, pending, outbox } = result.state;
  for (const course of config.watch) {
    console.log(`  ${course}: ${pending?.includes(course) ? 'waiting' : grades?.[course]}`);
  }
  if (!done) console.log(`Done. Checking every ${config.intervalMinutes} minutes while this ${platform.computer} is awake.`);
  else if (outbox.length) console.log('All your grades are in. Some alerts could not be sent yet and will be retried.');
  else console.log(`Every ${config.term} grade you were watching is in. To watch another term, run "npm run setup".`);
}

const commands: Record<string, () => Promise<unknown>> = {
  start: async () => login(loadConfig() ?? await setup()),
  setup: async () => login(await setup()),
  check: () => run(requireConfig(), { login: false }),
  'test-alert': () => sendTest(requireConfig()),

  async status() {
    const config = requireConfig();
    const state = loadState();
    console.log([
      `Schedule:    ${platform.isScheduled(JOB) ? `every ${config.intervalMinutes} minutes` : 'off'}`,
      `Term:        ${config.term}`,
      `Waiting on:  ${(state.pending ?? config.watch).join(', ') || 'nothing'}`,
      `Last login:  ${when(state.loggedInAt)}`,
      `Last good:   ${when(state.lastOkAt)}`,
      `Failures:    ${state.failures} in a row`,
      `Phone topic: ${config.ntfyTopic ?? 'off'}`,
      `Log:         ${paths.log}`,
    ].join('\n'));
  },

  async stop() {
    exclusively(() => platform.unschedule(JOB));
    console.log('Stopped. Run "npm start" to start again.');
  },

  async uninstall() {
    exclusively(() => {
      platform.unschedule(JOB);
      // The lock file goes last: it is in use until everything else is gone.
      for (const path of Object.values(paths)) if (path !== paths.lock) [path, tempFor(path)].forEach(remove);
    });
    remove(paths.lock);
    // QGW_HOME can be any folder, so leave it if it holds anything else.
    if (!readdirSync(HOME).length) rmdirSync(HOME);
    console.log('Stopped, and deleted the settings and saved Quest login. You can delete this folder now.');
  },
};

const command = commands[process.argv[2] ?? ''];
if (!command) {
  console.error(`Usage: node src/cli.ts ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
try {
  await command();
  process.exit(0); // A hung browser would otherwise keep this process, and the next checks, waiting.
} catch (error) {
  // Nobody sees the output of a background check, so its problems go in the log.
  if (process.argv[2] === 'check') log(`error: ${messageOf(error)}`);
  console.error(messageOf(error));
  process.exit(1);
}
