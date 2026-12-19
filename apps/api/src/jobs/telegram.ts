// Telegram delivery (Day 24; Architecture.md §7 `deliver-notification`, §8; Database_Design.md
// `notification`, `notification_pref`). Agreed on Day 24:
//   * everything that reaches a person's bell also goes to Telegram while it is linked and on;
//   * in quiet hours (Addis Ababa time) the message waits and is sent when they end;
//   * written in the person's language, with the business name and an "Open" link to the record.
// Runs with the worker's database user (no row rules): it reads one person's notification and writes
// one `telegram` row per delivery (sending → sent or failed), which also stops a second send.
import type pg from 'pg';
import { recordPath } from '@obh/shared';
import en from '../../../web/src/locales/en.json' with { type: 'json' };
import am from '../../../web/src/locales/am.json' with { type: 'json' };
import { escapeHtml, TelegramError, type TelegramMessage, type TelegramSender } from '../telegram.ts';

export type Lang = 'am' | 'en';
const LOCALES = { en, am } as const;
type Dict = { [key: string]: string | Dict };

/** A text from the web app's wording files (`a.b.c`), with {{name}} filled in; English if missing. */
export function say(lang: Lang, key: string, vars: Record<string, string> = {}): string {
  const find = (d: Dict) => key.split('.').reduce<string | Dict | undefined>((o, k) => (typeof o === 'object' ? o[k] : undefined), d);
  const found = find(LOCALES[lang] as Dict) ?? find(LOCALES.en as Dict);
  const text = typeof found === 'string' ? found : key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');
}

const ADDIS_OFFSET = 180; // minutes; Ethiopia has no daylight saving
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** When quiet hours (Addis Ababa time, may cross midnight) are on at `now`: the moment they end. */
export function quietUntil(now: Date, from: string, to: string): Date | null {
  const m = Math.floor((now.getTime() / 60_000 + ADDIS_OFFSET) % 1440);
  const f = minutes(from);
  const t = minutes(to);
  const inside = f < t ? m >= f && m < t : m >= f || m < t;
  if (!inside) return null;
  const startOfMinute = Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(startOfMinute + ((t - m + 1440) % 1440) * 60_000);
}

interface Row {
  id: string; user_id: string; business_id: string | null; activity_id: string | null; title: string;
  created_at: Date; read_at: Date | null; chat_id: string | null; linked_at: Date | null; lang: Lang;
  channels: string[] | null; quiet_from: string | null; quiet_to: string | null; business_name: string | null;
  record_type: string | null; record_id: string | null; action: string | null; summary: string | null;
  source_type: string | null; actor_name: string | null; contact_name: string | null;
}

/** The message: business in bold, who did what (and "by phone"), the detail, and an Open link. */
export function telegramMessage(r: Row, webOrigin: string): TelegramMessage {
  const lines = [`<b>${escapeHtml(r.business_name ?? say(r.lang, 'businesses.general'))}</b>`];
  if (r.action) {
    const who = (r.source_type === 'outside_direct' ? r.contact_name ?? r.actor_name : r.actor_name) ?? say(r.lang, 'escalations.someone');
    const what = say(r.lang, `activity.${r.action}`);
    const byPhone = r.source_type === 'outside_by_phone' ? ` · ${say(r.lang, 'activity.source.byPhone', { name: r.contact_name ?? '' })}` : '';
    lines.push(escapeHtml(`${who} ${what === `activity.${r.action}` ? r.action.replace(/_/g, ' ') : what}${byPhone}`));
    if (r.summary) lines.push(`<i>${escapeHtml(r.summary)}</i>`);
  } else {
    lines.push(escapeHtml(r.title));
  }
  const path = r.record_type && r.record_id ? recordPath(r.business_id, r.record_type, r.record_id) : null;
  if (!path) return { html: lines.join('\n') };
  const url = `${webOrigin.replace(/\/$/, '')}${path}`;
  // Telegram buttons need a public https address; locally the link goes in the text.
  if (url.startsWith('https://')) return { html: lines.join('\n'), button: { text: say(r.lang, 'telegram.open'), url } };
  return { html: `${lines.join('\n')}\n${escapeHtml(url)}` };
}

const SELECT = `
  select n.id, n.user_id, n.business_id, n.activity_id, n.title, n.created_at, n.read_at,
         p.telegram_chat_id::text as chat_id, p.telegram_linked_at as linked_at,
         coalesce(p.language, acc.default_language, 'am') as lang,
         pref.channels, to_char(pref.quiet_from, 'HH24:MI') as quiet_from, to_char(pref.quiet_to, 'HH24:MI') as quiet_to,
         b.name as business_name, a.record_type, a.record_id, a.action, a.summary, a.source_type,
         actor.full_name as actor_name, c.name as contact_name
  from notification n
  join profile p on p.id = n.user_id
  left join notification_pref pref on pref.user_id = n.user_id and pref.business_id is null
       and pref.event_type is null and pref.archived_at is null
  left join business b on b.id = n.business_id
  left join activity a on a.id = n.activity_id
  left join account acc on acc.id = coalesce(b.account_id, a.account_id)
  left join profile actor on actor.id = a.actor_user_id
  left join contact c on c.id = a.source_contact_id`;

export type Delivery = { status: 'sent' | 'skipped' } | { status: 'held'; until: Date };

export interface DeliverDeps {
  pool: pg.Pool;
  sender: TelegramSender;
  webOrigin: string;
}

/**
 * Sends one in-app notification to the person's Telegram, if they linked it and have it on.
 * Throws when Telegram fails for a reason worth retrying (the job runs again).
 */
export async function deliverTelegram(deps: DeliverDeps, notificationId: string, now = new Date()): Promise<Delivery> {
  const { rows: [r] } = await deps.pool.query<Row>(`${SELECT} where n.id = $1 and n.channel = 'in_app'`, [notificationId]);
  if (!r || !r.activity_id || !r.chat_id || !r.channels?.includes('telegram')) return { status: 'skipped' };
  // Nothing from before linking, nothing stale, and nothing already read in the app.
  if (r.linked_at && r.created_at < r.linked_at) return { status: 'skipped' };
  if (now.getTime() - r.created_at.getTime() > 24 * 3600_000 || r.read_at) return { status: 'skipped' };
  if (r.quiet_from && r.quiet_to) {
    const until = quietUntil(now, r.quiet_from, r.quiet_to);
    if (until) return { status: 'held', until };
  }

  const claim = await deps.pool.query(
    `insert into notification (user_id, business_id, activity_id, channel, title, status)
     values ($1, $2, $3, 'telegram', $4, 'sending')
     on conflict (user_id, activity_id) where activity_id is not null and channel = 'telegram'
     do update set status = 'sending' where notification.status = 'failed'
     returning id`,
    [r.user_id, r.business_id, r.activity_id, r.title],
  );
  const telegramRow = claim.rows[0]?.id as string | undefined;
  if (!telegramRow) return { status: 'skipped' }; // already sent (or being sent)

  try {
    await deps.sender.send(r.chat_id, telegramMessage(r, deps.webOrigin));
  } catch (err) {
    await deps.pool.query(`update notification set status = 'failed' where id = $1`, [telegramRow]);
    if (err instanceof TelegramError && err.blocked) {
      // They blocked or deleted the bot: unlink, so nothing more is tried.
      await deps.pool.query(
        `update profile set telegram_chat_id = null, telegram_linked_at = null where id = $1 and telegram_chat_id = $2`,
        [r.user_id, r.chat_id],
      );
      return { status: 'skipped' };
    }
    throw err;
  }
  await deps.pool.query(`update notification set status = 'sent', sent_at = now() where id = $1`, [telegramRow]);
  return { status: 'sent' };
}

/** In-app notifications from the last 30 minutes that should go to Telegram but have no delivery yet. */
export async function missedTelegram(pool: pg.Pool): Promise<string[]> {
  const { rows } = await pool.query(
    `select n.id from notification n
     join profile p on p.id = n.user_id and p.telegram_chat_id is not null
     join notification_pref pref on pref.user_id = n.user_id and pref.business_id is null
          and pref.event_type is null and pref.archived_at is null and 'telegram' = any(pref.channels)
     where n.channel = 'in_app' and n.activity_id is not null and n.read_at is null
       and n.created_at > now() - interval '30 minutes' and n.created_at >= p.telegram_linked_at
       and not exists (select 1 from notification t where t.channel = 'telegram' and t.user_id = n.user_id
                       and t.activity_id = n.activity_id and t.status <> 'failed')
     order by n.created_at`,
  );
  return rows.map((r) => r.id as string);
}
