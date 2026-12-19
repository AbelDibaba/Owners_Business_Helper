// Background jobs with pg-boss (Architecture.md §7). Agreed on Day 24: the job code lives here and,
// on staging, runs inside the API process until the separate worker service is added at launch.
//   * `deliver-notification`: one in-app notification → the person's Telegram (3 retries); in quiet
//     hours it is put back to run when they end. One job per notification at a time (stately queue).
//   * `telegram-sweep`: every 5 minutes, catches notifications whose job was never queued (e.g. the
//     API restarted at that moment).
import { PgBoss } from 'pg-boss';
import { deliverTelegram, missedTelegram, type DeliverDeps } from './telegram.ts';

export const DELIVER = 'deliver-notification';
export const SWEEP = 'telegram-sweep';

export interface Jobs {
  /** Queue Telegram delivery for a new notification. */
  enqueue(notificationId: string): Promise<void>;
  stop(): Promise<void>;
}

type Log = { warn: (o: object, m: string) => void; info?: (o: object, m: string) => void };

export async function startJobs(opts: DeliverDeps & { connectionString: string; log?: Log; schedule?: boolean }): Promise<Jobs> {
  const boss = new PgBoss({ connectionString: opts.connectionString, schema: 'pgboss', createSchema: false }); // the migration creates the schema
  boss.on('error', (err) => opts.log?.warn({ err }, 'job queue error'));
  await boss.start();
  await boss.createQueue(DELIVER, { policy: 'stately', retryLimit: 3, retryDelay: 30, retryBackoff: true });
  await boss.createQueue(SWEEP, { policy: 'stately' });

  const enqueue = async (id: string, startAfter?: Date) => {
    await boss.send(DELIVER, { id }, { singletonKey: id, ...(startAfter ? { startAfter } : {}) });
  };

  await boss.work<{ id: string }>(DELIVER, async ([job]) => {
    if (!job) return;
    const result = await deliverTelegram(opts, job.data.id);
    if (result.status === 'held') await enqueue(job.data.id, result.until);
  });
  await boss.work(SWEEP, async () => {
    for (const id of await missedTelegram(opts.pool)) await enqueue(id);
  });
  if (opts.schedule !== false) await boss.schedule(SWEEP, '*/5 * * * *');

  return {
    enqueue: (id) => enqueue(id).catch((err) => opts.log?.warn({ err, id }, 'could not queue a notification')),
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
