import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Platform } from './types.ts';

const AGENTS = join(homedir(), 'Library', 'LaunchAgents');
const domain = () => `gui/${process.getuid?.()}`;
const label = (name: string) => `local.${name}`;
const plist = (name: string) => join(AGENTS, `${label(name)}.plist`);

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const escapeXml = (text: string) => text.replace(/[&<>]/g, (c) => XML_ESCAPES[c] ?? c);

function isScheduled(name: string): boolean {
  try {
    execFileSync('/bin/launchctl', ['print', `${domain()}/${label(name)}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function stop(name: string): void {
  if (!isScheduled(name)) return;
  execFileSync('/bin/launchctl', ['bootout', `${domain()}/${label(name)}`], { stdio: 'pipe' });
  // bootout can return before the job is gone, and starting it again too early fails.
  for (let tries = 0; isScheduled(name); tries += 1) {
    if (tries === 50) throw new Error('macOS did not stop the background checks.');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}

export const mac: Platform = {
  home: join(homedir(), 'Library', 'Application Support', 'quest-grade-watch'),
  computer: 'Mac',
  loginHowto: 'Double-click "Log in to Quest.command" in the quest-grade-watch folder.',
  alertHelp: 'Allow Script Editor in System Settings > Notifications.',
  browsers: [
    { channel: 'chrome', path: '/Applications/Google Chrome.app' },
    { channel: 'msedge', path: '/Applications/Microsoft Edge.app' },
  ],

  // Text goes in as arguments, never as part of the script.
  notify: (title, message) => promisify(execFile)('/usr/bin/osascript', [
    '-e', 'on run argv',
    '-e', 'display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"',
    '-e', 'end run',
    title, message,
  ], { timeout: 10_000 }),

  schedule({ name, command, minutes }) {
    mkdirSync(AGENTS, { recursive: true });
    writeFileSync(plist(name), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${escapeXml(label(name))}</string>
<key>ProgramArguments</key><array>${command.map((part) => `<string>${escapeXml(part)}</string>`).join('')}</array>
<key>StartInterval</key><integer>${Math.round(minutes * 60)}</integer>
</dict></plist>
`);
    stop(name);
    execFileSync('/bin/launchctl', ['bootstrap', domain(), plist(name)]);
  },

  unschedule(name) {
    rmSync(plist(name), { force: true });
    stop(name);
  },

  isScheduled,
};
