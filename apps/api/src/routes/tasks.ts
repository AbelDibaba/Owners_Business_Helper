// Tasks (API_Documentation.md §6 "Tasks", §13 role scope; Database_Design.md `task`; PRD TSK-1).
// `businessId` may be `general`: the owner's own tasks, not tied to a business (owner only, plus
// each task's assignee). Which tasks a user sees and may edit follows their role's scope; the
// database enforces it too (migration 20261217000000). The assignee always sees their task and
// may change its status; changing anything else needs tasks.edit within the role's scope.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  GENERAL,
  completeTaskRequestSchema,
  createTaskRequestSchema,
  listOf,
  taskListQuerySchema,
  taskSchema,
  updateTaskRequestSchema,
  type CreateTaskRequest,
  type Task,
  type TaskStatus,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { followAuto, notify, recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { UUID, checkAccess, common, conflict, iso, json, page, pick, requireModule, updateVersioned, type Db } from './common.ts';

/** Today's date in Ethiopia: due dates and "overdue" follow the business's local day. */
const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;
const UNFINISHED = `('open', 'in_progress')`;

const TASK_SELECT = `
  select t.id, t.business_id, t.title, t.description, t.assignee_user_id, ap.full_name as assignee_name,
         t.due_date::text as due_date, coalesce(t.priority, 'normal') as priority, t.status,
         coalesce(t.due_date < ${TODAY} and t.status in ${UNFINISHED}, false) as overdue,
         t.source_escalation_id, e.code as source_escalation_code, t.completed_at,
         t.created_by, cp.full_name as created_by_name, t.created_at, t.updated_at, t.version, t.archived_at
  from task t
  left join profile ap on ap.id = t.assignee_user_id
  left join profile cp on cp.id = t.created_by
  left join escalation e on e.id = t.source_escalation_id`;

const toTask = (r: any): Task => ({
  id: r.id,
  businessId: r.business_id,
  title: r.title,
  description: r.description,
  assignee: r.assignee_user_id ? { id: r.assignee_user_id, name: r.assignee_name } : null,
  dueDate: r.due_date,
  priority: r.priority,
  status: r.status,
  overdue: r.overdue,
  sourceEscalation: r.source_escalation_id ? { id: r.source_escalation_id, code: r.source_escalation_code } : null,
  completedAt: iso(r.completed_at),
  createdBy: r.created_by ? { id: r.created_by, name: r.created_by_name } : null,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

/** Where the tasks live: one business, or the General space (business_id null). */
type Space = { businessId: string | null; isOwner: boolean; ownAccountId: string | null };

async function openSpace(db: Db, param: string, userId: string): Promise<Space> {
  if (param === GENERAL) {
    const { rows } = await db.query(
      `select id from account where owner_user_id = $1 and archived_at is null order by created_at limit 1`, [userId]);
    return { businessId: null, isOwner: !!rows[0], ownAccountId: rows[0]?.id ?? null };
  }
  await checkAccess(db, param, 'member');
  const { rows } = await db.query(`select private.is_business_owner($1) as owner`, [param]);
  return { businessId: param, isOwner: rows[0].owner, ownAccountId: null };
}

async function loadTask(db: Db, space: Space, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${TASK_SELECT} where t.id = $1 and t.business_id is not distinct from $2::uuid`,
    [id, space.businessId]);
  return rows[0] ? toTask(rows[0]) : null;
}

/**
 * Whether a person may be given a task: an active member of the business (or its owner); for
 * General, anyone active in the owner's account or the owner himself. Also used by escalation decisions.
 */
export async function isAssignable(db: Db, userId: string, where: { businessId: string } | { accountId: string }) {
  const { rowCount } = 'businessId' in where
    ? await db.query(
      `select 1 from membership m where m.user_id = $1 and m.business_id = $2 and m.contact_id is null
         and m.archived_at is null and m.status = 'active'
       union all
       select 1 from business b join account a on a.id = b.account_id where b.id = $2 and a.owner_user_id = $1`,
      [userId, where.businessId])
    : await db.query(
      `select 1 from membership m join business b on b.id = m.business_id
       where m.user_id = $1 and b.account_id = $2 and m.contact_id is null and m.archived_at is null and m.status = 'active'
       union all
       select 1 from account a where a.id = $2 and a.owner_user_id = $1`,
      [userId, where.accountId]);
  return !!rowCount;
}

const businessRule = (rule: string, message: string) => new HttpError(422, 'BUSINESS_RULE', message, { rule });
const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });
const STATUS_ACTION: Record<TaskStatus, string> = { open: 'reopened', in_progress: 'started', done: 'completed', cancelled: 'cancelled' };

async function checkAssignee(db: Db, space: Space, accountId: string, userId: string, path: string) {
  const ok = await isAssignable(db, userId, space.businessId ? { businessId: space.businessId } : { accountId });
  if (!ok) throw fieldError(path, space.businessId ? 'The assignee is not a member of this business' : 'The assignee is not in your businesses');
}

/**
 * Creates a task in a business or the General space (tasks.create; General: the owner). A repeated
 * `id` returns the task already saved (status 200). Also used to convert a quick log (Day 14).
 */
export async function createTaskIn(db: Db, spaceParam: string, body: CreateTaskRequest, me: string) {
  const space = await openSpace(db, spaceParam, me);
  if (body.id) {
    const existing = await loadTask(db, space, body.id);
    if (existing) return { status: 200, task: existing };
  }
  if (space.businessId) {
    const { rows } = await db.query(`select private.can($1, 'tasks', 'create') as ok`, [space.businessId]);
    if (!rows[0].ok) throw forbidden('Your role cannot create tasks in this business.');
    await requireModule(db, space.businessId, 'tasks');
  } else if (!space.isOwner) {
    throw forbidden('Only the owner has a General space.');
  }
  const accountId = space.businessId
    ? (await db.query(`select account_id from business where id = $1`, [space.businessId])).rows[0].account_id as string
    : space.ownAccountId!;
  if (body.assigneeUserId) await checkAssignee(db, space, accountId, body.assigneeUserId, 'assigneeUserId');
  const id = body.id ?? uuidv7();
  await db.query(
    `insert into task (id, account_id, business_id, title, description, assignee_user_id, due_date, priority, status,
                       created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9, $9)`,
    [id, accountId, space.businessId, body.title, body.description ?? null, body.assigneeUserId ?? null,
     body.dueDate ?? null, body.priority ?? 'normal', me]);
  const task = (await loadTask(db, space, id))!;
  const activityId = await recordActivity(db, {
    businessId: space.businessId, accountId, recordType: 'task', recordId: id, actorId: me, action: 'created', summary: task.title,
  });
  await followAuto(db, { businessId: space.businessId, recordType: 'task', recordId: task.id, userId: task.assignee?.id });
  await notify(db, { userId: task.assignee?.id, actorId: me, businessId: space.businessId, activityId, title: `New task: ${task.title}` });
  return { status: 201, task };
}

export function taskRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Tasks'];
  // businessId is a UUID or the word "general".
  const spaceParam = { type: 'string', description: 'A business id, or `general` for the owner\'s General space' };
  const params = { type: 'object', properties: { businessId: spaceParam } };
  const taskParams = { type: 'object', properties: { businessId: spaceParam, taskId: { type: 'string', format: 'uuid' } } };
  const rule422 = { 422: errorReply('Not allowed now (BUSINESS_RULE: task_not_open, or module_off when Tasks is switched off)') };

  /** The raw row for permission checks; 404 when missing, archived or not visible. */
  async function loadForChange(db: Db, space: Space, taskId: string) {
    if (!UUID.test(taskId)) throw notFound('Task');
    const { rows } = await db.query(
      `select account_id, created_by, assignee_user_id, status, archived_at from task
       where id = $1 and business_id is not distinct from $2::uuid`, [taskId, space.businessId]);
    if (!rows[0] || rows[0].archived_at) throw notFound('Task');
    return rows[0] as { account_id: string; created_by: string | null; assignee_user_id: string | null; status: TaskStatus };
  }

  /** tasks.edit within the role's scope (the owner always); with `allTasks`, only a scope covering every task. */
  async function isEditor(db: Db, space: Space, row: { account_id: string; created_by: string | null; assignee_user_id: string | null },
    allTasks = false) {
    if (!space.businessId) return row.account_id === space.ownAccountId;
    if (space.isOwner) return true;
    const { rows } = await db.query(`select private.can_scoped($1, 'tasks', 'edit', $2, $3) as ok`,
      [space.businessId, allTasks ? null : row.created_by, allTasks ? null : row.assignee_user_id]);
    return rows[0].ok as boolean;
  }


  v1.get('/businesses/:businessId/tasks', {
    ...pre,
    schema: {
      tags, summary: 'Tasks of a business or of General (overdue first, then due date, priority, newest)',
      description: 'Shows only the tasks your role\'s scope covers, plus tasks assigned to you. `due` filters unfinished tasks by the Addis Ababa date.',
      params, querystring: json(taskListQuerySchema, 'input'), response: { 200: json(listOf(taskSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(taskListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const assignee = q.assignee === 'me' ? req.userId! : (q.assignee ?? null);
      const { rows } = await db.query(
        `${TASK_SELECT}
         where t.business_id is not distinct from $1::uuid and t.archived_at is null
           and ($2::uuid is null or t.assignee_user_id = $2)
           and ($3::text[] is null or t.status = any($3))
           and ($4::text is null or (t.status in ${UNFINISHED} and case $4
                 when 'today' then t.due_date = ${TODAY}
                 when 'overdue' then t.due_date < ${TODAY}
                 else t.due_date between ${TODAY} and ${TODAY} + 6 end))
         order by coalesce(t.due_date < ${TODAY} and t.status in ${UNFINISHED}, false) desc, t.due_date nulls last,
                  case t.priority when 'urgent' then 0 when 'high' then 1 else 2 end, t.created_at desc, t.id desc
         limit $5 offset $6`,
        [space.businessId, assignee, q.status ?? null, q.due ?? null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toTask));
    });
  });

  v1.post('/businesses/:businessId/tasks', {
    ...pre,
    schema: {
      tags, summary: 'Create a task',
      description: 'Needs tasks.create (General: the owner only). The assignee must be a member; they are notified (stored now, shown in Week 5).',
      params, body: json(createTaskRequestSchema),
      response: { 200: json(taskSchema), 201: json(taskSchema), ...common, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createTaskRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, (db) => createTaskIn(db, businessId, body, me));
    return reply.code(result.status).send(result.task);
  });

  v1.get('/businesses/:businessId/tasks/:taskId', {
    ...pre,
    schema: { tags, summary: 'One task', params: taskParams, response: { 200: json(taskSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, taskId } = req.params as { businessId: string; taskId: string };
    return run(req, async (db) => {
      const task = await loadTask(db, await openSpace(db, businessId, req.userId!), taskId);
      if (!task) throw notFound('Task');
      return task;
    });
  });

  v1.patch('/businesses/:businessId/tasks/:taskId', {
    ...pre,
    schema: {
      tags, summary: 'Edit a task, or change its status',
      description: 'The assignee may change only `status`; other fields need tasks.edit within the role\'s scope. ' +
        'Setting `done` records completedAt; any other status clears it. A new assignee is notified.',
      params: taskParams, body: json(updateTaskRequestSchema),
      response: { 200: json(taskSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateTaskRequestSchema, req.body);
    const { businessId, taskId } = req.params as { businessId: string; taskId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const row = await loadForChange(db, space, taskId);
      if (!(await isEditor(db, space, row))) {
        if (row.assignee_user_id !== me) throw forbidden('You can change only tasks assigned to you.');
        const others = Object.keys(body).filter((k) => k !== 'version' && k !== 'status' && body[k as keyof typeof body] !== undefined);
        if (others.length) throw forbidden('As the assignee you can change only the status.');
      }
      if (space.businessId) await requireModule(db, space.businessId, 'tasks');
      const reassigned = body.assigneeUserId !== undefined && body.assigneeUserId !== row.assignee_user_id;
      if (reassigned && body.assigneeUserId) await checkAssignee(db, space, row.account_id, body.assigneeUserId, 'assigneeUserId');
      const sets = pick(body, {
        title: 'title', description: 'description', assigneeUserId: 'assignee_user_id', dueDate: 'due_date', priority: 'priority', status: 'status',
      });
      const statusChanged = body.status !== undefined && body.status !== row.status;
      if (statusChanged) sets.completed_at = body.status === 'done' ? new Date() : null;
      const task = await updateVersioned(db, {
        table: 'task', where: { id: taskId }, version: body.version, userId: me, what: 'Task', sets,
        load: () => loadTask(db, space, taskId),
      });
      const activityId = await recordActivity(db, {
        businessId: space.businessId, accountId: row.account_id, recordType: 'task', recordId: taskId, actorId: me,
        action: statusChanged ? STATUS_ACTION[body.status!] : 'edited',
      });
      if (reassigned) {
        await followAuto(db, { businessId: space.businessId, recordType: 'task', recordId: task.id, userId: task.assignee?.id });
        await notify(db, { userId: task.assignee?.id, actorId: me, businessId: space.businessId, activityId, title: `New task: ${task.title}` });
      }
      if (statusChanged && body.status === 'done') {
        await notify(db, { userId: row.created_by, actorId: me, businessId: space.businessId, activityId, title: `Task done: ${task.title}` });
      }
      return task;
    });
  });

  v1.post('/businesses/:businessId/tasks/:taskId/complete', {
    ...pre,
    schema: {
      tags, summary: 'Mark a task done (the assignee, or tasks.edit within scope)',
      description: 'The optional note goes into the activity feed. The person who created the task is notified.',
      params: taskParams, body: json(completeTaskRequestSchema),
      response: { 200: json(taskSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(completeTaskRequestSchema, req.body);
    const { businessId, taskId } = req.params as { businessId: string; taskId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const row = await loadForChange(db, space, taskId);
      if (row.assignee_user_id !== me && !(await isEditor(db, space, row))) throw forbidden('You can complete only tasks assigned to you.');
      if (row.status === 'done' || row.status === 'cancelled') throw businessRule('task_not_open', 'This task is already finished.');
      if (space.businessId) await requireModule(db, space.businessId, 'tasks');
      const task = await updateVersioned(db, {
        table: 'task', where: { id: taskId }, version: body.version, userId: me, what: 'Task',
        sets: { status: 'done', completed_at: new Date() }, load: () => loadTask(db, space, taskId),
      });
      const activityId = await recordActivity(db, {
        businessId: space.businessId, accountId: row.account_id, recordType: 'task', recordId: taskId, actorId: me,
        action: 'completed', summary: body.note ?? null,
      });
      await notify(db, {
        userId: row.created_by, actorId: me, businessId: space.businessId, activityId, title: `Task done: ${task.title}`, body: body.note ?? null,
      });
      return task;
    });
  });

  v1.delete('/businesses/:businessId/tasks/:taskId', {
    ...pre,
    schema: {
      tags, summary: 'Archive a task (the owner, its creator, or tasks.edit for all tasks)', params: taskParams,
      response: { 200: json(taskSchema), ...common },
    },
  }, async (req) => {
    const { businessId, taskId } = req.params as { businessId: string; taskId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const row = await loadForChange(db, space, taskId);
      if (row.created_by !== me && !(await isEditor(db, space, row, true))) throw forbidden('Only the owner or the person who created it can archive it.');
      const res = await db.query(`update task set archived_at = now(), updated_by = $2 where id = $1`, [taskId, me]);
      if (!res.rowCount) throw forbidden('Only the owner or the person who created it can archive it.');
      await recordActivity(db, {
        businessId: space.businessId, accountId: row.account_id, recordType: 'task', recordId: taskId, actorId: me, action: 'archived',
      });
      return (await loadTask(db, space, taskId))!;
    });
  });
}
