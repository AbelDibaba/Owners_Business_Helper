// Tracked units (bajajs) and receiving an order into stock (PRD EV step 5, UNT-1, principle 9;
// API_Documentation.md §8 units and purchase-orders receive; Database_Design.md `unit`, `unit_movement`).
// Agreed on Day 19:
//   * the Units module's rights: units.create adds units (one, many, or by receiving an order, which
//     also needs pipelines.edit because it changes the order), units.edit changes and moves them;
//   * units may exist with no order or shipment, and their numbers may be filled in later; a chassis
//     number is unique in the business (409 DUPLICATE, naming the lines);
//   * an order may be received in parts; it becomes `received` when every line has arrived, and its
//     shipment is marked done; receiving more than ordered answers 422 over_received;
//   * every move is kept in the unit's history; "sold" keeps the buyer and an optional price, which
//     only people who can see money (and whoever recorded it) are shown.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  bulkUnitsRequestSchema,
  bulkUnitsResponseSchema,
  createUnitRequestSchema,
  listOf,
  moveUnitRequestSchema,
  receiveOrderRequestSchema,
  receiveOrderResponseSchema,
  unitCountsQuerySchema,
  unitCountsSchema,
  unitListQuerySchema,
  unitSchema,
  unitSummarySchema,
  updateUnitRequestSchema,
  UNIT_STATUSES,
  type CreateUnitRequest,
  type Unit,
  type UnitNumbers,
  type UnitStatus,
  type UnitSummary,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, page, requireModule, updateVersioned, type Db } from './common.ts';
import { requireRight } from './products.ts';
import { checkContact, loadOrder } from './shipments.ts';
import type { LiveHub } from '../live.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });
const ruleError = (rule: string, message: string, details: Record<string, unknown> = {}) =>
  new HttpError(422, 'BUSINESS_RULE', message, { rule, ...details });

// ---------------------------------------------------------------- reading

const UNIT_SELECT = `
  select u.id, u.business_id, u.product_id, pr.name as product_name, u.serial_no,
         u.identifiers ->> 'motorNo' as motor_no, u.identifiers ->> 'batteryNo' as battery_no, u.status,
         u.location_id, l.name as location_name, u.holder_contact_id, c.name as holder_name,
         u.purchase_order_id, o.code as order_code, u.pipeline_record_id, r.code as record_code,
         u.warranty_until::text as warranty_until, u.landed_cost_etb::text as landed_cost_etb,
         u.created_at, u.updated_at, u.version, u.archived_at
  from unit_v u
  left join product pr on pr.id = u.product_id
  left join location l on l.id = u.location_id
  left join contact c on c.id = u.holder_contact_id
  left join purchase_order o on o.id = u.purchase_order_id
  left join pipeline_record r on r.id = u.pipeline_record_id`;

const toSummary = (r: any): UnitSummary => ({
  id: r.id,
  businessId: r.business_id,
  product: r.product_id ? { id: r.product_id, name: r.product_name } : null,
  serialNo: r.serial_no,
  motorNo: r.motor_no,
  batteryNo: r.battery_no,
  status: r.status,
  location: r.location_id ? { id: r.location_id, name: r.location_name } : null,
  holder: r.holder_contact_id ? { id: r.holder_contact_id, name: r.holder_name } : null,
  purchaseOrder: r.purchase_order_id ? { id: r.purchase_order_id, code: r.order_code } : null,
  shipment: r.pipeline_record_id ? { id: r.pipeline_record_id, code: r.record_code } : null,
  warrantyUntil: r.warranty_until,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

async function loadSummaries(db: Db, businessId: string, ids: string[]) {
  const { rows } = await db.query(`${UNIT_SELECT} where u.id = any($1) and u.business_id = $2`, [ids, businessId]);
  const by = new Map(rows.map((r) => [r.id as string, toSummary(r)]));
  return ids.map((i) => by.get(i)!).filter(Boolean);
}

export async function loadUnit(db: Db, businessId: string, id: string): Promise<Unit | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${UNIT_SELECT} where u.id = $1 and u.business_id = $2`, [id, businessId]);
  if (!rows[0]) return null;
  const { rows: moves } = await db.query(
    `select m.id, m.new_status, m.moved_on::text as moved_on, m.to_location_id, l.name as location_name, m.to_contact_id,
            c.name as contact_name, m.price::text as price, m.currency, m.note, m.entered_by, p.full_name as entered_by_name, m.created_at
     from unit_movement_v m
     left join location l on l.id = m.to_location_id
     left join contact c on c.id = m.to_contact_id
     left join profile p on p.id = m.entered_by
     where m.unit_id = $1 order by m.created_at desc`, [id]);
  return {
    ...toSummary(rows[0]),
    landedCostEtb: rows[0].landed_cost_etb,
    movements: moves.map((m) => ({
      id: m.id,
      newStatus: m.new_status,
      movedOn: m.moved_on,
      toLocation: m.to_location_id ? { id: m.to_location_id, name: m.location_name } : null,
      toContact: m.to_contact_id ? { id: m.to_contact_id, name: m.contact_name } : null,
      price: m.price,
      currency: m.price ? m.currency : null,
      note: m.note,
      enteredBy: m.entered_by ? { id: m.entered_by, name: m.entered_by_name } : null,
      createdAt: iso(m.created_at)!,
    })),
  };
}

// ---------------------------------------------------------------- adding

async function checkLocation(db: Db, businessId: string, locationId: string, path: string) {
  const { rowCount } = await db.query(
    `select 1 from location where id = $1 and business_id = $2 and archived_at is null`, [locationId, businessId]);
  if (!rowCount) throw fieldError(path, 'Location not found');
}

async function checkProduct(db: Db, businessId: string, productId: string, path: string) {
  const { rows } = await db.query(
    `select tracking from product where id = $1 and business_id = $2 and archived_at is null`, [productId, businessId]);
  if (!rows[0]) throw fieldError(path, 'Model not found');
  return rows[0].tracking as 'unit' | 'quantity';
}

/** Where a unit is after reaching a status: dealers hold units; sold and written-off ones are nowhere. */
function placement(status: UnitStatus, locationId: string | null, contactId: string | null) {
  if (status === 'at_dealer') return { location: locationId, holder: contactId };
  if (status === 'sold' || status === 'written_off') return { location: null, holder: null };
  return { location: locationId, holder: null };
}

const duplicate = (fields: { path: string; message: string }[]) =>
  new HttpError(409, 'DUPLICATE', 'This chassis number is already used in the business.', { fields });

/** 409 DUPLICATE naming every chassis number that repeats in the list or is already used. */
async function checkSerials(db: Db, businessId: string, numbers: { serialNo?: string | null }[], prefix: string | null, exceptId?: string) {
  const path = (i: number) => (prefix === null ? 'serialNo' : `${prefix}${i}.serialNo`);
  const fields: { path: string; message: string }[] = [];
  const seen = new Map<string, number>();
  numbers.forEach((n, i) => {
    if (!n.serialNo) return;
    if (seen.has(n.serialNo)) fields.push({ path: path(i), message: `Same as line ${seen.get(n.serialNo)! + 1}` });
    else seen.set(n.serialNo, i);
  });
  if (seen.size) {
    // Archived units count too: the number stays theirs.
    const { rows } = await db.query(
      `select serial_no from unit where business_id = $1 and serial_no = any($2) and ($3::uuid is null or id <> $3)`,
      [businessId, [...seen.keys()], exceptId ?? null]);
    for (const r of rows) fields.push({ path: path(seen.get(r.serial_no)!), message: 'Already used' });
  }
  if (fields.length) throw duplicate(fields.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })));
}

/** Upper-cased; empty means "not known yet". */
const up = (v: string | null | undefined) => (v == null ? v : v.trim() === '' ? null : v.trim().toUpperCase());
function norm<T extends UnitNumbers>(n: T): T {
  const out = { ...n };
  for (const k of ['serialNo', 'motorNo', 'batteryNo'] as const) if (out[k] !== undefined) out[k] = up(out[k]);
  return out;
}

const identifiers = (n: UnitNumbers) => {
  const out: Record<string, string> = {};
  if (n.motorNo) out.motorNo = n.motorNo;
  if (n.batteryNo) out.batteryNo = n.batteryNo;
  return out;
};

type Placement = {
  productId?: string | null;
  status?: UnitStatus;
  locationId?: string | null;
  holderContactId?: string | null;
  recordId?: string | null;
  purchaseOrderId?: string | null;
  warrantyUntil?: string | null;
  movedOn?: string | null;
};

/** Checks what the units share (model, place, shipment); 400 on the field that is wrong. */
async function checkPlacement(db: Db, businessId: string, p: Placement) {
  if (p.productId) await checkProduct(db, businessId, p.productId, 'productId');
  if (p.locationId) await checkLocation(db, businessId, p.locationId, 'locationId');
  if (p.holderContactId) await checkContact(db, businessId, p.holderContactId, 'holderContactId');
  if (p.recordId) {
    const { rowCount } = await db.query(
      `select 1 from pipeline_record where id = $1 and business_id = $2 and archived_at is null`, [p.recordId, businessId]);
    if (!rowCount) throw fieldError('recordId', 'Shipment not found');
  }
}

/** Inserts units with their first history line (checked beforehand); returns their ids. */
async function insertUnits(db: Db, businessId: string, p: Placement, numbers: (UnitNumbers & { id?: string })[], me: string) {
  const status = p.status ?? 'in_stock';
  const place = placement(status, p.locationId ?? null, p.holderContactId ?? null);
  const ids: string[] = [];
  for (const n of numbers) {
    const id = n.id ?? uuidv7();
    try {
      await db.query('savepoint add_unit');
      await db.query(
        `insert into unit (id, business_id, product_id, serial_no, identifiers, location_id, holder_contact_id, status,
                           pipeline_record_id, purchase_order_id, warranty_until, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)`,
        [id, businessId, p.productId ?? null, n.serialNo ?? null, identifiers(n), place.location, place.holder, status,
         p.recordId ?? null, p.purchaseOrderId ?? null, p.warrantyUntil ?? null, me]);
    } catch (err: any) {
      // Saved by someone else between the check and now.
      if (err.code === '23505') { await db.query('rollback to savepoint add_unit'); throw duplicate([{ path: 'serialNo', message: 'Already used' }]); }
      throw err;
    }
    await db.query(
      `insert into unit_movement (id, unit_id, to_location_id, to_contact_id, new_status, moved_on, entered_by, created_by, updated_by)
       values ($1, $2, $3, $4, $5, coalesce($6::date, ${TODAY}), $7, $7, $7)`,
      [uuidv7(), id, place.location, place.holder, status, p.movedOn ?? null, me]);
    ids.push(id);
  }
  return ids;
}

const label = (n: UnitNumbers, product?: string | null) => n.serialNo ?? product ?? null;

/** Adds one unit with the Units module's create rules (also used when converting a quick log). */
export async function createUnitIn(db: Db, businessId: string, body: CreateUnitRequest, me: string) {
  const data = norm(parse(createUnitRequestSchema, body));
  await checkAccess(db, businessId, 'member');
  if (data.id) {
    const existing = await loadUnit(db, businessId, data.id);
    if (existing) return { status: 200 as const, unit: existing };
  }
  await requireRight(db, businessId, 'units', 'create', 'Your role cannot add units.');
  await requireModule(db, businessId, 'units');
  await checkPlacement(db, businessId, data);
  await checkSerials(db, businessId, [data], null);
  const id = (await insertUnits(db, businessId, data, [data], me))[0]!;
  const unit = (await loadUnit(db, businessId, id))!;
  await recordActivity(db, { businessId, recordType: 'unit', recordId: id, actorId: me, action: 'created', summary: label(data, unit.product?.name) });
  return { status: 201 as const, unit };
}

// ---------------------------------------------------------------- routes

export function unitRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>; hub?: LiveHub },
) {
  const { apiPool, requireUser, hub } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Units'];
  const unitParams = childParams('unitId');
  const dup = { 409: errorReply('DUPLICATE: a chassis number repeats or is already used; details.fields names the lines') };
  const rule422 = { 422: errorReply('BUSINESS_RULE (module_off, over_received, order_received, order_cancelled, quantity_product)') };

  v1.get('/businesses/:businessId/units', {
    ...pre,
    schema: {
      tags, summary: 'Tracked units (bajajs), newest first',
      description: 'Filters `status`, `locationId`, `holderContactId`, `productId`, `recordId`, `purchaseOrderId`, `q` (chassis, motor or battery number).',
      params: businessParams, querystring: json(unitListQuerySchema, 'input'), response: { 200: json(listOf(unitSummarySchema)), ...common },
    },
  }, async (req) => {
    const q = parse(unitListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${UNIT_SELECT}
         where u.business_id = $1 and u.archived_at is null and ($2::text is null or u.status = $2)
           and ($3::uuid is null or u.location_id = $3) and ($4::uuid is null or u.holder_contact_id = $4)
           and ($5::uuid is null or u.product_id = $5) and ($6::uuid is null or u.pipeline_record_id = $6)
           and ($7::uuid is null or u.purchase_order_id = $7)
           and ($8::text is null or u.serial_no ilike '%' || $8 || '%' or u.identifiers ->> 'motorNo' ilike '%' || $8 || '%'
                or u.identifiers ->> 'batteryNo' ilike '%' || $8 || '%')
         order by u.created_at desc, u.id desc limit $9 offset $10`,
        [businessId, q.status ?? null, q.locationId ?? null, q.holderContactId ?? null, q.productId ?? null, q.recordId ?? null,
         q.purchaseOrderId ?? null, q.q || null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toSummary));
    });
  });

  v1.get('/businesses/:businessId/units/summary', {
    ...pre,
    schema: {
      tags, summary: 'Number of units per status (used by the Today card); `?locationId=` narrows it to one location',
      params: businessParams, querystring: json(unitCountsQuerySchema, 'input'), response: { 200: json(unitCountsSchema), ...common },
    },
  }, async (req) => {
    const { businessId } = req.params as { businessId: string };
    const q = parse(unitCountsQuerySchema, req.query);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `select status, count(*)::int as n from unit
         where business_id = $1 and archived_at is null and ($2::uuid is null or location_id = $2)
         group by status`, [businessId, q.locationId ?? null]);
      const counts = Object.fromEntries(UNIT_STATUSES.map((s) => [s, 0])) as Record<UnitStatus, number>;
      for (const r of rows) counts[r.status as UnitStatus] = r.n;
      return { businessId, counts, total: rows.reduce((t, r) => t + r.n, 0) };
    });
  });

  v1.post('/businesses/:businessId/units', {
    ...pre,
    schema: {
      tags, summary: 'Add a unit (units.create)',
      description: 'Every field may wait: numbers, model and place can be filled in later. Status defaults to `in_stock`. ' +
        'Sending the same `id` again returns the unit (200).',
      params: businessParams, body: json(createUnitRequestSchema, 'input'),
      response: { 200: json(unitSchema), 201: json(unitSchema), ...common, ...dup, ...rule422 },
    },
  }, async (req, reply) => {
    const { businessId } = req.params as { businessId: string };
    const result = await run(req, (db) => createUnitIn(db, businessId, req.body as CreateUnitRequest, req.userId!));
    return reply.code(result.status).send(result.unit);
  });

  v1.post('/businesses/:businessId/units/bulk', {
    ...pre,
    schema: {
      tags, summary: 'Add many units at once (units.create), e.g. from a packing list',
      description: 'Up to 200. They share the model, status, place and shipment. All are saved, or none: a chassis number that ' +
        'repeats or is already used answers 409 DUPLICATE naming the lines (`units.3.serialNo`).',
      params: businessParams, body: json(bulkUnitsRequestSchema, 'input'),
      response: { 201: json(bulkUnitsResponseSchema), ...common, ...dup, ...rule422 },
    },
  }, async (req, reply) => {
    const parsed = parse(bulkUnitsRequestSchema, req.body);
    const body = { ...parsed, units: parsed.units.map(norm) };
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      await requireRight(db, businessId, 'units', 'create', 'Your role cannot add units.');
      await requireModule(db, businessId, 'units');
      await checkPlacement(db, businessId, body);
      await checkSerials(db, businessId, body.units, 'units.');
      const ids = await insertUnits(db, businessId, body, body.units, me);
      const units = await loadSummaries(db, businessId, ids);
      for (const u of units) {
        await recordActivity(db, { businessId, recordType: 'unit', recordId: u.id, actorId: me, action: 'created', summary: u.serialNo ?? u.product?.name ?? null });
      }
      return { data: units, count: units.length };
    });
    return reply.code(201).send(result);
  });

  v1.get('/businesses/:businessId/units/:unitId', {
    ...pre,
    schema: { tags, summary: 'One unit with its movement history and cost', params: unitParams, response: { 200: json(unitSchema), ...common } },
  }, async (req) => {
    const { businessId, unitId } = req.params as { businessId: string; unitId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const unit = await loadUnit(db, businessId, unitId);
      if (!unit) throw notFound('Unit');
      return unit;
    });
  });

  v1.patch('/businesses/:businessId/units/:unitId', {
    ...pre,
    schema: {
      tags, summary: 'Change a unit\'s numbers, model or warranty, or archive it (units.edit)',
      description: 'Its place and status change with `/move`, which keeps the history.',
      params: unitParams, body: json(updateUnitRequestSchema, 'input'), response: { 200: json(unitSchema), ...common, ...conflict, ...dup },
    },
  }, async (req) => {
    const body = norm(parse(updateUnitRequestSchema, req.body));
    const { businessId, unitId } = req.params as { businessId: string; unitId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadUnit(db, businessId, unitId);
      if (!current) throw notFound('Unit');
      await requireRight(db, businessId, 'units', 'edit', 'Your role cannot change units.');
      await requireModule(db, businessId, 'units');
      if (body.productId) await checkProduct(db, businessId, body.productId, 'productId');
      if (body.serialNo && body.serialNo !== current.serialNo) await checkSerials(db, businessId, [body], null, unitId);
      const sets: Record<string, unknown> = {};
      if (body.productId !== undefined) sets.product_id = body.productId;
      if (body.serialNo !== undefined) sets.serial_no = body.serialNo;
      if (body.motorNo !== undefined || body.batteryNo !== undefined) {
        sets.identifiers = identifiers({
          motorNo: body.motorNo !== undefined ? body.motorNo : current.motorNo,
          batteryNo: body.batteryNo !== undefined ? body.batteryNo : current.batteryNo,
        });
      }
      if (body.warrantyUntil !== undefined) sets.warranty_until = body.warrantyUntil;
      if (body.archived !== undefined) sets.archived_at = body.archived ? new Date() : null;
      let unit: Unit;
      try {
        await db.query('savepoint change_unit');
        unit = await updateVersioned(db, {
          table: 'unit', where: { id: unitId }, version: body.version, userId: me, what: 'Unit', sets,
          load: () => loadUnit(db, businessId, unitId),
        });
      } catch (err: any) {
        if (err.code === '23505') { await db.query('rollback to savepoint change_unit'); throw duplicate([{ path: 'serialNo', message: 'Already used' }]); }
        throw err;
      }
      const action = body.archived === true && !current.archivedAt ? 'archived'
        : body.archived === false && current.archivedAt ? 'restored' : 'edited';
      await recordActivity(db, { businessId, recordType: 'unit', recordId: unitId, actorId: me, action, summary: unit.serialNo });
      return unit;
    });
  });

  v1.post('/businesses/:businessId/units/:unitId/move', {
    ...pre,
    schema: {
      tags, summary: 'Move a unit or change its status (units.edit)',
      description: '`at_dealer`: `toContactId` is the dealer. `sold`: `toContactId` is the buyer, with an optional `price` ' +
        '(shown only to people who can see money). `in_stock` and `returned` keep the current location unless `toLocationId` is given. ' +
        'Every move is kept in the unit\'s history.',
      params: unitParams, body: json(moveUnitRequestSchema, 'input'), response: { 200: json(unitSchema), ...common, ...conflict, ...rule422 },
    },
  }, async (req) => {
    const body = parse(moveUnitRequestSchema, req.body);
    const { businessId, unitId } = req.params as { businessId: string; unitId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadUnit(db, businessId, unitId);
      if (!current || current.archivedAt) throw notFound('Unit');
      await requireRight(db, businessId, 'units', 'edit', 'Your role cannot move units.');
      await requireModule(db, businessId, 'units');
      if (body.toLocationId) await checkLocation(db, businessId, body.toLocationId, 'toLocationId');
      if (body.toContactId) await checkContact(db, businessId, body.toContactId, 'toContactId');
      const keepsPlace = ['in_stock', 'returned', 'in_transit', 'ordered'].includes(body.newStatus);
      const location = body.toLocationId !== undefined ? body.toLocationId : keepsPlace ? current.location?.id ?? null : null;
      const place = placement(body.newStatus, location, body.toContactId ?? null);
      const unit = await updateVersioned(db, {
        table: 'unit', where: { id: unitId }, version: body.version, userId: me, what: 'Unit',
        sets: { status: body.newStatus, location_id: place.location, holder_contact_id: place.holder },
        load: () => loadUnit(db, businessId, unitId),
      });
      await db.query(
        `insert into unit_movement (id, unit_id, from_location_id, to_location_id, to_contact_id, new_status, moved_on, price, currency,
                                    note, entered_by, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, coalesce($7::date, ${TODAY}), $8, $9, $10, $11, $11, $11)`,
        [uuidv7(), unitId, current.location?.id ?? null, place.location, body.toContactId ?? null, body.newStatus, body.movedOn ?? null,
         body.price ?? null, body.price ? body.currency ?? 'ETB' : null, body.note || null, me]);
      await recordActivity(db, { businessId, recordType: 'unit', recordId: unitId, actorId: me, action: 'moved', summary: body.newStatus });
      return (await loadUnit(db, businessId, unitId)) ?? unit;
    });
  });

  // ---------------------------------------------------------------- receiving an order into stock

  v1.post('/businesses/:businessId/purchase-orders/:orderId/receive', {
    ...pre,
    schema: {
      tags: ['Purchase orders'], summary: 'Receive goods into stock, all at once or in parts (units.create and pipelines.edit)',
      description: 'Each bajaj becomes one unit, `in_stock` at the location, linked to the order and its shipment; numbers can be ' +
        'filled in later. The order becomes `received` when every line has arrived, and its shipment is marked done. ' +
        'More than ordered: 422 over_received. Quantity products (parts, drinks) come with the stock module: 422 quantity_product.',
      params: childParams('orderId'), body: json(receiveOrderRequestSchema, 'input'),
      response: { 201: json(receiveOrderResponseSchema), ...common, ...dup, ...rule422 },
    },
  }, async (req, reply) => {
    const parsed = parse(receiveOrderRequestSchema, req.body);
    const body = { ...parsed, lines: parsed.lines.map((l) => ({ ...l, units: l.units?.map(norm) })) };
    const { businessId, orderId } = req.params as { businessId: string; orderId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const order = await loadOrder(db, businessId, orderId);
      if (!order || order.archivedAt) throw notFound('Purchase order');
      await requireRight(db, businessId, 'units', 'create', 'Your role cannot add units.');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot change purchase orders.');
      await requireModule(db, businessId, 'units');
      if (order.status === 'cancelled') throw ruleError('order_cancelled', 'This order was cancelled.');
      if (order.status === 'received') throw ruleError('order_received', 'Everything on this order has already been received.');
      if (body.locationId) await checkLocation(db, businessId, body.locationId, 'locationId');

      // Ordered and already received, per model.
      const ordered = new Map<string, { quantity: number; received: number }>();
      for (const l of order.lines) {
        const o = ordered.get(l.product.id) ?? { quantity: 0, received: l.received };
        ordered.set(l.product.id, { quantity: o.quantity + Number(l.quantity), received: l.received });
      }
      const taking = new Map<string, number>();
      for (const [i, l] of body.lines.entries()) {
        const o = ordered.get(l.productId);
        if (!o) throw fieldError(`lines.${i}.productId`, 'Not on this order');
        if ((await checkProduct(db, businessId, l.productId, `lines.${i}.productId`)) !== 'unit') {
          throw ruleError('quantity_product', 'Only tracked models (like bajajs) can be received for now.', { productId: l.productId });
        }
        const qty = Number(l.quantity);
        if ((l.units?.length ?? 0) > qty) throw fieldError(`lines.${i}.units`, 'More numbers than the quantity');
        const total = (taking.get(l.productId) ?? 0) + qty;
        if (o.received + total > o.quantity) {
          throw ruleError('over_received', 'That is more than was ordered.', {
            productId: l.productId, ordered: o.quantity, received: o.received, receiving: total,
          });
        }
        taking.set(l.productId, total);
      }
      const all = body.lines.flatMap((l) => l.units ?? []);
      // Line numbers in errors count across the whole receipt, in the order sent.
      await checkSerials(db, businessId, all, 'units.');

      const ids: string[] = [];
      for (const l of body.lines) {
        const numbers: UnitNumbers[] = [...(l.units ?? [])];
        while (numbers.length < Number(l.quantity)) numbers.push({});
        ids.push(...await insertUnits(db, businessId, {
          productId: l.productId, status: 'in_stock', locationId: body.locationId ?? null,
          recordId: order.shipment?.id ?? null, purchaseOrderId: orderId, movedOn: body.receivedOn ?? null,
        }, numbers, me));
      }
      for (const id of ids) {
        await recordActivity(db, { businessId, recordType: 'unit', recordId: id, actorId: me, action: 'created', summary: order.code });
      }

      const complete = [...ordered.entries()].every(([p, o]) => o.received + (taking.get(p) ?? 0) >= o.quantity);
      if (complete) {
        await db.query(`update purchase_order set status = 'received', updated_by = $2 where id = $1`, [orderId, me]);
        if (order.shipment && order.shipment.status === 'active') {
          await db.query(`update pipeline_record set status = 'done', updated_by = $2 where id = $1`, [order.shipment.id, me]);
        }
      }
      await recordActivity(db, {
        businessId, recordType: 'purchase_order', recordId: orderId, actorId: me, action: complete ? 'received' : 'partly_received',
        summary: String(ids.length),
      });
      if (order.shipment) {
        await recordActivity(db, {
          businessId, recordType: 'pipeline_record', recordId: order.shipment.id, actorId: me, action: 'units_received', summary: String(ids.length),
        });
      }
      return { order: (await loadOrder(db, businessId, orderId))!, units: await loadSummaries(db, businessId, ids), shipmentId: order.shipment?.id };
    });
    if (result.shipmentId) hub?.changed(`pipeline_record:${result.shipmentId}`, { userId: me });
    return reply.code(201).send({ order: result.order, units: result.units });
  });
}
