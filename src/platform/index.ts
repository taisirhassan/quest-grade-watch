import { existsSync } from 'node:fs';
import type { Browser } from '../types.ts';
import { linux } from './linux.ts';
import { mac } from './mac.ts';
import type { Platform } from './types.ts';
import { windows } from './windows.ts';

const supported: Partial<Record<NodeJS.Platform, Platform>> = { darwin: mac, linux, win32: windows };

function currentPlatform(): Platform {
  const found = supported[process.platform];
  if (!found) throw new Error('Quest Grade Watch works on Windows, macOS and Linux.');
  return found;
}

export const platform = currentPlatform();

export function findBrowser(): Browser {
  const found = platform.browsers.find(({ path }) => existsSync(path));
  if (!found) throw new Error('Install Google Chrome or Microsoft Edge first.');
  return found.channel;
}
