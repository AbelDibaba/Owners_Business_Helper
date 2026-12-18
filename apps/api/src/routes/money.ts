// Money log and configurable lists (API_Documentation.md §4 "lists", §6 "Money entries", "Money
// entry with duplicate check", §13 "money"; Database_Design.md `money_entry`, `list_option`;
// PRD MNY-1, USR-2, CNF-6, BUS-2). Agreed on Day 11: recording needs only money.create; without
// money visibility a user sees only the entries they recorded (the database enforces it, migration
// 20261219000000). Editing and archiving need money visibility and money.edit.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  CONTACT_TYPE_LIST,
  GENERAL,
  LIST_KEY,
  createListOptionRequestSchema,
  createMoneyEntryRequestSchema,
  listOf,
  listOptionSchema,
  listOptionsQuerySchema,
  moneyCategoryListKey,
  moneyEntryListQuerySchema,
  moneyEntrySchema,
  updateListOptionRequestSchema,
  updateMoneyEntryRequestSchema,
  type CreateMoneyEntryRequest,
  type ListOption,
  type MoneyDirection,
  type MoneyEntry,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { seedContactTypes } from '../starter-lists.ts';
import { errorReply } from '../openapi.ts';
import {
  UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, ownedAccountId, page, pick, requireModule, updateVersioned, type Db,
} from './common.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;

export const ENTRY_SELECT = `
  select m.id, m.business_id, m.location_id, l.name as location_name, m.entry_date::text as entry_date, m.direction,
         m.amount::text as amount, m.currency, m.fx_rate::text as fx_rate, coalesce(m.amount_etb, m.amount)::text as amount_etb,
         m.channel, m.account_label, m.category_id, c.value as category_value, c.label_en as category_en,
         c.label_am as category_am, m.contact_id, m.related_record_type, m.related_record_id, m.reference_no,
         m.description, m.entered_by, p.full_name as entered_by_name, m.source_type, m.created_at, m.updated_at,
         m.version, m.archived_at
  from money_entry m
  left join location l on l.id = m.location_id
  left join list_option c on c.id = m.category_id
  left join profile p on p.id = m.entered_by`;

export const toEntry = (r: any): MoneyEntry => ({
  id: r.id,
  businessId: r.business_id,
  location: r.location_id ? { id: r.location_id, name: r.location_name } : null,
  entryDate: r.entry_date,
  direction: r.direction,
  amount: { amount: r.amount, currency: r.currency.trim() },
  fxRate: r.fx_rate,
  amountEtb: r.amount_etb,
  channel: r.channel,
  accountLabel: r.account_label,
  category: r.category_id
    ? { id: r.category_id, value: r.category_value, labelEn: r.category_en, labelAm: r.category_am }
    : null,
  contactId: r.contact_id,
  related: r.related_record_id ? { recordType: r.related_record_type, recordId: r.related_record_id } : null,
  referenceNo: r.reference_no,
  description: r.description,
  enteredBy: r.entered_by ? { id: r.entered_by, name: r.entered_by_name } : null,
  sourceType: r.source_type,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

const toOption = (r: any): ListOption => ({
  id: r.id,
  listKey: r.list_key,
  value: r.value,
  labelEn: r.label_en,
  labelAm: r.label_am,
  sortOrder: r.sort_order,
  isActive: r.is_active,
  version: r.version,
});

async function loadEntry(db: Db, businessId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${ENTRY_SELECT} where m.id = $1 and m.business_id = $2`, [id, businessId]);
  return rows[0] ? toEntry(rows[0]) : null;
}

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

/** The category must be an active option of this business for the entry's direction. */
async function checkCategory(db: Db, businessId: string, categoryId: string, direction: MoneyDirection) {
  const { rowCount } = await db.query(
    `select 1 from list_option where id = $1 and business_id = $2 and list_key = $3 and is_active and archived_at is null`,
    [categoryId, businessId, moneyCategoryListKey(direction)]);
  if (!rowCount) throw fieldError('categoryId', `Not a money-${direction} category of this business`);
}

async function checkLocation(db: Db, businessId: string, locationId: string) {
  const { rowCount } = await db.query(
    `select 1 from location where id = $1 and business_id = $2 and archived_at is null`, [locationId, businessId]);
  if (!rowCount) throw fieldError('locationId', 'Not a location of this business');
}

async function checkContact(db: Db, businessId: string, contactId: string) {
  const { rowCount } = await db.query(
    `select 1 from contact where id = $1 and (business_id = $2 or business_id is null) and archived_at is null`,
    [contactId, businessId]);
  if (!rowCount) throw fieldError('contactId', 'Contact not found');
}

/** ETB per unit is required for a foreign currency and ignored for ETB; returns [fxRate, amountEtb]. */
async function convert(db: Db, amount: string, currency: string, fxRate: string | null | undefined) {
  if (currency === 'ETB') return [null, amount] as const;
  if (!fxRate || Number(fxRate) <= 0) throw fieldError('fxRate', `Give the ETB rate for ${currency}`);
  const { rows } = await db.query(`select round($1::numeric * $2::numeric, 2)::text as etb`, [amount, fxRate]);
  return [fxRate, rows[0].etb as string] as const;
}

/** money.edit with money visibility (the owner always). */
async function canEdit(db: Db, businessId: string) {
  const { rows } = await db.query(
    `select private.can_see_money($1) and private.can($1, 'money', 'edit') as ok`, [businessId]);
  return rows[0].ok as boolean;
}

/**
 * Records a money entry (money.create; money visibility is not needed). A likely duplicate answers
 * 409 DUPLICATE_SUSPECTED unless confirmed; a repeated `id` returns the saved entry (status 200).
 * Also used to convert a quick log (Day 14).
 */
export async function createMoneyEntryIn(db: Db, businessId: string, body: CreateMoneyEntryRequest, me: string) {
  await checkAccess(db, businessId, 'member');
  if (body.id) {
    const existing = await loadEntry(db, businessId, body.id);
    if (existing) return { status: 200, entry: existing };
  }
  const { rows: [who] } = await db.query(
    `select private.can($1, 'money', 'create') as ok, private.is_business_owner($1) as owner,
            ${TODAY}::text as today`, [businessId]);
  if (!who.ok) throw forbidden('Your role cannot record money in this business.');
  await requireModule(db, businessId, 'money');
  if (body.categoryId) await checkCategory(db, businessId, body.categoryId, body.direction);
  if (body.locationId) await checkLocation(db, businessId, body.locationId);
  if (body.contactId) await checkContact(db, businessId, body.contactId);
  const currency = body.currency ?? 'ETB';
  const [fxRate, amountEtb] = await convert(db, body.amount, currency, body.fxRate);
  const entryDate = body.entryDate ?? (who.today as string);

  if (!body.confirmDuplicate) {
    const dup = await db.query(
      `select private.money_duplicates($1, $2, $3, $4, $5, $6, $7, null) as id`,
      [businessId, entryDate, body.direction, body.amount, currency, body.related?.recordType ?? null, body.related?.recordId ?? null]);
    if (dup.rowCount) {
      const ids = dup.rows.map((r) => r.id as string);
      const seen = await db.query(`${ENTRY_SELECT} where m.id = any($1) order by m.created_at`, [ids]);
      throw new HttpError(409, 'DUPLICATE_SUSPECTED', 'A similar entry was already recorded for this day.', {
        matches: seen.rows.map(toEntry), hiddenMatches: ids.length - seen.rows.length,
      });
    }
  }

  const id = body.id ?? uuidv7();
  await db.query(
    `insert into money_entry (id, business_id, location_id, entry_date, direction, amount, currency, fx_rate, amount_etb,
                              channel, account_label, category_id, contact_id, related_record_type, related_record_id,
                              reference_no, description, entered_by, source_type, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $18, $18)`,
    [id, businessId, body.locationId ?? null, entryDate, body.direction, body.amount, currency, fxRate, amountEtb,
     body.channel ?? null, body.accountLabel ?? null, body.categoryId ?? null, body.contactId ?? null,
     body.related?.recordType ?? null, body.related?.recordId ?? null, body.referenceNo ?? null,
     body.description ?? null, me, who.owner ? 'owner' : 'staff']);
  // No amount in the summary: activity can reach people without money visibility.
  await recordActivity(db, { businessId, recordType: 'money_entry', recordId: id, actorId: me, action: 'created' });
  return { status: 201, entry: (await loadEntry(db, businessId, id))! };
}

/** Turns an English label into a list value, e.g. "Loading and unloading" → "loading_and_unloading". */
const toValue = (label: string) =>
  label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

export function moneyRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Money'];
  const entryParams = childParams('entryId');
  const spaceParam = { type: 'string', description: 'A business id, or `general` for the owner\'s General space' };
  const listParams = { type: 'object', properties: { businessId: spaceParam, listKey: { type: 'string' } } };
  const optionParams = {
    type: 'object',
    properties: { businessId: spaceParam, listKey: { type: 'string' }, optionId: { type: 'string', format: 'uuid' } },
  };
  const rule422 = { 422: errorReply('Not allowed now (BUSINESS_RULE: module_off when Money is switched off)') };
  const duplicate = {
    409: errorReply('A likely duplicate exists (DUPLICATE_SUSPECTED): details.matches, details.hiddenMatches; resend with confirmDuplicate: true. Also VERSION_CONFLICT on edits'),
  };

  // ---------------------------------------------------------------- money entries

  v1.get('/businesses/:businessId/money-entries', {
    ...pre,
    schema: {
      tags, summary: 'Money entries (newest day first)',
      description: 'With money visibility: every entry of the business. Without it: only the entries you recorded.',
      params: businessParams, querystring: json(moneyEntryListQuerySchema, 'input'),
      response: { 200: json(listOf(moneyEntrySchema)), ...common },
    },
  }, async (req) => {
    const q = parse(moneyEntryListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${ENTRY_SELECT}
         where m.business_id = $1 and m.archived_at is null
           and ($2::date is null or m.entry_date >= $2) and ($3::date is null or m.entry_date <= $3)
           and ($4::text is null or m.direction = $4) and ($5::text is null or m.channel = $5)
           and ($6::uuid is null or m.category_id = $6) and ($7::uuid is null or m.location_id = $7)
         order by m.entry_date desc, m.created_at desc, m.id desc
         limit $8 offset $9`,
        [businessId, q.from ?? null, q.to ?? null, q.direction ?? null, q.channel ?? null, q.categoryId ?? null,
         q.locationId ?? null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toEntry));
    });
  });

  v1.post('/businesses/:businessId/money-entries', {
    ...pre,
    schema: {
      tags, summary: 'Record money in or out',
      description: 'Needs money.create (money visibility is not needed). A foreign currency needs `fxRate` (ETB per unit). ' +
        'A likely duplicate (same day, direction and amount; same related record when given) answers 409 DUPLICATE_SUSPECTED.',
      params: businessParams, body: json(createMoneyEntryRequestSchema),
      response: { 200: json(moneyEntrySchema), 201: json(moneyEntrySchema), ...common, ...duplicate, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(createMoneyEntryRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, (db) => createMoneyEntryIn(db, businessId, body, me));
    return reply.code(result.status).send(result.entry);
  });

  v1.get('/businesses/:businessId/money-entries/:entryId', {
    ...pre,
    schema: { tags, summary: 'One money entry', params: entryParams, response: { 200: json(moneyEntrySchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, entryId } = req.params as { businessId: string; entryId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const entry = await loadEntry(db, businessId, entryId);
      if (!entry) throw notFound('Money entry');
      return entry;
    });
  });

  v1.patch('/businesses/:businessId/money-entries/:entryId', {
    ...pre,
    schema: {
      tags, summary: 'Correct a money entry (money visibility and money.edit)', params: entryParams,
      body: json(updateMoneyEntryRequestSchema), response: { 200: json(moneyEntrySchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(updateMoneyEntryRequestSchema, req.body);
    const { businessId, entryId } = req.params as { businessId: string; entryId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadEntry(db, businessId, entryId);
      if (!current || current.archivedAt) throw notFound('Money entry');
      if (!(await canEdit(db, businessId))) throw forbidden('Your role cannot correct money entries.');
      await requireModule(db, businessId, 'money');

      const direction = body.direction ?? current.direction;
      const categoryId = body.categoryId !== undefined ? body.categoryId : current.category?.id ?? null;
      if (categoryId && (body.categoryId !== undefined || body.direction !== undefined)) {
        await checkCategory(db, businessId, categoryId, direction);
      }
      if (body.locationId) await checkLocation(db, businessId, body.locationId);
      if (body.contactId) await checkContact(db, businessId, body.contactId);

      const sets = pick(body, {
        entryDate: 'entry_date', direction: 'direction', amount: 'amount', currency: 'currency', channel: 'channel',
        accountLabel: 'account_label', categoryId: 'category_id', locationId: 'location_id', contactId: 'contact_id',
        referenceNo: 'reference_no', description: 'description',
      });
      if (body.amount !== undefined || body.currency !== undefined || body.fxRate !== undefined) {
        const currency = body.currency ?? current.amount.currency;
        const rate = body.fxRate !== undefined ? body.fxRate : current.fxRate;
        const [fxRate, amountEtb] = await convert(db, body.amount ?? current.amount.amount, currency, rate);
        sets.fx_rate = fxRate;
        sets.amount_etb = amountEtb;
      }
      const entry = await updateVersioned(db, {
        table: 'money_entry', where: { id: entryId, business_id: businessId }, version: body.version, userId: me,
        what: 'Money entry', sets, load: () => loadEntry(db, businessId, entryId),
      });
      await recordActivity(db, { businessId, recordType: 'money_entry', recordId: entryId, actorId: me, action: 'edited' });
      return entry;
    });
  });

  v1.delete('/businesses/:businessId/money-entries/:entryId', {
    ...pre,
    schema: {
      tags, summary: 'Archive a money entry (money visibility and money.edit)', params: entryParams,
      response: { 200: json(moneyEntrySchema), ...common },
    },
  }, async (req) => {
    const { businessId, entryId } = req.params as { businessId: string; entryId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadEntry(db, businessId, entryId);
      if (!current || current.archivedAt) throw notFound('Money entry');
      if (!(await canEdit(db, businessId))) throw forbidden('Your role cannot archive money entries.');
      await db.query(`update money_entry set archived_at = now(), updated_by = $2 where id = $1`, [entryId, me]);
      await recordActivity(db, { businessId, recordType: 'money_entry', recordId: entryId, actorId: me, action: 'archived' });
      return (await loadEntry(db, businessId, entryId))!;
    });
  });

  // ---------------------------------------------------------------- configurable lists

  const badKey = (key: string) => { if (!LIST_KEY.test(key)) throw notFound('List'); };

  /**
   * Where a list lives: a business, or the owner's General space (`general`, Day 13: its contact
   * types). General lists are the owner's; the starter contact types are added on first use.
   */
  async function listSpace(db: Db, param: string, userId: string, need: 'member' | 'owner') {
    if (param === GENERAL) {
      const accountId = await ownedAccountId(db, userId).catch(() => { throw notFound('Business'); });
      return { accountId, businessId: null as string | null };
    }
    await checkAccess(db, param, need);
    const { rows } = await db.query(`select account_id from business where id = $1`, [param]);
    return { accountId: rows[0].account_id as string, businessId: param as string | null };
  }
  const SPACE = `account_id = $1 and business_id is not distinct from $2::uuid`;

  v1.get('/businesses/:businessId/lists/:listKey', {
    ...pre,
    schema: {
      tags: ['Businesses'], summary: 'Options of a configurable list, e.g. money_category_in, money_category_out, contact_type',
      description: '`businessId` may be `general` (the owner\'s General space).',
      params: listParams, querystring: json(listOptionsQuerySchema, 'input'), response: { 200: json(listOf(listOptionSchema)), ...common },
    },
  }, async (req) => {
    const { businessId, listKey } = req.params as { businessId: string; listKey: string };
    const q = parse(listOptionsQuerySchema, req.query);
    badKey(listKey);
    return run(req, async (db) => {
      const space = await listSpace(db, businessId, req.userId!, 'member');
      const read = () => db.query(
        `select id, list_key, value, label_en, label_am, sort_order, is_active, version from list_option
         where ${SPACE} and list_key = $3 and archived_at is null and ($4 or is_active)
         order by sort_order, label_en`, [space.accountId, space.businessId, listKey, q.includeInactive ?? false]);
      let { rows } = await read();
      if (rows.length === 0 && !space.businessId && listKey === CONTACT_TYPE_LIST) {
        await seedContactTypes(db, space.accountId, null, req.userId!);
        ({ rows } = await read());
      }
      return { data: rows.map(toOption), nextCursor: null };
    });
  });

  v1.post('/businesses/:businessId/lists/:listKey', {
    ...pre,
    schema: {
      tags: ['Businesses'], summary: 'Add an option to a list (owner)', params: listParams,
      body: json(createListOptionRequestSchema),
      response: { 201: json(listOptionSchema), ...common, 409: errorReply('An option with this value exists (ALREADY_EXISTS)') },
    },
  }, async (req, reply) => {
    const body = parse(createListOptionRequestSchema, req.body);
    const { businessId, listKey } = req.params as { businessId: string; listKey: string };
    badKey(listKey);
    const option = await run(req, async (db) => {
      const space = await listSpace(db, businessId, req.userId!, 'owner');
      const value = body.value ?? (toValue(body.labelEn) || `option_${uuidv7().slice(-8)}`);
      const { rows } = await db.query(
        `insert into list_option (id, account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
         values ($3, $1, $2, $4, $5, $6, $7,
                 coalesce($8, (select coalesce(max(sort_order), 0) + 1 from list_option where ${SPACE} and list_key = $4)), $9, $9)
         returning id, list_key, value, label_en, label_am, sort_order, is_active, version`,
        [space.accountId, space.businessId, uuidv7(), listKey, value, body.labelEn, body.labelAm ?? null, body.sortOrder ?? null, req.userId!]);
      return toOption(rows[0]);
    });
    return reply.code(201).send(option);
  });

  v1.patch('/businesses/:businessId/lists/:listKey/:optionId', {
    ...pre,
    schema: {
      tags: ['Businesses'], summary: 'Rename, reorder, hide or show an option (owner)', params: optionParams,
      body: json(updateListOptionRequestSchema), response: { 200: json(listOptionSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateListOptionRequestSchema, req.body);
    const { businessId, listKey, optionId } = req.params as { businessId: string; listKey: string; optionId: string };
    badKey(listKey);
    if (!UUID.test(optionId)) throw notFound('Option');
    return run(req, async (db) => {
      const space = await listSpace(db, businessId, req.userId!, 'owner');
      const load = async () => {
        const { rows } = await db.query(
          `select id, list_key, value, label_en, label_am, sort_order, is_active, version from list_option
           where id = $3 and ${SPACE} and list_key = $4 and archived_at is null`, [space.accountId, space.businessId, optionId, listKey]);
        return rows[0] ? toOption(rows[0]) : null;
      };
      if (!(await load())) throw notFound('Option');
      return updateVersioned(db, {
        table: 'list_option', where: { id: optionId }, version: body.version, userId: req.userId!, what: 'Option',
        sets: pick(body, { labelEn: 'label_en', labelAm: 'label_am', sortOrder: 'sort_order', isActive: 'is_active' }),
        load,
      });
    });
  });
}
