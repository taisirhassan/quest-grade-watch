import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { readSaved, writeJson } from './files.ts';
import { findBrowser, platform } from './platform/index.ts';
import { BrowserSchema, ConfigSchema, type Config } from './types.ts';

export const HOME = process.env.QGW_HOME || platform.home;

export const paths = {
  config: join(HOME, 'config.json'),
  state: join(HOME, 'state.json'),
  session: join(HOME, 'session.json'),
  profile: join(HOME, 'browser-profile'),
  lock: join(HOME, 'watch.lock'),
  log: join(HOME, 'watch.log'),
};

// Settings saved before Chrome was supported do not name a browser.
const SavedConfigSchema = ConfigSchema.extend({ browser: BrowserSchema.default(() => findBrowser()) });

/** Saved settings, or null before setup. */
export const loadConfig = (): Config | null => readSaved(paths.config, SavedConfigSchema);

export const saveConfig = (config: Config) => writeJson(paths.config, config);

// ntfy topics have no password: the unguessable name is what keeps them private.
export const newTopic = () => `qgw-${randomBytes(16).toString('hex')}`;
