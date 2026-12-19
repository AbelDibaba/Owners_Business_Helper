// Telegram and notification settings through the real API (Day 24): linking with a one-time code
// through the bot's webhook, /stop and Disconnect; the app language saved to the profile; delivery of a
// notification to Telegram in the person's language with an Open link, once only; quiet hours hold it;
// Telegram off, failures (retry) and a blocked bot; the pg-boss queue end to end (PRD ACT-3, "Alerts";
// API_Documentation.md §2 `/me`, `/me/telegram-link`, §10 `/notification-preferences`, §12
// `/hooks/telegram`). Test users use +2519206… and +2519207….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { notificationPrefsSchema, telegramLinkSchema, type NotificationPrefs } from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { deliverTelegram, missedTelegram, quietUntil } from '../src/jobs/telegram.ts';
import { startJobs } from '../src/jobs/index.ts';
import { TelegramError, type TelegramMessage, type TelegramSender } from '../src/telegram.ts';

const url = (user: string, pass: string) => `postgres://${user}:${pass}@127.0.0.1:54320/obh_dev?sslmode=disable`;
const ownerDb = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? url('obh', 'obh_dev_password') });
const apiPool = new pg.Pool({ connectionString: process.env.API_DATABASE_URL ?? url('obh_api', 'obh_api_dev') });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL ?? url('obh_auth', 'obh_auth_dev') });
const workerUrl = process.env.WORKER_DATABASE_URL ?? url('obh_worker', 'obh_worker_dev');
const workerPool = new pg.Pool({ connectionString: workerUrl });
const secret = 'test-secret-test-secret-test-secret-123';
const auth = createAuth({ authPool, apiPool, secret, baseURL: 'http://localhost:3000', webOrigin: 'http://localhost:5173' });

/** A fake Telegram: remembers what was sent; `fail` makes the next sends throw. */
const sent: { chatId: string; message: TelegramMessage }[] = [];
let fail: TelegramError | null = null;
const sender: TelegramSender = {
  async send(chatId, message) {
    if (fail) throw fail;
    sent.push({ chatId: String(chatId), message });
  },
};
const HOOK_SECRET = 'hook-secret-123';
const app = buildApp({
  healthPool: apiPool, apiPool, workerPool, auth, secret, liveNotifications: false,
  telegram: { sender, botUsername: 'obh_test_bot', webhookSecret: HOOK_SECRET },
});
const deps = { pool: workerPool, sender, webOrigin: 'https://app.example.com' };

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const people = {
  owner: { fullName: 'Wire Owner', phone: `+2519206${suffix}`, password: 'owner-test-pass' },
  staff: { fullName: 'Wire Staff', phone: `+2519207${suffix}`, password: 'staff-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', staff: '' };
const tokens = { owner: '', staff: '' };
const OWNER_CHAT = 7_000_000_000 + Number(suffix);
let accountId = '';
let businessId = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => t(request(app.server).put(`/api/v1${path}`)).send(body),
    delete: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const hook = (text: string, chatId = OWNER_CHAT, token = HOOK_SECRET) =>
  request(app.server).post('/api/v1/hooks/telegram').set('x-telegram-bot-api-secret-token', token)
    .send({ update_id: 1, message: { chat: { id: chatId, type: 'private' }, from: { language_code: 'en' }, text } });
const prefs = async (who: Who): Promise<NotificationPrefs> => notificationPrefsSchema.parse((await api(who).get('/notification-preferences')).body);
const sentTo = (chat: number) => sent.filter((s) => s.chatId === String(chat));

/** Staff raises a problem; returns the owner's in-app notification about it. */
async function ownerNotice(title: string): Promise<string> {
  const raised = await api('staff').post(`/businesses/${businessId}/escalations`, { type: 'problem', title });
  expect(raised.status).toBe(201);
  const { rows: [n] } = await ownerDb.query(
    `select n.id from notification n join activity a on a.id = n.activity_id
     where n.user_id = $1 and n.channel = 'in_app' and a.record_id = $2`, [ids.owner, raised.body.id]);
  return n.id as string;
}

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Wire Test Group', $1) returning id`, [ids.owner]);
  const role = await one(`insert into role (account_id, name) values ($1, 'Staff') returning id`, [accountId]);
  for (const action of ['view', 'create']) {
    await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, 'escalations', $2)`, [role, action]);
  }
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  businessId = (await api('owner').post('/businesses', { name: 'Wire EV', templateId: '01930000-0000-7000-8000-000000000001' })).body.id;
  await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids.staff, businessId, role]);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  const biz = [businessId];
  await ownerDb.query(`delete from notification where user_id = any($1) or business_id = any($2)`, [users, biz]);
  await ownerDb.query(`delete from notification_pref where user_id = any($1)`, [users]);
  await ownerDb.query(`delete from record_follower where business_id = any($1) or user_id = any($2)`, [biz, users]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from escalation where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from pipeline_stage where pipeline_def_id in (select id from pipeline_def where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_def where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from list_option where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from location where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from setup_checklist_item where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business_module where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from membership where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from private.sequence_counter where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('settings and linking', () => {
  it('saves the app language on the profile', async () => {
    const res = await api('owner').patch('/me', { language: 'en' });
    expect(res.status).toBe(200);
    expect(res.body.language).toBe('en');
    expect((await api('owner').patch('/me', { language: 'fr' })).status).toBe(400);
  });

  it('starts unlinked, with no quiet hours', async () => {
    expect(await prefs('owner')).toEqual({ telegram: { linked: false, enabled: false, bot: 'obh_test_bot' }, quietHours: null });
  });

  it('links Telegram with a one-time code through the bot, and turns it on', async () => {
    const res = await api('owner').post('/me/telegram-link');
    expect(res.status).toBe(200);
    const link = telegramLinkSchema.parse(res.body);
    expect(link.url).toBe(`https://t.me/obh_test_bot?start=${link.code}`);

    expect((await hook(`/start ${link.code}`, OWNER_CHAT, 'wrong')).status).toBe(401);
    expect((await hook(`/start ${link.code}`)).status).toBe(200);
    expect(sentTo(OWNER_CHAT).at(-1)!.message.html).toContain('Connected, Wire Owner.');
    expect(await prefs('owner')).toMatchObject({ telegram: { linked: true, enabled: true } });

    // The code works once.
    await hook(`/start ${link.code}`, OWNER_CHAT + 1);
    expect(sentTo(OWNER_CHAT + 1).at(-1)!.message.html).toContain('not valid or has expired');
    await hook('hello', OWNER_CHAT + 1);
    expect(sentTo(OWNER_CHAT + 1).at(-1)!.message.html).toContain('Connect Telegram');
  });

  it('checks quiet hours', async () => {
    const bad = await api('owner').put('/notification-preferences', { telegramEnabled: true, quietHours: { from: '22:00', to: '22:00' } });
    expect(bad.status).toBe(400);
    const ok = await api('owner').put('/notification-preferences', { telegramEnabled: true, quietHours: { from: '22:00', to: '07:00' } });
    expect(ok.body).toMatchObject({ telegram: { linked: true, enabled: true }, quietHours: { from: '22:00', to: '07:00' } });
    await api('owner').put('/notification-preferences', { telegramEnabled: true, quietHours: null });
  });

  it('works out when quiet hours end, in Addis Ababa time', () => {
    // 23:30 in Addis Ababa = 20:30 UTC; quiet 22:00–07:00 ends at 07:00 Addis = 04:00 UTC next day.
    expect(quietUntil(new Date('2026-12-19T20:30:00Z'), '22:00', '07:00')?.toISOString()).toBe('2026-12-20T04:00:00.000Z');
    expect(quietUntil(new Date('2026-12-19T09:00:00Z'), '22:00', '07:00')).toBeNull(); // 12:00 Addis
    expect(quietUntil(new Date('2026-12-19T10:15:00Z'), '13:00', '14:00')?.toISOString()).toBe('2026-12-19T11:00:00.000Z');
  });
});

describe('delivery', () => {
  it('sends a notification once, in the person\'s language, with an Open link; the bell is unchanged', async () => {
    const before = (await api('owner').get('/notifications')).body.unreadCount as number;
    const id = await ownerNotice('Cooler leaking');
    expect(await deliverTelegram(deps, id)).toEqual({ status: 'sent' });
    const msg = sentTo(OWNER_CHAT).at(-1)!.message;
    expect(msg.html).toContain('<b>Wire EV</b>');
    expect(msg.html).toContain('Wire Staff raised it');
    expect(msg.html).toContain('Cooler leaking');
    expect(msg.button).toEqual({ text: 'Open', url: expect.stringMatching(new RegExp(`^https://app.example.com/businesses/${businessId}/escalations/`)) });

    expect(await deliverTelegram(deps, id)).toEqual({ status: 'skipped' }); // never twice
    const after = await api('owner').get('/notifications');
    expect(after.body.unreadCount).toBe(before + 1);
    expect(after.body.data.every((n: { title: string }) => n.title)).toBe(true);
    const { rows } = await ownerDb.query(`select status, sent_at from notification where user_id = $1 and channel = 'telegram'`, [ids.owner]);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('sent');
  });

  it('writes in Amharic for an Amharic profile', async () => {
    await api('owner').patch('/me', { language: 'am' });
    await deliverTelegram(deps, await ownerNotice('Fridge'));
    const msg = sentTo(OWNER_CHAT).at(-1)!.message;
    expect(msg.html).toContain('Wire Staff አቀረበ');
    expect(msg.button?.text).toBe('ክፈት');
    await api('owner').patch('/me', { language: 'en' });
  });

  it('holds messages in quiet hours, and sends nothing while Telegram is off', async () => {
    await api('owner').put('/notification-preferences', { telegramEnabled: true, quietHours: { from: '00:00', to: '23:59' } });
    const held = await deliverTelegram(deps, await ownerNotice('Night one'), new Date('2026-12-19T09:00:00Z'));
    expect(held).toEqual({ status: 'held', until: new Date('2026-12-19T20:59:00Z') });

    await api('owner').put('/notification-preferences', { telegramEnabled: false, quietHours: null });
    const count = sent.length;
    expect(await deliverTelegram(deps, await ownerNotice('Off one'))).toEqual({ status: 'skipped' });
    expect(sent.length).toBe(count);
    await api('owner').put('/notification-preferences', { telegramEnabled: true, quietHours: null });
  });

  it('retries after a Telegram failure, and unlinks when the bot is blocked', async () => {
    const id = await ownerNotice('Flaky');
    fail = new TelegramError(502, 'Bad Gateway');
    await expect(deliverTelegram(deps, id)).rejects.toThrow('Bad Gateway');
    fail = null;
    expect(await deliverTelegram(deps, id)).toEqual({ status: 'sent' });

    const blockedId = await ownerNotice('Blocked');
    fail = new TelegramError(403, 'Forbidden: bot was blocked by the user');
    expect(await deliverTelegram(deps, blockedId)).toEqual({ status: 'skipped' });
    fail = null;
    expect((await prefs('owner')).telegram.linked).toBe(false);
  });
});

describe('the job queue', () => {
  it('delivers a queued notification, and finds ones that were missed', async () => {
    const link = telegramLinkSchema.parse((await api('owner').post('/me/telegram-link')).body);
    await hook(`/start ${link.code}`);
    const id = await ownerNotice('Queued one');
    expect(await missedTelegram(workerPool)).toContain(id);

    const jobs = await startJobs({ ...deps, connectionString: workerUrl, schedule: false });
    try {
      await jobs.enqueue(id);
      for (let i = 0; i < 50 && !sentTo(OWNER_CHAT).some((s) => s.message.html.includes('Queued one')); i++) {
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(sentTo(OWNER_CHAT).some((s) => s.message.html.includes('Queued one'))).toBe(true);
      expect(await missedTelegram(workerPool)).not.toContain(id);
    } finally {
      await jobs.stop();
    }
  }, 20_000);
});

describe('disconnecting', () => {
  it('/stop in the bot and Disconnect in the app both unlink', async () => {
    await hook('/stop');
    expect(sentTo(OWNER_CHAT).at(-1)!.message.html).toContain('Disconnected.');
    expect((await prefs('owner')).telegram.linked).toBe(false);

    const link = telegramLinkSchema.parse((await api('owner').post('/me/telegram-link')).body);
    await hook(`/start ${link.code}`);
    const res = await api('owner').delete('/me/telegram-link');
    expect(res.status).toBe(200);
    expect(res.body.telegram).toEqual({ linked: false, enabled: false, bot: 'obh_test_bot' });
  });
});
