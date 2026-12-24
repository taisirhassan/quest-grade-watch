import { platform } from './platform/index.ts';
import type { AlertText, Channel, Config, Log, QueuedAlert, Senders, State } from './types.ts';

export const senders: Senders = {
  computer: ({ title, message }) => platform.notify(title, message),

  phone: async ({ title, message, priority }, config) => {
    const response = await fetch(config.ntfyServer, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: config.ntfyTopic, title, message, priority }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`ntfy answered ${response.status}`);
  },
};

/** An alert stays queued per channel until that channel accepts it. */
export function queueAlert(
  state: State,
  config: Pick<Config, 'ntfyTopic'>,
  alert: Partial<QueuedAlert> & Pick<AlertText, 'title' | 'message'>,
): void {
  state.outbox.push({ priority: 3, channels: config.ntfyTopic ? ['computer', 'phone'] : ['computer'], ...alert });
}

/**
 * `save` runs after each accepted alert, so a crash cannot resend the whole queue.
 * Once a channel fails, its later grade alerts wait too, so an old mark never arrives after its correction.
 */
export async function deliverAlerts(
  state: State,
  config: Config,
  { log, save = () => {}, via = senders }: { log: Log; save?: () => void; via?: Senders },
): Promise<void> {
  const failed = new Set<Channel>();
  for (const alert of state.outbox) {
    // Decided now rather than when queued, so turning grades off also covers alerts still waiting.
    const text = config.showGrades ? alert : { ...alert, ...alert.withoutGrade };
    // Phone alerts may have been turned off since this one was queued.
    if (!config.ntfyTopic) alert.channels = alert.channels.filter((name) => name !== 'phone');
    for (const channel of [...alert.channels]) {
      if (failed.has(channel) && !alert.untilGoodRead) continue;
      try {
        await via[channel](text, config);
        alert.channels = alert.channels.filter((name) => name !== channel);
        save();
      } catch (error) {
        failed.add(channel);
        log(`${channel} alert failed, will retry: ${error instanceof Error ? error.message : error}`);
      }
    }
  }
  state.outbox = state.outbox.filter((alert) => alert.channels.length);
  save();
}
