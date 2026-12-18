// Escalations, decisions and the activity feed (API_Documentation.md §6 "Escalations",
// "Escalation decision", §10 activity; PRD ESC-1, ESC-2, ACT-1). Queries run as the signed-in
// user; amounts are read through escalation_v, which hides them without money visibility (USR-2).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  GENERAL,
  activityListQuerySchema,
  activitySchema,
  createEscalationRequestSchema,
  decisionRequestSchema,
  decisionResponseSchema,
  escalationListQuerySchema,
  escalationSchema,
  listOf,
  updateEscalationRequestSchema,
  type Activity,
  type CreateEscalationRequest,
  type CreatedTask,
  type Escalation,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { notify, recordActivity } from '../activity.ts';
import { isAssignable } from './tasks.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import {
  UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, page, pick, requireModule, updateVersioned,
  ymd, type Db,
} from './common.ts';

const ESCALATION_SELECT = `
  select e.id, e.business_id, e.code, e.type, e.title, e.description, e.amount, e.currency, e.priority, e.status,
         e.raised_by, rp.full_name as raised_by_name, e.decided_by, dp.full_name as decided_by_name, e.decided_at,
         e.decision_note, e.created_at, e.version, e.archived_at
  from escalation_v e
  left join profile rp on rp.id = e.raised_by
  left join profile dp on dp.id = e.decided_by`;
const toEscalation = (r: any): Escalation => ({
  id: r.id,
  businessId: r.business_id,
  code: r.code,
  type: r.type === 'custom' ? null : r.type,
  title: r.title,
  description: r.description,
  amount: r.amount == null ? null : { amount: r.amount, currency: r.currency ?? 'ETB' },
  priority: r.priority ?? 'normal',
  status: r.status,
  raisedBy: r.raised_by ? { id: r.raised_by, name: r.raised_by_name } : null,
  decidedBy: r.decided_by ? { id: r.decided_by, name: r.decided_by_name } : null,
  decidedAt: iso(r.decided_at),
  decisionNote: r.decision_note,
  createdAt: iso(r.created_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

async function loadEscalation(db: Db, businessId: string, id: string) {
  const { rows } = await db.query(`${ESCALATION_SELECT} where e.id = $1 and e.business_id = $2`, [id, businessId]);
  return rows[0] ? toEscalation(rows[0]) : null;
}

async function can(db: Db, businessId: string, action: string): Promise<boolean> {
  const { rows } = await db.query(`select private.can($1, 'escalations', $2) as ok`, [businessId, action]);
  return rows[0].ok;
}

const businessRule = (rule: string, message: string) => new HttpError(422, 'BUSINESS_RULE', message, { rule });
const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });
const label = (e: { code: string | null; title: string }) => (e.code ? `${e.code}: ${e.title}` : e.title);

/**
 * Raises an escalation (escalations.create) with a readable code; the owner is notified. A repeated
 * `id` returns the saved escalation (status 200). Also used to convert a quick log (Day 14).
 */
export async function raiseEscalationIn(db: Db, businessId: string, body: CreateEscalationRequest, me: string) {
  await checkAccess(db, businessId, 'member');
  if (body.id) {
    const existing = await loadEscalation(db, businessId, body.id);
    if (existing) return { status: 200, escalation: existing };
  }
  if (!(await can(db, businessId, 'create'))) throw forbidden('Your role cannot raise escalations in this business.');
  await requireModule(db, businessId, 'escalations');
  const id = body.id ?? uuidv7();
  await db.query(
    `insert into escalation (id, business_id, code, type, title, description, amount, currency, priority, status,
                             raised_by, created_by, updated_by)
     values ($1, $2, private.next_code($2, 'ES'), $3, $4, $5, $6, $7, $8, 'open', $9, $9, $9)`,
    [id, businessId, body.type, body.title, body.description ?? null, body.amount ?? null,
     body.amount ? (body.currency ?? 'ETB') : null, body.priority ?? 'normal', me]);
  const escalation = (await loadEscalation(db, businessId, id))!;
  const activityId = await recordActivity(db, {
    businessId, recordType: 'escalation', recordId: id, actorId: me, action: 'raised', summary: escalation.title,
  });
  const owner = await db.query(
    `select a.owner_user_id from business b join account a on a.id = b.account_id where b.id = $1`, [businessId]);
  await notify(db, {
    userId: owner.rows[0]?.owner_user_id, actorId: me, businessId, activityId,
    title: `New escalation ${label(escalation)}`, body: escalation.priority === 'urgent' ? 'Urgent' : null,
  });
  return { status: 201, escalation };
}

export function escalationRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Escalations'];
  const escParams = childParams('escalationId');
  const rule422 = { 422: errorReply('Not allowed now (BUSINESS_RULE: escalation_not_open, or module_off when the module is switched off)') };

  v1.get('/businesses/:businessId/escalations', {
    ...pre,
    schema: {
      tags, summary: 'Escalations of a business (urgent first, then newest)', params: businessParams,
      querystring: json(escalationListQuerySchema), response: { 200: json(listOf(escalationSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(escalationListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${ESCALATION_SELECT}
         where e.business_id = $1 and e.archived_at is null
           and ($2::text is null or e.status = $2) and ($3::text is null or e.type = $3)
           and ($4::text is null or coalesce(e.priority, 'normal') = $4)
           and (not $5 or e.raised_by = private.current_user_id())
         order by case e.priority when 'urgent' then 0 when 'high' then 1 else 2 end, e.created_at desc, e.id desc
         limit $6 offset $7`,
        [businessId, q.status ?? null, q.type ?? null, q.priority ?? null, q.raisedBy === 'me', pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toEscalation));
    });
  });

  v1.post('/businesses/:businessId/escalations', {
    ...pre,
    schema: {
      tags, summary: 'Raise an escalation',
      description: 'Needs escalations.create. Gets a readable code (ES-001, ...). The owner is notified (stored now, shown in Week 5).',
      params: businessParams, body: json(createEscalationRequestSchema),
      response: { 200: json(escalationSchema), 201: json(escalationSchema), ...common, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createEscalationRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, (db) => raiseEscalationIn(db, businessId, body, me));
    return reply.code(result.status).send(result.escalation);
  });

  v1.get('/businesses/:businessId/escalations/:escalationId', {
    ...pre,
    schema: { tags, summary: 'One escalation', params: escParams, response: { 200: json(escalationSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, escalationId } = req.params as { businessId: string; escalationId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const e = UUID.test(escalationId) ? await loadEscalation(db, businessId, escalationId) : null;
      if (!e) throw notFound('Escalation');
      return e;
    });
  });

  /** The raw row for permission checks (status and raiser, whatever the money visibility). */
  async function loadForChange(db: Db, businessId: string, escalationId: string) {
    if (!UUID.test(escalationId)) throw notFound('Escalation');
    const { rows } = await db.query(
      `select status, raised_by, archived_at from escalation where id = $1 and business_id = $2`, [escalationId, businessId]);
    if (!rows[0] || rows[0].archived_at) throw notFound('Escalation');
    return rows[0] as { status: string; raised_by: string | null };
  }

  v1.patch('/businesses/:businessId/escalations/:escalationId', {
    ...pre,
    schema: {
      tags, summary: 'Edit an open escalation (the raiser, or escalations.edit)', params: escParams,
      body: json(updateEscalationRequestSchema), response: { 200: json(escalationSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateEscalationRequestSchema, req.body);
    const { businessId, escalationId } = req.params as { businessId: string; escalationId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const row = await loadForChange(db, businessId, escalationId);
      if (row.raised_by !== req.userId && !(await can(db, businessId, 'edit'))) throw forbidden('Only the person who raised it can edit it.');
      if (row.status !== 'open') throw businessRule('escalation_not_open', 'This escalation was already decided.');
      await requireModule(db, businessId, 'escalations');
      const sets = pick(body, { type: 'type', title: 'title', description: 'description', amount: 'amount', currency: 'currency', priority: 'priority' });
      if (body.amount && !body.currency && sets.currency === undefined) sets.currency = 'ETB';
      if (body.amount === null) sets.currency = null;
      const updated = await updateVersioned(db, {
        table: 'escalation', where: { id: escalationId, business_id: businessId }, version: body.version,
        userId: req.userId!, what: 'Escalation', sets, load: () => loadEscalation(db, businessId, escalationId),
      });
      await recordActivity(db, { businessId, recordType: 'escalation', recordId: escalationId, actorId: req.userId!, action: 'edited' });
      return updated;
    });
  });

  v1.delete('/businesses/:businessId/escalations/:escalationId', {
    ...pre,
    schema: {
      tags, summary: 'Withdraw (archive) an escalation: the raiser while open, or the owner', params: escParams,
      response: { 200: json(escalationSchema), ...common, ...rule422 },
    },
  }, async (req) => {
    const { businessId, escalationId } = req.params as { businessId: string; escalationId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const row = await loadForChange(db, businessId, escalationId);
      const { rows } = await db.query(`select private.is_business_owner($1) as owner`, [businessId]);
      if (!rows[0].owner) {
        if (row.raised_by !== req.userId) throw forbidden('Only the person who raised it, or the owner, can withdraw it.');
        if (row.status !== 'open') throw businessRule('escalation_not_open', 'This escalation was already decided.');
      }
      await db.query(
        `update escalation set archived_at = now(), updated_by = $3 where id = $1 and business_id = $2`,
        [escalationId, businessId, req.userId]);
      await recordActivity(db, { businessId, recordType: 'escalation', recordId: escalationId, actorId: req.userId!, action: 'withdrawn' });
      return (await loadEscalation(db, businessId, escalationId))!;
    });
  });

  v1.post('/businesses/:businessId/escalations/:escalationId/decision', {
    ...pre,
    schema: {
      tags, summary: 'Approve, reject, comment or convert to a task',
      description:
        'approve, reject and convert_to_task need escalations.approve (the owner always has it) and an open escalation. ' +
        'comment is open to deciders and the raiser and does not change the status. createTask (optional, defaults to the ' +
        "escalation's title for convert_to_task) makes a task. The raiser is notified (stored now, shown in Week 5).",
      params: escParams, body: json(decisionRequestSchema),
      response: { 200: json(decisionResponseSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(decisionRequestSchema, req.body);
    const { businessId, escalationId } = req.params as { businessId: string; escalationId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const row = await loadForChange(db, businessId, escalationId);
      await requireModule(db, businessId, 'escalations');
      const decider = await can(db, businessId, 'approve');
      const current = (await loadEscalation(db, businessId, escalationId))!;

      if (body.decision === 'comment') {
        if (!decider && row.raised_by !== me) throw forbidden('Only the owner or the person who raised it can comment.');
        if (!body.note) throw fieldError('note', 'Write the comment');
        if (body.createTask) throw fieldError('createTask', 'A comment cannot create a task');
        const activityId = await recordActivity(db, {
          businessId, recordType: 'escalation', recordId: escalationId, actorId: me, action: 'commented', summary: body.note,
        });
        const owner = await db.query(
          `select a.owner_user_id from business b join account a on a.id = b.account_id where b.id = $1`, [businessId]);
        // A comment goes to the other side: the raiser, or the owner when the raiser comments.
        await notify(db, {
          userId: row.raised_by === me ? owner.rows[0]?.owner_user_id : row.raised_by, actorId: me, businessId, activityId,
          title: `Comment on ${label(current)}`, body: body.note,
        });
        return { escalation: current, task: null };
      }

      if (!decider) throw forbidden('Only the owner can decide escalations.');
      if (row.status !== 'open') throw businessRule('escalation_not_open', 'This escalation was already decided.');
      const status = { approve: 'approved', reject: 'rejected', convert_to_task: 'converted' }[body.decision];
      const escalation = await updateVersioned(db, {
        table: 'escalation', where: { id: escalationId, business_id: businessId }, version: body.version, userId: me,
        what: 'Escalation', sets: { status, decided_by: me, decided_at: new Date(), decision_note: body.note ?? null },
        load: () => loadEscalation(db, businessId, escalationId),
      });

      let task: CreatedTask | null = null;
      const taskInput = body.createTask ?? (body.decision === 'convert_to_task' ? { title: current.title } : undefined);
      if (taskInput) {
        await requireModule(db, businessId, 'tasks');
        if (taskInput.assigneeUserId && !(await isAssignable(db, taskInput.assigneeUserId, { businessId }))) {
          throw fieldError('createTask.assigneeUserId', 'The assignee is not a member of this business');
        }
        const taskId = uuidv7();
        await db.query(
          `insert into task (id, account_id, business_id, title, assignee_user_id, due_date, priority, status,
                             source_escalation_id, created_by, updated_by)
           select $1, b.account_id, b.id, $3, $4, $5, $6, 'open', $7, $8, $8 from business b where b.id = $2`,
          [taskId, businessId, taskInput.title, taskInput.assigneeUserId ?? null, taskInput.dueDate ?? null,
           taskInput.priority ?? current.priority, escalationId, me]);
        const t = await db.query(
          `select id, title, assignee_user_id, due_date::text as due_date, priority, status from task where id = $1`, [taskId]);
        const r = t.rows[0];
        task = { id: r.id, title: r.title, assigneeUserId: r.assignee_user_id, dueDate: ymd(r.due_date), priority: r.priority, status: r.status };
        await recordActivity(db, {
          businessId, recordType: 'task', recordId: taskId, actorId: me, action: 'created', summary: `From ${current.code ?? 'an escalation'}`,
        });
      }

      const activityId = await recordActivity(db, {
        businessId, recordType: 'escalation', recordId: escalationId, actorId: me, action: status, summary: body.note ?? null,
      });
      await notify(db, {
        userId: row.raised_by, actorId: me, businessId, activityId,
        title: `${label(current)} was ${status}`, body: body.note ?? null,
      });
      if (task) {
        await notify(db, {
          userId: task.assigneeUserId, actorId: me, businessId, activityId, title: `New task: ${task.title}`, body: null,
        });
      }
      return { escalation, task };
    });
  });

  // ---------------------------------------------------------------- activity feed

  v1.get('/businesses/:businessId/activity', {
    ...pre,
    schema: {
      tags: ['Activity'], summary: 'Activity feed of a business, or of General (newest first)',
      description: 'Task steps appear only for tasks you can see. Each item says where the news came from (`source`); `actorType=outside` keeps only outside parties\' entries.',
      params: { type: 'object', properties: { businessId: { type: 'string', description: 'A business id, or `general`' } } },
      querystring: json(activityListQuerySchema), response: { 200: json(listOf(activitySchema)), ...common },
    },
  }, async (req) => {
    const q = parse(activityListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    const general = businessId === GENERAL;
    return run(req, async (db) => {
      if (!general) await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `select a.id, a.record_type, a.record_id, a.action, a.summary, a.actor_user_id, p.full_name, a.created_at,
                a.source_type, a.source_contact_id, c.name as source_contact_name
         from activity a left join profile p on p.id = a.actor_user_id left join contact c on c.id = a.source_contact_id
         where a.business_id is not distinct from $1::uuid and ($2::text is null or a.record_type = $2) and ($3::uuid is null or a.record_id = $3)
           and ($4::timestamptz is null or a.created_at >= $4)
           and (not $7 or a.source_type in ('outside_by_phone', 'outside_direct'))
         order by a.created_at desc, a.id desc limit $5 offset $6`,
        [general ? null : businessId, q.recordType ?? null, q.recordId ?? null, q.from ?? null, pg_.limit + 1, pg_.offset,
         q.actorType === 'outside']);
      return pg_.result(rows.map((r): Activity => ({
        id: r.id, recordType: r.record_type, recordId: r.record_id, action: r.action, summary: r.summary,
        actor: r.actor_user_id ? { id: r.actor_user_id, name: r.full_name } : null,
        source: { type: r.source_type, contact: r.source_contact_id ? { id: r.source_contact_id, name: r.source_contact_name } : null },
        createdAt: iso(r.created_at)!,
      })));
    });
  });
}
