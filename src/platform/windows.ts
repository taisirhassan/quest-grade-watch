import { execFile, execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Platform } from './types.ts';

const local = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
const programs = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], local]
  .filter((folder) => folder !== undefined);

// Windows PowerShell 5.1 comes with Windows and can show notifications. PowerShell 7 cannot.
const POWERSHELL = join(process.env.SYSTEMROOT ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const POWERSHELL_APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

/** Values go in as environment variables, never as part of the script. */
function powershell(script: string, values: Record<string, string>) {
  const encoded = Buffer.from(`$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'\n${script}`, 'utf16le');
  return {
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-EncodedCommand', encoded.toString('base64')],
    options: { env: { ...process.env, ...values }, windowsHide: true, timeout: 60_000 },
  };
}

function runScript(script: string, values: Record<string, string>): string {
  const { args, options } = powershell(script, values);
  return execFileSync(POWERSHELL, args, { ...options, encoding: 'utf8', stdio: 'pipe' });
}

/** Quote one argument the way Windows programs split their command line. */
export const quoteArgument = (text: string) => `"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

export const windows: Platform = {
  home: join(local, 'quest-grade-watch'),
  computer: 'PC',
  loginHowto: 'Double-click "Log in to Quest.cmd" in the quest-grade-watch folder.',
  alertHelp: 'Turn on notifications for Windows PowerShell in Settings > System > Notifications.',
  browsers: programs.flatMap((folder) => [
    { channel: 'chrome' as const, path: join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { channel: 'msedge' as const, path: join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
  ]).sort((a, b) => a.channel.localeCompare(b.channel)),

  notify(title, message) {
    const { args, options } = powershell(`
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$null = $text.Item(0).AppendChild($xml.CreateTextNode($env:QGW_TITLE))
$null = $text.Item(1).AppendChild($xml.CreateTextNode($env:QGW_MESSAGE))
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:QGW_APP).Show($toast)
`, { QGW_TITLE: title, QGW_MESSAGE: message, QGW_APP: POWERSHELL_APP_ID });
    return promisify(execFile)(POWERSHELL, args, options);
  },

  schedule({ name, command, minutes }) {
    // conhost --headless keeps a black window from flashing up at every check.
    runScript(`
$every = New-TimeSpan -Seconds $env:QGW_SECONDS
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $env:QGW_ARGUMENTS
$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date) + $every) -RepetitionInterval $every
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
$null = Register-ScheduledTask -TaskName $env:QGW_NAME -Action $action -Trigger $trigger -Settings $settings -Force
`, {
      QGW_NAME: name,
      QGW_ARGUMENTS: ['--headless', ...command.map(quoteArgument)].join(' '),
      QGW_SECONDS: String(Math.round(minutes * 60)),
    });
  },

  unschedule(name) {
    runScript(`
Get-ScheduledTask | Where-Object TaskName -eq $env:QGW_NAME | Unregister-ScheduledTask -Confirm:$false
`, { QGW_NAME: name });
  },

  isScheduled: (name) => runScript(`
@(Get-ScheduledTask | Where-Object TaskName -eq $env:QGW_NAME).Count
`, { QGW_NAME: name }).trim() !== '0',
};
