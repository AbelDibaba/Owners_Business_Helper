// In-app notifications and following records (API_Documentation.md §10 `/notifications`,
// `/followers/{recordType}/{recordId}`; PRD ACT-3 and the per-record part of ACT-4; Database_Design.md
// `notification`, `record_follower`). Agreed on Day 23: newest first with the unread count; each item
// carries its entry so the app shows it in the person's language; the owner follows every record of
// their businesses unless they choose otherwise; the creator and a task's assignee follow automatically.
// Only in-app rows are listed (Day 24: Telegram deliveries are rows with channel 'telegram').
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  FOLLOWABLE, followStatusSchema, notificationListQuerySchema, notificationSchema, notificationListSchema, readAllResponseSchema,
  setFollowRequestSchema, type FollowStatus, type Notification,
} from '@obh/shared';
import { withUser } from '../db.ts';
import { HttpError, notFound, parse } from '../http.ts';
import { UUID, common, json, page, type Db } from './common.ts';

const SELECT = `
  select n.id, n.business_id, b.name as business_name, n.title, n.body, n.created_at, n.read_at,
         a.id as activity_id, a.record_type, a.record_id, a.action, a.summary, a.actor_user_id, p.full_name as actor_name,
         a.created_at as activity_at, a.source_type, a.source_contact_id, c.name as source_contact_name
  from notification n
  left join business b on b.id = n.business_id
  left join activity a on a.id = n.activity_id
  left join profile p on p.id = a.actor_user_id
  left join contact c on c.id = a.source_contact_id`;

const toNotification = (r: any): Notification => ({
  id: r.id,
  businessId: r.business_id,
  businessName: r.business_name,
  title: r.title,
  body: r.body,
  createdAt: r.created_at.toISOString(),
  readAt: r.read_at ? r.read_at.toISOString() : null,
  activity: r.activity_id
    ? {
        id: r.activity_id, recordType: r.record_type, recordId: r.record_id, action: r.action, summary: r.summary,
        actor: r.actor_user_id ? { id: r.actor_user_id, name: r.actor_name } : null,
        source: { type: r.source_type, contact: r.source_contact_id ? { id: r.source_contact_id, name: r.source_contact_name } : null },
        createdAt: r.activity_at.toISOString(),
      }
    : null,
});

/** The followable record's business, read under the person's own rules: invisible means not found. */
async function recordBusiness(db: Db, recordType: string, recordId: string) {
  if (!(FOLLOWABLE as readonly string[]).includes(recordType) || !UUID.test(recordId)) throw notFound();
  // Tasks and contacts may sit in the owner's General space (no business): they carry the account.
  const account = recordType === 'task' || recordType === 'contact' ? 'coalesce(b.account_id, r.account_id)' : 'b.account_id';
  const { rows } = await db.query(
    `select r.business_id, ${account} as account_id
     from ${recordType} r left join business b on b.id = r.business_id
     where r.id = $1 and r.archived_at is null`, [recordId]);
  if (!rows[0]) throw notFound();
  return rows[0] as { business_id: string | null; account_id: string };
}

export function notificationRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Notifications'];
  const idParams = { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } };
  const followParams = {
    type: 'object',
    properties: { recordType: { type: 'string', enum: [...FOLLOWABLE] }, recordId: { type: 'string', format: 'uuid' } },
  };

  v1.get('/notifications', {
    ...pre,
    schema: {
      tags, summary: 'Your notifications, newest first, with the unread count',
      querystring: json(notificationListQuerySchema, 'input'), response: { 200: json(notificationListSchema), ...common },
    },
  }, async (req) => {
    const q = parse(notificationListQuerySchema, req.query);
    const pg_ = page(q);
    return run(req, async (db) => {
      // The row rules already limit notifications to the person's own.
      const { rows } = await db.query(
        `${SELECT} where n.channel = 'in_app' and ($1::boolean is not true or n.read_at is null)
         order by n.created_at desc, n.id desc limit $2 offset $3`, [q.unread ?? null, pg_.limit + 1, pg_.offset]);
      const { rows: [{ n }] } = await db.query(`select count(*)::int as n from notification where channel = 'in_app' and read_at is null`);
      return { ...pg_.result(rows.map(toNotification)), unreadCount: n };
    });
  });

  v1.post('/notifications/:id/read', {
    ...pre,
    schema: { tags, summary: 'Mark one notification read', params: idParams, response: { 200: json(notificationSchema), ...common } },
  }, async (req) => {
    const { id } = req.params as { id: string };
    return run(req, async (db) => {
      const { rowCount } = await db.query(`update notification set read_at = coalesce(read_at, now()) where id = $1 and channel = 'in_app'`, [id]);
      if (!rowCount) throw notFound('Notification');
      const { rows } = await db.query(`${SELECT} where n.id = $1`, [id]);
      return toNotification(rows[0]);
    });
  });

  v1.post('/notifications/read-all', {
    ...pre,
    schema: { tags, summary: 'Mark all your notifications read', response: { 200: json(readAllResponseSchema), ...common } },
  }, async (req) => run(req, async (db) => {
    const { rowCount } = await db.query(`update notification set read_at = now() where channel = 'in_app' and read_at is null`);
    return { updated: rowCount ?? 0, unreadCount: 0 as const };
  }));

  v1.get('/followers/:recordType/:recordId', {
    ...pre,
    schema: { tags, summary: 'Your follow level on a record', params: followParams, response: { 200: json(followStatusSchema), ...common } },
  }, async (req) => {
    const { recordType, recordId } = req.params as { recordType: string; recordId: string };
    return run(req, async (db) => {
      const rec = await recordBusiness(db, recordType, recordId);
      const { rows } = await db.query(
        `select level, automatic from record_follower where record_type = $1 and record_id = $2 and user_id = $3 and archived_at is null`,
        [recordType, recordId, req.userId]);
      if (rows[0]) return { recordType, recordId, level: rows[0].level, automatic: rows[0].automatic } as FollowStatus;
      const { rows: [{ owner }] } = await db.query(`select private.is_account_owner($1) as owner`, [rec.account_id]);
      return { recordType, recordId, level: owner ? 'all' : 'none', automatic: owner } as FollowStatus;
    });
  });

  v1.put('/followers/:recordType/:recordId', {
    ...pre,
    schema: {
      tags, summary: 'Follow a record (all entries, outside parties only, or none)',
      params: followParams, body: json(setFollowRequestSchema), response: { 200: json(followStatusSchema), ...common },
    },
  }, async (req) => {
    const { recordType, recordId } = req.params as { recordType: string; recordId: string };
    const body = parse(setFollowRequestSchema, req.body);
    return run(req, async (db) => {
      const rec = await recordBusiness(db, recordType, recordId);
      if (!rec.business_id) {
        // The General space: only the owner (and a General task's assignee) can follow there.
        const { rows: [{ ok }] } = await db.query(`select private.is_account_owner($1) or exists
          (select 1 from task where id = $2 and assignee_user_id = $3) as ok`, [rec.account_id, recordId, req.userId]);
        if (!ok) throw new HttpError(403, 'FORBIDDEN', 'You cannot follow this record.');
      }
      await db.query(
        `insert into record_follower (business_id, record_type, record_id, user_id, level, automatic, created_by, updated_by)
         values ($1, $2, $3, $4, $5, false, $4, $4)
         on conflict (record_type, record_id, user_id)
         do update set level = excluded.level, automatic = false, archived_at = null, updated_by = excluded.updated_by`,
        [rec.business_id, recordType, recordId, req.userId, body.level]);
      return { recordType, recordId, level: body.level, automatic: false } as FollowStatus;
    });
  });
}
