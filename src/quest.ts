import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type BrowserContext, type Frame, type Page } from 'playwright-core';
import { paths } from './config.ts';
import { readSaved, writeJson } from './files.ts';
import { CookiesSchema, type Config, type GradeRow, type ReadResult } from './types.ts';

const POLL_MS = 1000;
const LOGIN_SETTLE_MS = 15_000; // Single sign-on may bounce through the login host and come straight back.
const REOPEN_AFTER_MS = 20_000;
const MAX_REOPENS = 2;

export async function openBrowser(browser: Config['browser'], { headless }: { headless: boolean }): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(paths.profile, {
    channel: browser,
    headless,
    viewport: headless ? { width: 1400, height: 1000 } : null,
  });
  // Browsers drop session cookies on exit, so restore the ones saved after the last good read.
  try {
    const cookies = readSaved(paths.session, CookiesSchema);
    if (cookies?.length) await context.addCookies(cookies);
  } catch {
    // A damaged saved login only means signing in again, which the login check reports.
  }
  return context;
}

export async function saveSession(context: BrowserContext): Promise<void> {
  writeJson(paths.session, await context.cookies());
}

interface ReadOptions {
  timeoutMs: number;
  waitForLogin?: boolean;
  loginSettleMs?: number;
}

type View = { kind: 'grades'; rows: GradeRow[] } | { kind: 'other-term' } | { kind: 'terms' } | { kind: 'expired' };

/**
 * Open the grades page and read the table for the configured term.
 * Returns { status: 'ok', rows } | { status: 'login' } | { status: 'error', reason }.
 * With waitForLogin, a login page is left alone until the person has signed in.
 */
export async function readGrades(
  page: Page,
  config: Pick<Config, 'url' | 'term'>,
  { timeoutMs, waitForLogin = false, loginSettleMs = LOGIN_SETTLE_MS }: ReadOptions,
): Promise<ReadResult> {
  const questHost = new URL(config.url).host;
  const deadline = Date.now() + timeoutMs;
  let loginSince: number | null = null;
  const frameStatus = new WeakMap<Frame, number>();
  page.on('response', (response) => {
    try {
      if (response.request().isNavigationRequest()) frameStatus.set(response.frame(), response.status());
    } catch {
      // Not every request belongs to a frame. Throwing here would end the whole program.
    }
  });
  // A frame is only as trustworthy as the pages around it.
  const usable = async (frame: Frame): Promise<boolean> => {
    if ((frameStatus.get(frame) ?? 200) >= 400) return false;
    const parent = frame.parentFrame();
    if (!parent) return true;
    const shown = await frame.frameElement().then((element) => element.isVisible()).catch(() => false);
    return shown && usable(parent);
  };
  let expired = false;
  let questSince = Date.now();
  let reopens = 0;
  let termTries = 0;

  const reopen = async () => {
    questSince = Date.now();
    await page.goto(config.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  };
  await reopen();

  while (Date.now() < deadline) {
    if (page.isClosed()) return { status: 'error', reason: 'the browser window was closed' };

    if (await needsLogin(page, questHost)) {
      loginSince ??= Date.now();
      questSince = Date.now();
      if (!waitForLogin && Date.now() - loginSince > loginSettleMs) return { status: 'login' };
    } else {
      loginSince = null;
      const view = await findView(page, usable, config.term);
      expired = view?.kind === 'expired';
      if (view?.kind === 'grades') return { status: 'ok', rows: view.rows };
      if (view && view.kind !== 'expired' && termTries < 3) {
        termTries += 1;
        questSince = Date.now();
        await (view.kind === 'terms' ? chooseTerm(view.frame, config.term) : changeTerm(view.frame));
      } else if (Date.now() - questSince > REOPEN_AFTER_MS && (waitForLogin || reopens < MAX_REOPENS)) {
        reopens += 1;
        termTries = 0;
        await reopen().catch(() => {}); // Keep trying until the deadline.
      }
    }
    await sleep(POLL_MS);
  }
  if (loginSince || expired) return { status: 'login' };
  const { host, pathname } = new URL(page.url());
  return { status: 'error', reason: `no ${config.term} grades table at ${host}${pathname}` };
}

async function needsLogin(page: Page, questHost: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(page.url());
  } catch {
    return false;
  }
  if (!url.protocol.startsWith('http')) return false;
  if (url.host !== questHost || url.searchParams.get('cmd') === 'login') return true;
  for (const frame of page.frames()) {
    const boxes = await frame.locator('input[type=password]').filter({ visible: true }).count().catch(() => 0);
    if (boxes) return true;
  }
  return false;
}

type FoundView = View & { frame: Frame };

async function findView(
  page: Page,
  usable: (frame: Frame) => Promise<boolean>,
  term: string,
): Promise<FoundView | null> {
  const found: FoundView[] = [];
  for (const frame of page.frames()) {
    if (!await usable(frame)) continue;
    // A frame can navigate away mid-read; the next poll picks it up again.
    const view = await frame.evaluate(inspectDocument, term).catch(() => null);
    if (view) found.push({ ...view, frame });
  }
  // A logout notice anywhere means a table elsewhere on the page may be stale.
  return found.find((view) => view.kind === 'expired') ?? found[0] ?? null;
}

/** Runs inside the page, so it must not use anything from this module. */
function inspectDocument(term: string): View | null {
  const shown = (node?: HTMLElement) => node?.checkVisibility({ visibilityProperty: true }) ?? false;
  const clean = (node: HTMLElement) => (node.innerText ?? '').replace(/\s+/g, ' ').trim();
  const body = document.body ? clean(document.body) : '';

  if (/session (has |is |was )?(expired|timed out|ended)|you (have been|are|were) (now )?(signed|logged) (out|off)/i.test(body)) {
    return { kind: 'expired' };
  }

  for (const table of document.querySelectorAll('table')) {
    const rows = [...table.rows].map((row) => [...row.cells].map((cell) => (shown(cell) ? clean(cell) : null)));
    const top = rows.findIndex((cells) => cells.includes('Class') && cells.includes('Grade'));
    const header = rows[top];
    if (!header) continue;
    const courseAt = header.indexOf('Class');
    const gradeAt = header.indexOf('Grade');
    const descriptionAt = header.indexOf('Description');
    const basisAt = header.indexOf('Formal Description');
    const found: GradeRow[] = [];
    let complete = true;
    for (const cells of rows.slice(top + 1)) {
      const course = cells[courseAt];
      const grade = cells[gradeAt];
      const spacer = cells.length !== header.length && cells.every((text) => text === '');
      if (spacer || cells[basisAt] === 'Non-Graded Component') continue;
      // Part of a table must never pass for all of it, so one unreadable row means it is not ready.
      if (cells.length !== header.length || !course || !/^[A-Z]+ \d+[A-Z]*$/.test(course) || typeof grade !== 'string') {
        complete = false;
        break;
      }
      found.push({ course, description: cells[descriptionAt] ?? '', grade });
    }
    if (!complete || !found.length) continue;
    const rightTerm = body.includes(`Class Grades - ${term}`) || body.includes(`${term} |`);
    return rightTerm ? { kind: 'grades', rows: found } : { kind: 'other-term' };
  }

  const hasTerm = [...document.querySelectorAll('tr')]
    .some((row) => row.querySelector('input[type=radio]') && clean(row).includes(term));
  return hasTerm ? { kind: 'terms' } : null;
}

async function chooseTerm(frame: Frame, term: string): Promise<void> {
  const row = frame.locator('tr')
    .filter({ hasText: term })
    .filter({ has: frame.locator('input[type=radio]') })
    .last(); // Layout tables nest, so the last match is the innermost row.
  const radio = row.locator('input[type=radio]').first();
  try {
    await radio.check({ timeout: 5000 });
  } catch {
    return; // Covered or replaced while loading. The next poll tries again.
  }
  await clickNamed(frame, 'Continue');
}

const changeTerm = (frame: Frame) => clickNamed(frame, 'Change Term');

async function clickNamed(frame: Frame, name: string): Promise<void> {
  const target = frame.getByRole('button', { name, exact: true })
    .or(frame.getByRole('link', { name, exact: true }))
    .first();
  await target.click({ timeout: 5000 }).catch(() => {});
}
