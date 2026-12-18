// Notes and decisions (PRD NOT-1; API_Documentation.md §6 "Notes", §13 notes paragraph;
// Database_Design.md `note`). Agreed on Day 15:
//   * a note is on a record (money entry, task, escalation, contact) or on the business itself, or
//     in the owner's General space (`businessId = general`);
//   * it follows its record: only people who can see the record see the note (the database rule
//     note_record_visible() does this);
//   * writing needs notes.create with Notes switched on; its author or notes.edit may change or
//     archive it (General: the owner);
//   * a decision says what was agreed (the body), with whom (contactId) and when (decidedOn);
//   * quick logs are notes too, but this list leaves them out.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  GENERAL,
  createNoteRequestSchema,
  listOf,
  noteListQuerySchema,
  noteSchema,
  updateNoteRequestSchema,
  type Note,
  type NoteRecordType,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { UUID, checkAccess, common, conflict, iso, json, page, pick, requireModule, updateVersioned, ymd, type Db } from './common.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;

const NOTE_SELECT = `
  select n.id, n.business_id, n.record_type, n.record_id, n.contact_id, c.name as contact_name, n.body,
         n.is_decision, n.decided_on, n.author_id, p.full_name as author_name,
         (n.business_id is null or n.author_id = private.current_user_id()
           or private.can(n.business_id, 'notes', 'edit')) as can_change,
         n.created_at, n.updated_at, n.version, n.archived_at
  from note n
  left join contact c on c.id = n.contact_id
  left join profile p on p.id = n.author_id`;

const toNote = (r: any): Note => ({
  id: r.id,
  businessId: r.business_id,
  recordType: r.record_type,
  recordId: r.record_id,
  contact: r.contact_id ? { id: r.contact_id, name: r.contact_name } : null,
  body: r.body ?? '',
  isDecision: r.is_decision,
  decidedOn: ymd(r.decided_on),
  author: r.author_id ? { id: r.author_id, name: r.author_name } : null,
  canChange: r.can_change && !r.archived_at,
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

const inSpace = `n.account_id = $1 and n.business_id is not distinct from $2::uuid and not n.is_quick_log`;

async function loadNote(db: Db, space: Space, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${NOTE_SELECT} where ${inSpace} and n.id = $3`, [space.accountId, space.businessId, id]);
  return rows[0] ? toNote(rows[0]) : null;
}

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

const RECORD_TABLE: Record<NoteRecordType, string> = {
  money_entry: 'money_entry', task: 'task', escalation: 'escalation', contact: 'contact',
  pipeline_record: 'pipeline_record', purchase_order: 'purchase_order', unit: 'unit',
};

/** The record must be in this space and visible to the user (its own rules decide); 404 otherwise. */
async function checkRecord(db: Db, space: Space, recordType: NoteRecordType, recordId: string) {
  const { rowCount } = await db.query(
    `select 1 from ${RECORD_TABLE[recordType]} where id = $1 and business_id is not distinct from $2::uuid and archived_at is null`,
    [recordId, space.businessId]);
  if (!rowCount) throw notFound('Record');
}

/** "With whom": a contact of this business or of General; for General, a General contact. */
async function checkContact(db: Db, space: Space, contactId: string) {
  const { rowCount } = await db.query(
    `select 1 from contact where id = $1 and account_id = $2 and archived_at is null
       and (business_id is null or business_id = $3::uuid)`,
    [contactId, space.accountId, space.businessId]);
  if (!rowCount) throw fieldError('contactId', 'Contact not found');
}

/** Activity goes on the record's feed (so it follows the record), or on the note itself. */
const activityTarget = (n: { id: string; recordType: string | null; recordId: string | null }) =>
  n.recordType && n.recordId ? { recordType: n.recordType, recordId: n.recordId } : { recordType: 'note', recordId: n.id };

export function noteRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Notes'];
  const spaceParam = { type: 'string', description: 'A business id, or `general` for the owner\'s General space' };
  const params = { type: 'object', properties: { businessId: spaceParam } };
  const noteParams = { type: 'object', properties: { businessId: spaceParam, noteId: { type: 'string', format: 'uuid' } } };
  const rule422 = { 422: errorReply('Not allowed now (BUSINESS_RULE: module_off when Notes is switched off)') };

  async function checkChange(db: Db, space: Space, noteId: string, what: string) {
    const current = await loadNote(db, space, noteId);
    if (!current || current.archivedAt) throw notFound('Note');
    if (!current.canChange) throw forbidden(`Only its author, or someone who may edit notes, can ${what} this note.`);
    if (space.businessId) await requireModule(db, space.businessId, 'notes');
    return current;
  }

  v1.get('/businesses/:businessId/notes', {
    ...pre,
    schema: {
      tags, summary: 'Notes and decisions of a business or of the General space',
      description: 'Only notes on records you can see. Filters `recordType` + `recordId`, `isDecision`, `contactId` ' +
        '(with whom, or written on that contact). Newest first (decisions by the day agreed). Quick logs are not listed.',
      params, querystring: json(noteListQuerySchema, 'input'), response: { 200: json(listOf(noteSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(noteListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      // Row-level security leaves only the notes on records this person may see.
      const { rows } = await db.query(
        `${NOTE_SELECT}
         where ${inSpace} and n.archived_at is null
           and ($3::text is null or n.record_type = $3) and ($4::uuid is null or n.record_id = $4)
           and ($5::boolean is null or n.is_decision = $5)
           and ($6::uuid is null or n.contact_id = $6 or (n.record_type = 'contact' and n.record_id = $6))
         order by coalesce(n.decided_on, (n.created_at at time zone 'Africa/Addis_Ababa')::date) desc, n.created_at desc, n.id desc
         limit $7 offset $8`,
        [space.accountId, space.businessId, q.recordType ?? null, q.recordId ?? null, q.isDecision ?? null,
         q.contactId ?? null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toNote));
    });
  });

  v1.post('/businesses/:businessId/notes', {
    ...pre,
    schema: {
      tags, summary: 'Write a note or record a decision',
      description: 'Needs notes.create (General: the owner) and a record you can see. A decision without `decidedOn` is dated today.',
      params, body: json(createNoteRequestSchema),
      response: { 200: json(noteSchema), 201: json(noteSchema), ...common, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createNoteRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      if (body.id) {
        const existing = await loadNote(db, space, body.id);
        if (existing) return { status: 200, note: existing };
      }
      if (space.businessId) {
        const { rows } = await db.query(`select private.can($1, 'notes', 'create') as ok`, [space.businessId]);
        if (!rows[0].ok) throw forbidden('Your role cannot write notes in this business.');
        await requireModule(db, space.businessId, 'notes');
      }
      if (body.recordType && body.recordId) await checkRecord(db, space, body.recordType, body.recordId);
      if (body.contactId) await checkContact(db, space, body.contactId);
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into note (id, account_id, business_id, record_type, record_id, contact_id, body, is_decision, decided_on,
                           author_id, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, case when $8 then coalesce($9::date, ${TODAY}) end, $10, $10, $10)`,
        [id, space.accountId, space.businessId, body.recordType ?? null, body.recordId ?? null, body.contactId ?? null,
         body.body, body.isDecision ?? false, body.decidedOn ?? null, me]);
      const note = (await loadNote(db, space, id))!;
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, ...activityTarget(note), actorId: me,
        action: note.isDecision ? 'decision_added' : 'note_added', summary: note.body.slice(0, 120),
      });
      return { status: 201, note };
    });
    return reply.code(result.status).send(result.note);
  });

  v1.get('/businesses/:businessId/notes/:noteId', {
    ...pre,
    schema: { tags, summary: 'One note', params: noteParams, response: { 200: json(noteSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, noteId } = req.params as { businessId: string; noteId: string };
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const note = await loadNote(db, space, noteId);
      if (!note) throw notFound('Note');
      return note;
    });
  });

  v1.patch('/businesses/:businessId/notes/:noteId', {
    ...pre,
    schema: {
      tags, summary: 'Change a note (its author or notes.edit; General: the owner)',
      description: 'Marking a note as a decision without `decidedOn` dates it today.',
      params: noteParams, body: json(updateNoteRequestSchema), response: { 200: json(noteSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateNoteRequestSchema, req.body);
    const { businessId, noteId } = req.params as { businessId: string; noteId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await checkChange(db, space, noteId, 'change');
      if (body.contactId) await checkContact(db, space, body.contactId);
      const sets = pick(body, { body: 'body', isDecision: 'is_decision', decidedOn: 'decided_on', contactId: 'contact_id' });
      const decision = body.isDecision ?? current.isDecision;
      if (!decision) sets.decided_on = null;
      else if (!(body.decidedOn ?? current.decidedOn)) {
        const { rows } = await db.query(`select ${TODAY}::text as today`);
        sets.decided_on = rows[0].today;
      }
      const note = await updateVersioned(db, {
        table: 'note', where: { id: noteId }, version: body.version, userId: me, what: 'Note', sets,
        load: () => loadNote(db, space, noteId),
      });
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, ...activityTarget(note), actorId: me, action: 'note_edited',
      });
      return note;
    });
  });

  v1.delete('/businesses/:businessId/notes/:noteId', {
    ...pre,
    schema: {
      tags, summary: 'Archive a note (its author or notes.edit; General: the owner)', params: noteParams,
      response: { 200: json(noteSchema), ...common, ...rule422 },
    },
  }, async (req) => {
    const { businessId, noteId } = req.params as { businessId: string; noteId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await checkChange(db, space, noteId, 'archive');
      await db.query(`update note set archived_at = now(), updated_by = $2 where id = $1`, [noteId, me]);
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, ...activityTarget(current), actorId: me, action: 'note_archived',
      });
      return (await loadNote(db, space, noteId))!;
    });
  });
}
