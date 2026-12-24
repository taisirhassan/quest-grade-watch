export type Browser = 'chrome' | 'msedge';

export interface Config {
  url: string;
  term: string;
  /** Empty until the first login when every graded course is wanted. */
  watch: string[];
  browser: Browser;
  /** Whether alerts include the mark or only say that it posted. */
  showGrades: boolean;
  intervalMinutes: number;
  ntfyServer: string;
  /** Null when phone alerts are off. */
  ntfyTopic: string | null;
}

export interface GradeRow {
  course: string;
  description: string;
  grade: string;
}

export type Grades = Record<string, string>;

/** What one visit to Quest found. */
export type ReadResult =
  | { status: 'ok'; rows: GradeRow[] }
  | { status: 'login' }
  | { status: 'error'; reason: string };

export type Channel = 'computer' | 'phone';

export interface AlertText {
  title: string;
  message: string;
  priority: number;
}

export interface QueuedAlert extends AlertText {
  /** Channels that have not accepted the alert yet. */
  channels: Channel[];
  /** Set on alerts that stop being true once a read succeeds. */
  untilGoodRead?: boolean;
}

export type Senders = Record<Channel, (alert: AlertText, config: Config) => Promise<unknown>>;

export interface State {
  /** Every grade seen so far, used to spot what is new. */
  grades: Grades | null;
  /** Courses without a real grade in the last good read, or null before the first one. */
  pending: string[] | null;
  done: boolean;
  failures: number;
  /** When each kind of problem was last alerted, cleared by a good read. */
  problemAlerts: { login?: number; error?: number };
  loggedInAt: number | null;
  lastOkAt: number | null;
  outbox: QueuedAlert[];
}

export type Log = (line: string) => void;
