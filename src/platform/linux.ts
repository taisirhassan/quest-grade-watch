import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Platform } from './types.ts';

const UNITS = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'systemd', 'user');
const systemctl = (...args: string[]) => execFileSync('systemctl', ['--user', ...args], { stdio: 'pipe' });

const quote = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;

/** Quote one ExecStart argument, so systemd does not expand anything in it. */
export const quoteUnitArgument = (text: string) => quote(text.replaceAll('$', () => '$$'));

/** systemd does not see variables set only in a shell, and this one decides where the saved login is. */
const environment = () => (process.env.XDG_STATE_HOME ? `Environment=${quote(`XDG_STATE_HOME=${process.env.XDG_STATE_HOME}`)}\n` : '');

function isScheduled(name: string): boolean {
  try {
    systemctl('is-active', `${name}.timer`);
    return true;
  } catch {
    return false;
  }
}

export const linux: Platform = {
  home: join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'quest-grade-watch'),
  computer: 'computer',
  loginHowto: 'Run "npm start" in the quest-grade-watch folder.',
  alertHelp: 'Install notify-send (the libnotify-bin or libnotify package).',
  browsers: [
    { channel: 'chrome', path: '/opt/google/chrome/chrome' },
    { channel: 'msedge', path: '/opt/microsoft/msedge/msedge' },
  ],

  notify: (title, message) => promisify(execFile)(
    'notify-send', ['--app-name=Quest Grade Watch', '--', title, message], { timeout: 10_000 },
  ),

  schedule({ name, command, minutes }) {
    const seconds = Math.round(minutes * 60);
    mkdirSync(UNITS, { recursive: true });
    writeFileSync(join(UNITS, `${name}.service`), `[Unit]
Description=${name}

[Service]
Type=oneshot
${environment()}ExecStart=${command.map(quoteUnitArgument).join(' ')}
`);
    writeFileSync(join(UNITS, `${name}.timer`), `[Unit]
Description=${name} schedule

[Timer]
OnActiveSec=${seconds}
OnUnitActiveSec=${seconds}
AccuracySec=10s

[Install]
WantedBy=timers.target
`);
    systemctl('daemon-reload');
    systemctl('enable', `${name}.timer`);
    systemctl('restart', `${name}.timer`);
  },

  unschedule(name) {
    // Only the timer is stopped, so a check that is finishing up is left alone.
    if (isScheduled(name)) systemctl('disable', '--now', `${name}.timer`);
    for (const kind of ['timer', 'service']) rmSync(join(UNITS, `${name}.${kind}`), { force: true });
    systemctl('daemon-reload');
  },

  isScheduled,
};
