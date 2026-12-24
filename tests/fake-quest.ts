// A fake Quest site plus a throwaway browser profile. Each test file that imports this gets its own.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import type { BrowserContext } from 'playwright-core';
import type { ReadResult } from '../src/types.ts';

const home = mkdtempSync(join(tmpdir(), 'qgw-test-'));
process.env.QGW_HOME = home;
const quest = await import('../src/quest.ts');
const { findBrowser } = await import('../src/platform/index.ts');
export const { saveSession } = quest;
export const openBrowser = () => quest.openBrowser(findBrowser(), { headless: true });
export const { paths } = await import('../src/config.ts');

const gradesPage = (term: string) => `<table><tr><td><form action="/terms"><button>Change Term</button></form>
  <p>${term} | Undergraduate | University of Waterloo</p>
  <table><tr><td>Class Grades - ${term}</td></tr></table>
  <table><tr><th>Class</th><th>Description</th><th>Units</th><th>Formal Description</th><th>Grade</th><th>Grade Points</th></tr>
  <tr><td><a href="#">MATH 137</a></td><td>Calculus 1</td><td>0.50</td><td>Numeric Grading Basis</td><td>&nbsp;</td><td>&nbsp;</td></tr>
  <tr><td><a href="#">ENGL 109</a></td><td>Academic Writing</td><td>0.50</td><td>Numeric Grading Basis</td><td><b>72</b></td><td>36.000</td></tr>
  <tr><td>PHIL 145</td><td>Tutorial</td><td>&nbsp;</td><td>Non-Graded Component</td><td>&nbsp;</td><td>&nbsp;</td></tr>
  </table></td></tr></table>`;
const termsPage = `<form action="/grades"><table>
  <tr><td><input type="radio" name="term" value="Spring 2026"></td><td>Spring 2026</td></tr>
  <tr><td><input type="radio" name="term" value="Fall 2026"></td><td>Fall 2026</td></tr></table>
  <input type="submit" value="Continue"></form>`;

let server: Server;
export let base: string;
const port = () => (server.address() as AddressInfo).port;
before(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const signedIn = /sid=ok/.test(request.headers.cookie ?? '');
    const pages: Record<string, string> = {
      '/framed': '<p>Quest</p><iframe src="/terms" width="900" height="600"></iframe>',
      '/terms': termsPage,
      '/grades': gradesPage(url.searchParams.get('term') ?? 'Spring 2026'),
      '/hidden': `<p>Something went wrong. Fall 2026 | Undergraduate</p><div style="display:none">${gradesPage('Fall 2026')}</div>`,
      '/broken': gradesPage('Fall 2026'),
      '/broken-parent': '<iframe src="/grades?term=Fall+2026" width="900" height="600"></iframe>',
      '/hidden-frame': '<iframe src="/grades?term=Fall+2026" style="display:none"></iframe>',
      '/hidden-rows': gradesPage('Fall 2026').replaceAll('<tr><td><a', '<tr style="display:none"><td><a'),
      '/expired': `<p>Your session has expired.</p>${gradesPage('Fall 2026')}`,
      '/logged-off': `<p>You have been logged off due to inactivity.</p>${gradesPage('Fall 2026')}`,
      '/second-password': `<input type="password" hidden><input type="password">${gradesPage('Fall 2026')}`,
      '/hidden-grade': gradesPage('Fall 2026').replace('<td><b>72</b></td>', '<td style="display:none"><b>72</b></td>'),
      '/unnamed-course': gradesPage('Fall 2026').replace('<a href="#">MATH 137</a>', ''),
      '/missing-cell': gradesPage('Fall 2026').replace('<td>0.50</td>', ''),
      '/blank-row': gradesPage('Fall 2026').replace(/<tr><td><a href="#">MATH 137.*/, `<tr>${'<td>&nbsp;</td>'.repeat(6)}</tr>`),
      '/spacer-row': gradesPage('Fall 2026').replace('<tr><td>PHIL', '<tr><td colspan="6">&nbsp;</td></tr><tr><td>PHIL'),
      '/no-units': gradesPage('Fall 2026').replaceAll('<td>0.50</td>', '<td></td>'),
      '/empty': '<p>Quest home</p>',
      '/login': '<form><input type="password"></form>',
      '/needs-session': signedIn ? gradesPage('Fall 2026') : '<form><input type="password"></form>',
    };
    if (url.pathname === '/sso') {
      response.writeHead(302, { Location: `http://127.0.0.1:${port()}/login` });
      return response.end();
    }
    const headers: Record<string, string> = { 'Content-Type': 'text/html' };
    if (url.pathname === '/set-session') headers['Set-Cookie'] = 'sid=ok; HttpOnly; Path=/';
    response.writeHead(url.pathname.startsWith('/broken') ? 500 : 200, headers);
    return response.end(pages[url.pathname] ?? '');
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  base = `http://localhost:${port()}`;
});
after(() => {
  server.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

export const expected: ReadResult = {
  status: 'ok',
  rows: [
    { course: 'MATH 137', description: 'Calculus 1', grade: '' },
    { course: 'ENGL 109', description: 'Academic Writing', grade: '72' },
  ],
};
export async function read(context: BrowserContext, path: string, options: { timeoutMs?: number } = {}) {
  const page = await context.newPage();
  return quest.readGrades(page, { url: base + path, term: 'Fall 2026' }, { timeoutMs: 15_000, loginSettleMs: 1500, ...options });
}
