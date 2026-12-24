import { z } from 'zod';

// Anything read back from disk is checked against a schema, and its type comes from that schema.

export const BrowserSchema = z.enum(['chrome', 'msedge']);
export type Browser = z.infer<typeof BrowserSchema>;

export const ConfigSchema = z.object({
  url: z.url().default('https://quest.pecs.uwaterloo.ca/psc/SS/ACADEMIC/SA/c/NUI_FRAMEWORK.PT_AGSTARTPAGE_NUI.GBL?CONTEXTIDPARAMS=TEMPLATE_ID%3aPTPPNAVCOL&scname=ADMN_GRADES&PanelCollapsible=Y&PTPPB_GROUPLET_ID=UWSA_GRADES&CRefName=ADMN_NAVCOLL_4&AJAXTransfer=Y'),
  term: z.string(),
  /** Empty until the first login when every graded course is wanted. */
  watch: z.array(z.string()),
  browser: BrowserSchema,
  /** Whether alerts include the mark or only say that it posted. */
  showGrades: z.boolean().default(true),
  intervalMinutes: z.number().min(30, 'must be 30 or more, to go easy on Quest').default(30),
  ntfyServer: z.url().default('https://ntfy.sh'),
  /** Null when phone alerts are off. */
  ntfyTopic: z.string().nullable(),
});
export type Config = z.infer<typeof ConfigSchema>;

export const ChannelSchema = z.enum(['computer', 'phone']);
export type Channel = z.infer<typeof ChannelSchema>;

const AlertTextSchema = z.object({ title: z.string(), message: z.string(), priority: z.number() });
export type AlertText = z.infer<typeof AlertTextSchema>;

export const QueuedAlertSchema = AlertTextSchema.extend({
  /** Channels that have not accepted the alert yet. */
  channels: z.array(ChannelSchema),
  /** What to send instead when grades are to be left out. */
  withoutGrade: z.object({ title: z.string(), message: z.string() }).optional(),
  /** Set on alerts that are out of date once a later read succeeds. */
  untilGoodRead: z.boolean().optional(),
});
export type QueuedAlert = z.infer<typeof QueuedAlertSchema>;

const GradesSchema = z.record(z.string(), z.string());
export type Grades = z.infer<typeof GradesSchema>;

export const StateSchema = z.object({
  /** Every grade seen so far, used to spot what is new. */
  grades: GradesSchema.nullable().default(null),
  /** Courses without a real grade in the last good read, or null before the first one. */
  pending: z.array(z.string()).nullable().default(null),
  done: z.boolean().default(false),
  failures: z.number().default(0),
  /** When each kind of problem was last alerted, cleared by a good read. */
  problemAlerts: z.object({ login: z.number().optional(), error: z.number().optional() }).default({}),
  loggedInAt: z.number().nullable().default(null),
  lastOkAt: z.number().nullable().default(null),
  outbox: z.array(QueuedAlertSchema).default([]),
});
export type State = z.infer<typeof StateSchema>;

export const CookiesSchema = z.array(z.looseObject({
  name: z.string(),
  value: z.string(),
  domain: z.string(),
  path: z.string(),
  expires: z.number(),
  httpOnly: z.boolean(),
  secure: z.boolean(),
  sameSite: z.enum(['Strict', 'Lax', 'None']),
}));

export interface GradeRow {
  course: string;
  description: string;
  grade: string;
}

/** What one visit to Quest found. */
export type ReadResult =
  | { status: 'ok'; rows: GradeRow[] }
  | { status: 'login' }
  | { status: 'error'; reason: string };

export type Senders = Record<Channel, (alert: AlertText, config: Config) => Promise<unknown>>;

export type Log = (line: string) => void;
