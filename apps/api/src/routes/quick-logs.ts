// Quick log (PRD principle 9; API_Documentation.md §6 "Quick log"; Database_Design.md `note`,
// "Quick log"). Agreed on Day 14:
//   * a quick log is a `note` row with is_quick_log; writing one needs notes.create in a business
//     with Notes switched on, or is the owner's in the General space (`businessId = general`);
//   * its amount is shown with money visibility, or to its author (note_v hides it otherwise);
//   * photos are files with recordType "quick_log" (business quick logs only);
//   * its author, or anyone with notes.edit (General: the owner), may change, archive or convert it
//     until it is converted; afterwards it is read-only;
//   * converting creates the task, money entry or escalation with that record's own create rules,
//     moves the files to it and links the two, all in one step. A General quick log picks a business
//     for a money entry or escalation.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  GENERAL,
  convertQuickLogRequestSchema,
  convertQuickLogResponseSchema,
  createQuickLogRequestSchema,
  listOf,
  quickLogListQuerySchema,
  quickLogSchema,
  updateQuickLogRequestSchema,
  type QuickLog,
  type QuickLogTarget,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { UUID, checkAccess, common, conflict, iso, json, page, requireModule, updateVersioned, type Db } from './common.ts';
import { raiseEscalationIn } from './escalations.ts';
import { createMoneyEntryIn } from './money.ts';
import { createTaskIn } from './tasks.ts';
import { createUnitIn } from './units.ts';

// Read through note_v, which leaves the amount out for people who may not see it.
const QUICK_LOG_SELECT = `
  select n.id, n.business_id, n.body, n.amount, n.currency, n.contact_id, c.name as contact_name,
         n.author_id, p.full_name as author_name, n.converted_record_type, n.converted_record_id,
         case when n.converted_record_id is null then null
              when n.business_id is not null then n.business_id
              else coalesce((select t.business_id from task t where t.id = n.converted_record_id),
                            (select m.business_id from money_entry m where m.id = n.converted_record_id),
                            (select e.business_id from escalation e where e.id = n.converted_record_id),
                            (select u.business_id from unit u where u.id = n.converted_record_id)) end as converted_business_id,
         (select count(*)::int from document d
           where d.record_type = 'quick_log' and d.record_id = n.id and d.archived_at is null) as file_count,
         (n.business_id is null or n.author_id = private.current_user_id()
           or private.can(n.business_id, 'notes', 'edit')) as can_change,
         n.created_at, n.updated_at, n.version, n.archived_at
  from note_v n
  left join contact c on c.id = n.contact_id
  left join profile p on p.id = n.author_id`;

const toQuickLog = (r: any): QuickLog => ({
  id: r.id,
  businessId: r.business_id,
  text: r.body ?? '',
  amount: r.amount == null ? null : { amount: r.amount, currency: r.currency ?? 'ETB' },
  contact: r.contact_id ? { id: r.contact_id, name: r.contact_name } : null,
  author: r.author_id ? { id: r.author_id, name: r.author_name } : null,
  fileCount: r.file_count,
  convertedTo: r.converted_record_id
    ? { recordType: r.converted_record_type, recordId: r.converted_record_id, businessId: r.converted_business_id }
    : null,
  // A converted quick log is read-only.
  canChange: r.can_change && !r.converted_record_id && !r.archived_at,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

/** One business, or the owner's General space. */
type Space = { businessId: string | null; accountId: string };

async function openSpace(db: Db, param: string, userId: string): Promise<Space> {
  if (param === GENERAL) {
    const { rows } = await db.query(
      `select id from account where owner_user_id = $1 and archived_at is null order by created_at limit 1`, [userId]);
    // Only the owner has a General space; to anyone else it does not exist.
    if (!rows[0]) throw notFound('Business');
    return { businessId: null, accountId: rows[0].id };
  }
  await checkAccess(db, param, 'member');
  const { rows } = await db.query(`select account_id from business where id = $1`, [param]);
  return { businessId: param, accountId: rows[0].account_id };
}

async function loadQuickLog(db: Db, space: Space, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(
    `${QUICK_LOG_SELECT} where n.is_quick_log and n.account_id = $1 and n.business_id is not distinct from $2::uuid and n.id = $3`,
    [space.accountId, space.businessId, id]);
  return rows[0] ? toQuickLog(rows[0]) : null;
}

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });
const businessRule = (rule: string, message: string) => new HttpError(422, 'BUSINESS_RULE', message, { rule });

/** A business quick log may name a contact of the business or of General; a General one, a General contact. */
async function checkContact(db: Db, space: Space, contactId: string) {
  const { rowCount } = await db.query(
    `select 1 from contact where id = $1 and account_id = $2 and archived_at is null
       and (business_id is null or business_id = $3::uuid)`,
    [contactId, space.accountId, space.businessId]);
  if (!rowCount) throw fieldError('contactId', 'Contact not found');
}

/** The author, or notes.edit (General: the owner, already checked by openSpace); 403 otherwise. */
function checkChange(log: QuickLog | null, what: string): asserts log is QuickLog {
  if (!log || log.archivedAt) throw notFound('Quick log');
  if (log.convertedTo) throw businessRule('quick_log_converted', 'This quick log was already turned into a record.');
  if (!log.canChange) throw forbidden(`Only its author, or someone who may edit notes, can ${what} this quick log.`);
}

export function quickLogRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Quick log'];
  const spaceParam = { type: 'string', description: 'A business id, or `general` for the owner\'s General space' };
  const params = { type: 'object', properties: { businessId: spaceParam } };
  const logParams = { type: 'object', properties: { businessId: spaceParam, quickLogId: { type: 'string', format: 'uuid' } } };
  const rule422 = {
    422: errorReply('Not allowed now (BUSINESS_RULE: quick_log_converted, or module_off when the module is switched off)'),
  };

  v1.get('/quick-logs', {
    ...pre,
    schema: {
      tags, summary: 'Quick logs you can see, newest first',
      description: '`unconverted=true` lists only those still waiting to be turned into a record. `businessId` (or `general`) narrows to one space.',
      querystring: json(quickLogListQuerySchema, 'input'), response: { 200: json(listOf(quickLogSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(quickLogListQuerySchema, req.query);
    const pg_ = page(q);
    const space = q.businessId ?? null;
    return run(req, async (db) => {
      // Row-level security leaves only the quick logs this person may see.
      const { rows } = await db.query(
        `${QUICK_LOG_SELECT}
         where n.is_quick_log and n.archived_at is null
           and (not $1 or n.converted_record_id is null)
           and ($2::text is null or ($2 = 'general' and n.business_id is null) or n.business_id::text = $2)
         order by n.created_at desc, n.id desc
         limit $3 offset $4`,
        [q.unconverted ?? false, space, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toQuickLog));
    });
  });

  v1.post('/businesses/:businessId/quick-logs', {
    ...pre,
    schema: {
      tags, summary: 'Write a quick log',
      description: 'Needs notes.create (General: the owner). Only `text` is required. Photos are attached afterwards ' +
        'with the upload flow, `recordType: "quick_log"` (business quick logs only).',
      params, body: json(createQuickLogRequestSchema),
      response: { 200: json(quickLogSchema), 201: json(quickLogSchema), ...common, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createQuickLogRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      if (body.id) {
        const existing = await loadQuickLog(db, space, body.id);
        if (existing) return { status: 200, log: existing };
      }
      if (space.businessId) {
        const { rows } = await db.query(`select private.can($1, 'notes', 'create') as ok`, [space.businessId]);
        if (!rows[0].ok) throw forbidden('Your role cannot write quick logs in this business.');
        await requireModule(db, space.businessId, 'notes');
      }
      if (body.contactId) await checkContact(db, space, body.contactId);
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into note (id, account_id, business_id, body, is_quick_log, amount, currency, contact_id, author_id,
                           created_by, updated_by)
         values ($1, $2, $3, $4, true, $5, $6, $7, $8, $8, $8)`,
        [id, space.accountId, space.businessId, body.text, body.amount ?? null,
         body.amount ? (body.currency ?? 'ETB') : null, body.contactId ?? null, me]);
      // No amount in the summary: activity can reach people without money visibility.
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'quick_log', recordId: id, actorId: me,
        action: 'created', summary: body.text.slice(0, 120),
      });
      return { status: 201, log: (await loadQuickLog(db, space, id))! };
    });
    return reply.code(result.status).send(result.log);
  });

  v1.get('/businesses/:businessId/quick-logs/:quickLogId', {
    ...pre,
    schema: { tags, summary: 'One quick log', params: logParams, response: { 200: json(quickLogSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, quickLogId } = req.params as { businessId: string; quickLogId: string };
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const log = await loadQuickLog(db, space, quickLogId);
      if (!log) throw notFound('Quick log');
      return log;
    });
  });

  v1.patch('/businesses/:businessId/quick-logs/:quickLogId', {
    ...pre,
    schema: {
      tags, summary: 'Change or archive a quick log (its author or notes.edit) until it is converted',
      description: '`archived: true` archives it. Changing the amount needs money visibility unless it is yours.',
      params: logParams, body: json(updateQuickLogRequestSchema),
      response: { 200: json(quickLogSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateQuickLogRequestSchema, req.body);
    const { businessId, quickLogId } = req.params as { businessId: string; quickLogId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await loadQuickLog(db, space, quickLogId);
      checkChange(current, 'change');
      const sets: Record<string, unknown> = {};
      if (body.text !== undefined) sets.body = body.text;
      if (body.contactId !== undefined) {
        if (body.contactId) await checkContact(db, space, body.contactId);
        sets.contact_id = body.contactId;
      }
      if (body.amount !== undefined || body.currency !== undefined) {
        if (space.businessId && current.author?.id !== me) {
          const { rows } = await db.query(`select private.can_see_money($1) as ok`, [space.businessId]);
          if (!rows[0].ok) throw forbidden('You cannot see money in this business, so you cannot change the amount.');
        }
        const amount = body.amount !== undefined ? body.amount : current.amount?.amount ?? null;
        sets.amount = amount;
        sets.currency = amount ? (body.currency ?? current.amount?.currency ?? 'ETB') : null;
      }
      if (body.archived) sets.archived_at = new Date();
      if (Object.keys(sets).length === 0) return current;
      const log = await updateVersioned(db, {
        table: 'note', where: { id: quickLogId }, version: body.version, userId: me, what: 'Quick log', sets,
        load: () => loadQuickLog(db, space, quickLogId),
      });
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'quick_log', recordId: quickLogId, actorId: me,
        action: body.archived ? 'archived' : 'edited',
      });
      return log;
    });
  });

  v1.post('/businesses/:businessId/quick-logs/:quickLogId/convert', {
    ...pre,
    schema: {
      tags, summary: 'Turn a quick log into a task, money entry, escalation or unit',
      description: '`data` is the body the record\'s own create endpoint takes, with that endpoint\'s rights and checks ' +
        '(a money entry may answer 409 DUPLICATE_SUSPECTED; resend with `data.confirmDuplicate`). A General quick log ' +
        'needs `businessId` for a money entry, escalation or unit. Its files move to the new record and the two are linked. ' +
        'Sending the same `data.id` again returns the earlier result.',
      params: logParams, body: json(convertQuickLogRequestSchema),
      response: {
        200: json(convertQuickLogResponseSchema), 201: json(convertQuickLogResponseSchema), ...common,
        409: errorReply('DUPLICATE_SUSPECTED from the money entry check'), ...rule422,
      },
    },
  }, async (req, reply) => {
    const body = parse(convertQuickLogRequestSchema, req.body);
    const { businessId, quickLogId } = req.params as { businessId: string; quickLogId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await loadQuickLog(db, space, quickLogId);
      // A repeat of a convert that already went through (e.g. the answer was lost).
      if (current?.convertedTo && body.data.id && current.convertedTo.recordId === body.data.id) {
        return {
          status: 200,
          response: {
            quickLog: current, movedFiles: 0,
            record: { recordType: current.convertedTo.recordType as QuickLogTarget, recordId: current.convertedTo.recordId,
                      businessId: current.convertedTo.businessId },
          },
        };
      }
      checkChange(current, 'convert');

      // Where the new record goes: the quick log's business; a General one may pick a business.
      let target: string | null = space.businessId;
      if (space.businessId) {
        if (body.businessId && body.businessId !== space.businessId) {
          throw fieldError('businessId', 'A business quick log stays in its business');
        }
      } else if (body.businessId) {
        target = body.businessId;
      } else if (body.recordType !== 'task') {
        throw fieldError('businessId', 'Pick the business for this record');
      }

      const recordId = body.data.id ?? uuidv7();
      let recordBusinessId: string | null;
      if (body.recordType === 'task') {
        const { task } = await createTaskIn(db, target ?? GENERAL, { ...body.data, id: recordId }, me);
        recordBusinessId = task.businessId;
      } else if (body.recordType === 'money_entry') {
        const { entry } = await createMoneyEntryIn(db, target!, { ...body.data, id: recordId }, me);
        recordBusinessId = entry.businessId;
      } else if (body.recordType === 'escalation') {
        const { escalation } = await raiseEscalationIn(db, target!, { ...body.data, id: recordId }, me);
        recordBusinessId = escalation.businessId;
      } else {
        const { unit } = await createUnitIn(db, target!, { ...body.data, id: recordId }, me);
        recordBusinessId = unit.businessId;
      }

      const { rowCount } = await db.query(
        `update note set converted_record_type = $2, converted_record_id = $3, updated_by = $4
         where id = $1 and is_quick_log and converted_record_id is null`,
        [quickLogId, body.recordType, recordId, me]);
      if (!rowCount) throw businessRule('quick_log_converted', 'This quick log was already turned into a record.');
      const { rows: [moved] } = await db.query(`select private.move_quick_log_files($1) as n`, [quickLogId]);
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'quick_log', recordId: quickLogId, actorId: me,
        action: 'converted', summary: body.recordType,
      });
      return {
        status: 201,
        response: {
          quickLog: (await loadQuickLog(db, space, quickLogId))!,
          record: { recordType: body.recordType, recordId, businessId: recordBusinessId },
          movedFiles: moved.n as number,
        },
      };
    });
    return reply.code(result.status).send(result.response);
  });
}
