// Contacts (API_Documentation.md §6 "Contacts", §1 DUPLICATE_SUSPECTED, §13 "contacts";
// Database_Design.md `contact`; PRD CON-1). Agreed on Day 13:
//   * a contact belongs to one business, or to the owner's General space (`businessId = general`,
//     owner only), as the row-level rules already say;
//   * its type is a `contact_type` list value; every business (and the General space) starts with
//     one starter list that the owner edits;
//   * a phone already used by another contact in the same space answers 409 DUPLICATE_SUSPECTED
//     unless `confirmDuplicate` is sent;
//   * the summary shows money entries with the contact that the user may see.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  CONTACT_TYPE_LIST,
  GENERAL,
  cleanContactPhone,
  contactListQuerySchema,
  contactSchema,
  contactSummarySchema,
  createContactRequestSchema,
  listOf,
  normalizeEthiopianPhone,
  updateContactRequestSchema,
  type Contact,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { UUID, checkAccess, common, conflict, iso, json, page, pick, requireModule, updateVersioned, type Db } from './common.ts';
import { ENTRY_SELECT, toEntry } from './money.ts';

const CONTACT_SELECT = `
  select id, business_id, type, name, company, phone, alt_phone, telegram, town, tin, notes,
         created_at, updated_at, version, archived_at
  from contact`;

const toContact = (r: any): Contact => ({
  id: r.id,
  businessId: r.business_id,
  type: r.type,
  name: r.name,
  company: r.company,
  phone: r.phone,
  altPhone: r.alt_phone,
  telegram: r.telegram,
  town: r.town,
  tin: r.tin,
  notes: r.notes,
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

const inSpace = (alias = '') => `${alias}account_id = $1 and ${alias}business_id is not distinct from $2::uuid`;

async function loadContact(db: Db, space: Space, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${CONTACT_SELECT} where ${inSpace()} and id = $3`, [space.accountId, space.businessId, id]);
  return rows[0] ? toContact(rows[0]) : null;
}

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

/** The type must be a value of the space's contact type list (hidden ones too, so old contacts keep theirs). */
async function checkType(db: Db, space: Space, type: string) {
  const { rowCount } = await db.query(
    `select 1 from list_option where ${inSpace()} and list_key = '${CONTACT_TYPE_LIST}' and value = $3 and archived_at is null`,
    [space.accountId, space.businessId, type]);
  if (!rowCount) throw fieldError('type', 'Not a contact type of this business');
}

/** Other contacts in the space with one of these phones (as phone or second phone). */
async function samePhone(db: Db, space: Space, phones: string[], exceptId: string | null) {
  if (phones.length === 0) return [];
  const { rows } = await db.query(
    `${CONTACT_SELECT} where ${inSpace()} and archived_at is null and id is distinct from $4::uuid
       and (phone = any($3) or alt_phone = any($3))
     order by name limit 10`,
    [space.accountId, space.businessId, phones, exceptId]);
  return rows.map(toContact);
}

/** Create needs contacts.create, edit needs contacts.edit, in a business with Contacts on; General is the owner's. */
async function checkRight(db: Db, space: Space, action: 'create' | 'edit') {
  if (!space.businessId) return; // openSpace already made sure this is the owner
  const { rows } = await db.query(`select private.can($1, 'contacts', $2) as ok`, [space.businessId, action]);
  if (!rows[0].ok) throw forbidden(action === 'create' ? 'Your role cannot add contacts here.' : 'Your role cannot change contacts here.');
  await requireModule(db, space.businessId, 'contacts');
}

const clean = (p: string | null | undefined) => (p ? cleanContactPhone(p, normalizeEthiopianPhone) : p);

export function contactRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Contacts'];
  const spaceParam = { type: 'string', description: 'A business id, or `general` for the owner\'s General space' };
  const params = { type: 'object', properties: { businessId: spaceParam } };
  const contactParams = { type: 'object', properties: { businessId: spaceParam, contactId: { type: 'string', format: 'uuid' } } };
  const duplicate = {
    409: errorReply('Another contact here has this phone (DUPLICATE_SUSPECTED): details.matches; resend with confirmDuplicate: true. Also VERSION_CONFLICT on edits'),
  };
  const rule422 = { 422: errorReply('Not allowed now (BUSINESS_RULE: module_off when Contacts is switched off)') };

  async function duplicateCheck(db: Db, space: Space, phones: Array<string | null | undefined>, exceptId: string | null) {
    const matches = await samePhone(db, space, phones.filter((p): p is string => !!p), exceptId);
    if (matches.length) {
      throw new HttpError(409, 'DUPLICATE_SUSPECTED', 'Another contact here already has this phone number.', { matches });
    }
  }

  v1.get('/businesses/:businessId/contacts', {
    ...pre,
    schema: {
      tags, summary: 'Contacts of a business or of the General space (A–Z)',
      description: 'Filters `type`, `q` (name, company, phone or town).',
      params, querystring: json(contactListQuerySchema, 'input'), response: { 200: json(listOf(contactSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(contactListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const like = q.q ? `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
      const digits = q.q ? q.q.replace(/\D/g, '') : '';
      const { rows } = await db.query(
        `${CONTACT_SELECT}
         where ${inSpace()} and ($3 or archived_at is null) and ($4::text is null or type = $4)
           and ($5::text is null or name ilike $5 or company ilike $5 or town ilike $5
                or ($6 <> '' and (regexp_replace(coalesce(phone, ''), '\\D', '', 'g') like '%' || $6 || '%'
                               or regexp_replace(coalesce(alt_phone, ''), '\\D', '', 'g') like '%' || $6 || '%')))
         order by lower(name), id
         limit $7 offset $8`,
        [space.accountId, space.businessId, q.includeArchived ?? false, q.type ?? null, like,
         digits.length >= 3 ? digits.replace(/^0/, '') : '', pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toContact));
    });
  });

  v1.post('/businesses/:businessId/contacts', {
    ...pre,
    schema: {
      tags, summary: 'Add a contact',
      description: 'Needs contacts.create (the General space: the owner). Ethiopian phones are stored as +251…. ' +
        'A phone already used by another contact here answers 409 DUPLICATE_SUSPECTED.',
      params, body: json(createContactRequestSchema),
      response: { 200: json(contactSchema), 201: json(contactSchema), ...common, ...duplicate, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createContactRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      if (body.id) {
        const existing = await loadContact(db, space, body.id);
        if (existing) return { status: 200, contact: existing };
      }
      await checkRight(db, space, 'create');
      if (body.type) await checkType(db, space, body.type);
      const phone = clean(body.phone);
      const altPhone = clean(body.altPhone);
      if (!body.confirmDuplicate) await duplicateCheck(db, space, [phone, altPhone], null);
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into contact (id, account_id, business_id, type, name, company, phone, alt_phone, telegram, town, tin, notes,
                              created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)`,
        [id, space.accountId, space.businessId, body.type ?? null, body.name, body.company ?? null, phone ?? null,
         altPhone ?? null, body.telegram ?? null, body.town ?? null, body.tin ?? null, body.notes ?? null, me]);
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'contact', recordId: id, actorId: me,
        action: 'created', summary: body.name,
      });
      return { status: 201, contact: (await loadContact(db, space, id))! };
    });
    return reply.code(result.status).send(result.contact);
  });

  v1.get('/businesses/:businessId/contacts/:contactId', {
    ...pre,
    schema: { tags, summary: 'One contact', params: contactParams, response: { 200: json(contactSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, contactId } = req.params as { businessId: string; contactId: string };
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const contact = await loadContact(db, space, contactId);
      if (!contact) throw notFound('Contact');
      return contact;
    });
  });

  v1.get('/businesses/:businessId/contacts/:contactId/summary', {
    ...pre,
    schema: {
      tags, summary: 'A contact with the money entries recorded with them',
      description: 'Only money entries you may see (every entry with money visibility, otherwise those you recorded). Totals in ETB. ' +
        'Balances and agreements come with receivables and partners.',
      params: contactParams, response: { 200: json(contactSummarySchema), 401: common[401], 404: common[404] },
    },
  }, async (req) => {
    const { businessId, contactId } = req.params as { businessId: string; contactId: string };
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, req.userId!);
      const contact = await loadContact(db, space, contactId);
      if (!contact) throw notFound('Contact');
      // Row-level security leaves only the entries this person may see.
      const { rows: [t] } = await db.query(
        `select coalesce(sum(coalesce(amount_etb, amount)) filter (where direction = 'in'), 0)::text as total_in,
                coalesce(sum(coalesce(amount_etb, amount)) filter (where direction = 'out'), 0)::text as total_out,
                count(*)::int as count
         from money_entry where contact_id = $1 and archived_at is null`, [contactId]);
      const { rows } = await db.query(
        `${ENTRY_SELECT} where m.contact_id = $1 and m.archived_at is null
         order by m.entry_date desc, m.created_at desc limit 20`, [contactId]);
      return {
        contact,
        money: { totalInEtb: t.total_in, totalOutEtb: t.total_out, count: t.count, recent: rows.map(toEntry) },
      };
    });
  });

  v1.patch('/businesses/:businessId/contacts/:contactId', {
    ...pre,
    schema: {
      tags, summary: 'Change a contact (contacts.edit; General: the owner)', params: contactParams,
      body: json(updateContactRequestSchema), response: { 200: json(contactSchema), ...common, ...conflict, ...duplicate, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateContactRequestSchema, req.body);
    const { businessId, contactId } = req.params as { businessId: string; contactId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await loadContact(db, space, contactId);
      if (!current || current.archivedAt) throw notFound('Contact');
      await checkRight(db, space, 'edit');
      if (body.type) await checkType(db, space, body.type);
      const changes = { ...body };
      if (body.phone !== undefined) changes.phone = clean(body.phone);
      if (body.altPhone !== undefined) changes.altPhone = clean(body.altPhone);
      const newPhones = [changes.phone, changes.altPhone].filter((p) => p && p !== current.phone && p !== current.altPhone);
      if (!body.confirmDuplicate) await duplicateCheck(db, space, newPhones, contactId);
      const contact = await updateVersioned(db, {
        table: 'contact', where: { id: contactId }, version: body.version, userId: me, what: 'Contact',
        sets: pick(changes, {
          type: 'type', name: 'name', company: 'company', phone: 'phone', altPhone: 'alt_phone', telegram: 'telegram',
          town: 'town', tin: 'tin', notes: 'notes',
        }),
        load: () => loadContact(db, space, contactId),
      });
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'contact', recordId: contactId, actorId: me, action: 'edited',
      });
      return contact;
    });
  });

  v1.delete('/businesses/:businessId/contacts/:contactId', {
    ...pre,
    schema: {
      tags, summary: 'Archive a contact (contacts.edit; General: the owner); linked records keep it', params: contactParams,
      response: { 200: json(contactSchema), ...common },
    },
  }, async (req) => {
    const { businessId, contactId } = req.params as { businessId: string; contactId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      const space = await openSpace(db, businessId, me);
      const current = await loadContact(db, space, contactId);
      if (!current || current.archivedAt) throw notFound('Contact');
      if (space.businessId) {
        const { rows } = await db.query(`select private.can($1, 'contacts', 'edit') as ok`, [space.businessId]);
        if (!rows[0].ok) throw forbidden('Your role cannot archive contacts here.');
      }
      await db.query(`update contact set archived_at = now(), updated_by = $2 where id = $1`, [contactId, me]);
      await recordActivity(db, {
        businessId: space.businessId, accountId: space.accountId, recordType: 'contact', recordId: contactId, actorId: me, action: 'archived',
      });
      return (await loadContact(db, space, contactId))!;
    });
  });
}
