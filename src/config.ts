import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { readJson, writeJson } from './files.ts';
import { findBrowser, platform } from './platform/index.ts';
import type { Config } from './types.ts';

export const HOME = process.env.QGW_HOME || platform.home;

export const paths = {
  config: join(HOME, 'config.json'),
  state: join(HOME, 'state.json'),
  session: join(HOME, 'session.json'),
  profile: join(HOME, 'browser-profile'),
  lock: join(HOME, 'watch.lock'),
  log: join(HOME, 'watch.log'),
};

export const DEFAULTS = {
  url: 'https://quest.pecs.uwaterloo.ca/psc/SS/ACADEMIC/SA/c/NUI_FRAMEWORK.PT_AGSTARTPAGE_NUI.GBL?CONTEXTIDPARAMS=TEMPLATE_ID%3aPTPPNAVCOL&scname=ADMN_GRADES&PanelCollapsible=Y&PTPPB_GROUPLET_ID=UWSA_GRADES&CRefName=ADMN_NAVCOLL_4&AJAXTransfer=Y',
  showGrades: true,
  intervalMinutes: 30,
  ntfyServer: 'https://ntfy.sh',
} satisfies Partial<Config>;

/** Saved settings, or null before setup. */
export function loadConfig(): Config | null {
  const saved = readJson<Omit<Config, 'browser'> & Partial<Config>>(paths.config);
  return saved && { ...DEFAULTS, ...saved, browser: saved.browser ?? findBrowser() };
}

export const saveConfig = (config: Config) => writeJson(paths.config, config);

// ntfy topics have no password: the unguessable name is what keeps them private.
export const newTopic = () => `qgw-${randomBytes(16).toString('hex')}`;
