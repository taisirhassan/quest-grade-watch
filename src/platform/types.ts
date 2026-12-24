import type { Browser } from '../types.ts';

export interface Job {
  name: string;
  /** Program and arguments, each passed on exactly as written. */
  command: [string, ...string[]];
  minutes: number;
}

/** Everything that differs between operating systems. */
export interface Platform {
  /** Where settings and the saved login live. */
  home: string;
  computer: string;
  loginHowto: string;
  alertHelp: string;
  browsers: { channel: Browser; path: string }[];
  notify: (title: string, message: string) => Promise<unknown>;
  /** Run the job every few minutes, replacing any earlier schedule with the same name. */
  schedule: (job: Job) => void;
  /** Stop the job. This may end the current process if the job started it, so call it last. */
  unschedule: (name: string) => void;
  isScheduled: (name: string) => boolean;
}
