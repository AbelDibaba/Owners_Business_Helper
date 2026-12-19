// Telegram linking, the person's notification settings and the bot's webhook (Day 24;
// API_Documentation.md §2 `/me/telegram-link`, §10 `/notification-preferences`, §12 `/hooks/telegram`;
// Database_Design.md `profile`, `notification_pref`). Agreed on Day 24:
//   * the app gives a one-time code (15 minutes); the person taps Start in the bot (t.me/<bot>?start=<code>);
//   * linking turns Telegram on; /stop in the bot or Disconnect in the app unlinks;
//   * one general setting per person: Telegram on/off and quiet hours (per-business settings are P2).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  notificationPrefsSchema, telegramLinkSchema, updateNotificationPrefsSchema, type NotificationPrefs, type TelegramLink,
} from '@obh/shared';
import { withUser } from '../db.ts';
import { HttpError, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { say, type Lang } from '../jobs/telegram.ts';
import { escapeHtml, type TelegramSender, type TelegramUpdate } from '../telegram.ts';
import { common, json, type Db } from './common.ts';

export interface TelegramOptions {
  sender: TelegramSender;
  botUsername: string;
  /** Telegram sends this in X-Telegram-Bot-Api-Secret-Token; null: no webhook (local polling). */
  webhookSecret: string | null;
}

const LINK_MINUTES = 15;
const hash = (code: string) => createHash('sha256').update(code).digest('hex');

async function loadPrefs(db: Db, userId: string, bot: string | null): Promise<NotificationPrefs> {
  const { rows: [r] } = await db.query(
    `select p.telegram_chat_id is not null as linked, coalesce('telegram' = any(n.channels), false) as enabled,
            to_char(n.quiet_from, 'HH24:MI') as quiet_from, to_char(n.quiet_to, 'HH24:MI') as quiet_to
     from profile p
     left join notification_pref n on n.user_id = p.id and n.business_id is null and n.event_type is null and n.archived_at is null
     where p.id = $1`, [userId]);
  return {
    telegram: { linked: !!r?.linked, enabled: !!r?.linked && !!r?.enabled, bot },
    quietHours: r?.quiet_from ? { from: r.quiet_from, to: r.quiet_to } : null,
  };
}

/** Turns Telegram on in the person's general setting (keeps their quiet hours). */
async function enableTelegram(db: Db | pg.Pool, userId: string) {
  await db.query(
    `insert into notification_pref (user_id, channels, created_by, updated_by) values ($1, '{in_app,telegram}', $1, $1)
     on conflict (user_id, business_id, event_type) do update
       set channels = array(select distinct unnest(notification_pref.channels || '{telegram}'::text[]) order by 1),
           archived_at = null, updated_by = $1`, [userId]);
}

/** What the bot does with a message: `/start <code>` links, `/stop` unlinks, anything else explains. */
export async function handleBotUpdate(pool: pg.Pool, sender: TelegramSender, update: TelegramUpdate): Promise<void> {
  const msg = update.message;
  if (!msg?.text || msg.chat.type !== 'private') return;
  const chatId = msg.chat.id;
  const guess: Lang = msg.from?.language_code === 'am' ? 'am' : 'en';
  const reply = (lang: Lang, key: string, vars?: Record<string, string>) =>
    sender.send(chatId, { html: escapeHtml(say(lang, key, vars)) });
  const [command, arg] = msg.text.trim().split(/\s+/, 2);

  if (command === '/start' && arg) {
    const { rows: [p] } = await pool.query(
      `update profile set telegram_chat_id = $2, telegram_linked_at = now(),
              telegram_link_code_hash = null, telegram_link_expires_at = null
       where telegram_link_code_hash = $1 and telegram_link_expires_at > now()
       returning id, full_name, coalesce(language, 'am') as lang`, [hash(arg), chatId]);
    if (!p) return reply(guess, 'telegram.badCode');
    await enableTelegram(pool, p.id);
    return reply(p.lang, 'telegram.linked', { name: p.full_name ?? '' });
  }
  if (command === '/stop') {
    const { rows } = await pool.query(
      `update profile set telegram_chat_id = null, telegram_linked_at = null where telegram_chat_id = $1
       returning coalesce(language, 'am') as lang`, [chatId]);
    return reply(rows[0]?.lang ?? guess, 'telegram.stopped');
  }
  return reply(guess, 'telegram.hello');
}

export function telegramRoutes(
  v1: FastifyInstance,
  opts: {
    apiPool: pg.Pool;
    workerPool?: pg.Pool;
    telegram: TelegramOptions | null;
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  },
) {
  const { apiPool, workerPool, telegram, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const bot = telegram?.botUsername ?? null;

  v1.post('/me/telegram-link', {
    ...pre,
    schema: {
      tags: ['Me'], summary: 'A one-time code and the bot link to connect Telegram (valid 15 minutes)',
      response: { 200: json(telegramLinkSchema), 503: errorReply('Telegram is not set up on this server'), ...common },
    },
  }, async (req): Promise<TelegramLink> => {
    if (!telegram) throw new HttpError(503, 'TELEGRAM_OFF', 'Telegram is not set up on this server.');
    const code = randomBytes(12).toString('base64url');
    const expiresAt = new Date(Date.now() + LINK_MINUTES * 60_000);
    await run(req, (db) => db.query(
      `update profile set telegram_link_code_hash = $2, telegram_link_expires_at = $3 where id = $1`,
      [req.userId, hash(code), expiresAt]));
    return { code, url: `https://t.me/${telegram.botUsername}?start=${code}`, expiresAt: expiresAt.toISOString() };
  });

  v1.delete('/me/telegram-link', {
    ...pre,
    schema: { tags: ['Me'], summary: 'Disconnect Telegram', response: { 200: json(notificationPrefsSchema), ...common } },
  }, async (req) => run(req, async (db) => {
    await db.query(
      `update profile set telegram_chat_id = null, telegram_linked_at = null,
              telegram_link_code_hash = null, telegram_link_expires_at = null where id = $1`, [req.userId]);
    return loadPrefs(db, req.userId!, bot);
  }));

  v1.get('/notification-preferences', {
    ...pre,
    schema: { tags: ['Notifications'], summary: 'Your notification settings: Telegram and quiet hours', response: { 200: json(notificationPrefsSchema), ...common } },
  }, async (req) => run(req, (db) => loadPrefs(db, req.userId!, bot)));

  v1.put('/notification-preferences', {
    ...pre,
    schema: {
      tags: ['Notifications'], summary: 'Change your notification settings',
      body: json(updateNotificationPrefsSchema, 'input'), response: { 200: json(notificationPrefsSchema), ...common },
    },
  }, async (req) => {
    const body = parse(updateNotificationPrefsSchema, req.body);
    return run(req, async (db) => {
      await db.query(
        `insert into notification_pref (user_id, channels, quiet_from, quiet_to, created_by, updated_by)
         values ($1, $2, $3, $4, $1, $1)
         on conflict (user_id, business_id, event_type) do update
           set channels = excluded.channels, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to,
               archived_at = null, updated_by = $1`,
        [req.userId, body.telegramEnabled ? ['in_app', 'telegram'] : ['in_app'], body.quietHours?.from ?? null, body.quietHours?.to ?? null]);
      return loadPrefs(db, req.userId!, bot);
    });
  });

  // Telegram's calls (staging and production). Checked with the secret set by setWebhook.
  if (telegram?.webhookSecret && workerPool) {
    const secret = Buffer.from(telegram.webhookSecret);
    v1.post('/hooks/telegram', {
      schema: { tags: ['Webhooks'], summary: 'Bot updates from Telegram', hide: true },
    }, async (req, reply) => {
      const given = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] ?? ''));
      if (given.length !== secret.length || !timingSafeEqual(given, secret)) {
        return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: 'Not Telegram.', details: {} } });
      }
      try {
        await handleBotUpdate(workerPool, telegram.sender, req.body as TelegramUpdate);
      } catch (err) {
        req.log.warn({ err }, 'telegram update failed');
      }
      return { ok: true }; // never make Telegram retry an update we could not handle
    });
  }
}
