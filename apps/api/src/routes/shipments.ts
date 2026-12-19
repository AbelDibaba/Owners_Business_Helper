// Purchase orders, shipments (pipeline records) and stage entries (PRD EV steps 1 and 3, PIP-1,
// CNF-1, CNF-2; API_Documentation.md §7 "Pipelines" records and stage-events, §8 "purchase-orders";
// Database_Design.md `purchase_order`, `purchase_order_line`, `pipeline_record`, `stage_event`).
// Agreed on Day 17:
//   * the Pipelines module's rights: pipelines.create adds orders and shipments, pipelines.edit
//     changes them and records stages (or an outside party's grant on that shipment);
//   * an order may start one shipment in a pipeline the person picks; the shipment is saved first
//     and the order points back to it (the link is checked at the end of the transaction);
//   * stages may be skipped or recorded out of order (skipped ones come back as a warning); the
//     current stage is the furthest one reached, and reaching the final stage marks it done;
//   * a stage that already has an entry answers 409 STAGE_ALREADY_RECORDED with that entry; the
//     confirm / correct / cancel actions come on Day 18.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  SOURCING_TYPE_LIST,
  changePipelineRequestSchema,
  correctStageRequestSchema,
  createPurchaseOrderRequestSchema,
  createShipmentRequestSchema,
  listOf,
  purchaseOrderListQuerySchema,
  purchaseOrderSchema,
  recordStageRequestSchema,
  recordStageResponseSchema,
  shipmentListQuerySchema,
  shipmentSchema,
  shipmentSummarySchema,
  stageEventSchema,
  updatePurchaseOrderRequestSchema,
  updateShipmentRequestSchema,
  type PurchaseOrder,
  type Shipment,
  type ShipmentSummary,
  type StageEvent,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { OUTSIDE_CONTACT, recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import {
  UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, page, requireModule, updateVersioned, type Db,
} from './common.ts';
import { requireRight } from './products.ts';
import type { LiveHub } from '../live.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;
const ACTIVE = `('recorded', 'pending_confirmation', 'confirmed')`;

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });
const ruleError = (rule: string, message: string) => new HttpError(422, 'BUSINESS_RULE', message, { rule });

export async function checkContact(db: Db, businessId: string, contactId: string, path: string) {
  const { rowCount } = await db.query(
    `select 1 from contact where id = $1 and (business_id = $2 or business_id is null) and archived_at is null`, [contactId, businessId]);
  if (!rowCount) throw fieldError(path, 'Contact not found');
}

// ---------------------------------------------------------------- shipments

const SHIPMENT_SELECT = `
  select r.id, r.business_id, r.code, r.title, r.status, r.version, r.created_at, r.updated_at, r.archived_at,
         r.pipeline_def_id, d.name as pipeline_name, d.record_label,
         r.current_stage_id, s.name as stage_name, (r.current_stage_since at time zone 'Africa/Addis_Ababa')::date::text as stage_since,
         r.contact_id, c.name as contact_name, r.purchase_order_id, o.code as order_code
  from pipeline_record r
  join pipeline_def d on d.id = r.pipeline_def_id
  left join pipeline_stage s on s.id = r.current_stage_id
  left join contact c on c.id = r.contact_id
  left join purchase_order o on o.id = r.purchase_order_id`;

const toSummary = (r: any): ShipmentSummary => ({
  id: r.id,
  businessId: r.business_id,
  code: r.code,
  title: r.title,
  pipeline: { id: r.pipeline_def_id, name: r.pipeline_name, recordLabel: r.record_label },
  currentStage: r.current_stage_id ? { id: r.current_stage_id, name: r.stage_name } : null,
  currentStageSince: r.stage_since,
  status: r.status,
  contact: r.contact_id ? { id: r.contact_id, name: r.contact_name } : null,
  purchaseOrder: r.purchase_order_id ? { id: r.purchase_order_id, code: r.order_code } : null,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

const EVENT_SELECT = `
  select e.id, e.stage_id, s.name as stage_name, e.occurred_on::text as occurred_on, e.note, e.status, e.entered_by,
         p.full_name as entered_by_name, e.source_type, e.source_contact_id, c.name as source_contact_name, e.created_at,
         e.confirmed_by, cp.full_name as confirmed_by_name, e.corrects_event_id
  from stage_event e
  join pipeline_stage s on s.id = e.stage_id
  left join profile p on p.id = e.entered_by
  left join profile cp on cp.id = e.confirmed_by
  left join contact c on c.id = e.source_contact_id`;

const toEvent = (r: any): StageEvent => ({
  id: r.id,
  stageId: r.stage_id,
  stageName: r.stage_name,
  occurredOn: r.occurred_on,
  note: r.note,
  status: r.status,
  enteredBy: r.entered_by ? { id: r.entered_by, name: r.entered_by_name } : null,
  source: { type: r.source_type, contact: r.source_contact_id ? { id: r.source_contact_id, name: r.source_contact_name } : null },
  confirmedBy: r.confirmed_by ? { id: r.confirmed_by, name: r.confirmed_by_name } : null,
  correctsEventId: r.corrects_event_id,
  createdAt: iso(r.created_at)!,
});

async function loadSummary(db: Db, businessId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${SHIPMENT_SELECT} where r.id = $1 and r.business_id = $2`, [id, businessId]);
  return rows[0] ? toSummary(rows[0]) : null;
}

export async function loadShipment(db: Db, businessId: string, id: string): Promise<Shipment | null> {
  const summary = await loadSummary(db, businessId, id);
  if (!summary) return null;
  const { rows: stages } = await db.query(
    // The pipeline's active stages, plus archived ones this shipment reached (history keeps them).
    `select s.id, s.name, s.sort_order, s.is_optional, s.is_final, s.archived_at is not null as archived
     from pipeline_stage s
     where s.pipeline_def_id = $1
       and (s.archived_at is null or exists (select 1 from stage_event e where e.stage_id = s.id and e.pipeline_record_id = $2))
     order by s.sort_order, s.created_at`, [summary.pipeline.id, id]);
  const { rows: events } = await db.query(`${EVENT_SELECT} where e.pipeline_record_id = $1 order by e.created_at desc`, [id]);
  return {
    ...summary,
    stages: stages.map((s) => ({ id: s.id, name: s.name, sortOrder: s.sort_order, isOptional: s.is_optional, isFinal: s.is_final, archived: s.archived })),
    events: events.map(toEvent),
  };
}

/** An active pipeline of the business, or 400 on `field`. */
async function activePipeline(db: Db, businessId: string, pipelineId: string, field: string) {
  const { rows } = await db.query(
    `select id, name, code_prefix from pipeline_def where id = $1 and business_id = $2 and archived_at is null`, [pipelineId, businessId]);
  if (!rows[0]) throw fieldError(field, 'Pipeline not found');
  return rows[0] as { id: string; name: string; code_prefix: string | null };
}

/** Inserts a shipment with its next code (SH-012) and its "created" step. */
async function insertShipment(
  db: Db,
  s: { id: string; businessId: string; pipelineId: string; title?: string | null; contactId?: string | null; purchaseOrderId?: string | null; me: string },
) {
  const pipeline = await activePipeline(db, s.businessId, s.pipelineId, 'pipelineId');
  if (s.contactId) await checkContact(db, s.businessId, s.contactId, 'contactId');
  const { rows: [r] } = await db.query(
    `insert into pipeline_record (id, business_id, pipeline_def_id, code, title, contact_id, purchase_order_id, created_by, updated_by)
     values ($1, $2, $3, private.next_code($2, $4), $5, $6, $7, $8, $8)
     returning code`,
    [s.id, s.businessId, s.pipelineId, pipeline.code_prefix ?? 'REC', s.title || null, s.contactId ?? null, s.purchaseOrderId ?? null, s.me]);
  await recordActivity(db, {
    businessId: s.businessId, recordType: 'pipeline_record', recordId: s.id, actorId: s.me, action: 'created',
    summary: `${r.code} · ${pipeline.name}`,
  });
}

/** Moves the shipment to the furthest stage that has an entry; the final stage marks it done (agreed on Day 17). */
async function refreshCurrentStage(db: Db, recordId: string, me: string) {
  await db.query(
    `update pipeline_record r
     set current_stage_id = f.stage_id,
         current_stage_since = case when f.stage_id is distinct from r.current_stage_id or r.current_stage_since is null
                                    then coalesce(f.occurred_on::timestamp at time zone 'Africa/Addis_Ababa', now())
                                    else r.current_stage_since end,
         status = case when r.status = 'cancelled' then 'cancelled' when coalesce(f.is_final, false) then 'done'
                       -- received into stock (Day 19): stays done
                       when exists (select 1 from purchase_order o where o.id = r.purchase_order_id and o.status = 'received') then 'done'
                       else 'active' end,
         updated_by = $2
     from (select (select e.stage_id from stage_event e join pipeline_stage s on s.id = e.stage_id
                   -- only stages of the pipeline it is in now (entries from before a pipeline change stay in history)
                   where e.pipeline_record_id = $1 and e.status in ${ACTIVE}
                     and s.pipeline_def_id = (select pipeline_def_id from pipeline_record where id = $1)
                   order by s.sort_order desc, e.created_at desc limit 1) as stage_id) x
     left join lateral (
       select x.stage_id, s.is_final,
              (select e.occurred_on from stage_event e where e.pipeline_record_id = $1 and e.stage_id = x.stage_id
                 and e.status in ${ACTIVE} limit 1) as occurred_on
       from pipeline_stage s where s.id = x.stage_id) f on true
     where r.id = $1`, [recordId, me]);
}

/**
 * ACT-3 (agreed on Day 20): a stage entered by an outside party or a staff member leaves a notice for
 * the owner ("Kidus Clearing recorded At Modjo on SH-012"). Stored now; shown and sent in Week 5.
 */
async function tellOwner(db: Db, n: { businessId: string; activityId: string; me: string; what: string; stage: string; code: string | null }) {
  const { rows: [r] } = await db.query(
    `select (select a.owner_user_id from business b join account a on a.id = b.account_id where b.id = $1) as owner_id,
            coalesce((select c.name from contact c where c.id = ${OUTSIDE_CONTACT('$1', '$2')}),
                     (select full_name from profile where id = $2)) as who`, [n.businessId, n.me]);
  if (!r?.owner_id || r.owner_id === n.me) return;
  // Day 23: the owner hears about it as a follower (unless they chose not to); this only words it better.
  await db.query(`select private.retitle_notification($1, $2, $3)`,
    [r.owner_id, n.activityId, `${r.who ?? 'Someone'} ${n.what} ${n.stage} on ${n.code ?? 'a shipment'}`]);
}

// ---------------------------------------------------------------- purchase orders

const ORDER_SELECT = `
  select o.id, o.business_id, o.code, o.supplier_contact_id, c.name as supplier_name, o.sourcing_type, o.order_date::text as order_date,
         o.currency, o.total::text as total, o.payment_method, o.status, o.created_by, p.full_name as created_by_name,
         o.created_at, o.updated_at, o.version, o.archived_at,
         o.pipeline_record_id, r.code as shipment_code, r.status as shipment_status, s.name as shipment_stage
  from purchase_order o
  left join contact c on c.id = o.supplier_contact_id
  left join profile p on p.id = o.created_by
  left join pipeline_record r on r.id = o.pipeline_record_id
  left join pipeline_stage s on s.id = r.current_stage_id`;

async function loadLines(db: Db, orderIds: string[]) {
  const { rows } = await db.query(
    `select l.id, l.purchase_order_id, l.product_id, pr.name as product_name, trim_scale(l.quantity)::text as quantity,
            l.unit_price::text as unit_price, round(l.quantity * l.unit_price, 2)::text as line_total,
            (select count(*)::int from unit u where u.purchase_order_id = l.purchase_order_id and u.product_id = l.product_id
               and u.archived_at is null) as received
     from purchase_order_line l left join product pr on pr.id = l.product_id
     where l.purchase_order_id = any($1) and l.archived_at is null
     order by l.sort_order, l.created_at`, [orderIds]);
  const by = new Map<string, PurchaseOrder['lines']>();
  for (const r of rows) {
    by.set(r.purchase_order_id, [...(by.get(r.purchase_order_id) ?? []), {
      id: r.id, product: { id: r.product_id, name: r.product_name }, quantity: r.quantity, unitPrice: r.unit_price, lineTotal: r.line_total, received: r.received,
    }]);
  }
  return by;
}

const toOrder = (r: any, lines: PurchaseOrder['lines']): PurchaseOrder => ({
  id: r.id,
  businessId: r.business_id,
  code: r.code,
  supplier: r.supplier_contact_id ? { id: r.supplier_contact_id, name: r.supplier_name } : null,
  sourcingType: r.sourcing_type,
  orderDate: r.order_date,
  currency: r.currency,
  total: r.total,
  paymentMethod: r.payment_method,
  status: r.status,
  lines,
  shipment: r.pipeline_record_id
    ? { id: r.pipeline_record_id, code: r.shipment_code, currentStage: r.shipment_stage, status: r.shipment_status }
    : null,
  createdBy: r.created_by ? { id: r.created_by, name: r.created_by_name } : null,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

export async function loadOrder(db: Db, businessId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${ORDER_SELECT} where o.id = $1 and o.business_id = $2`, [id, businessId]);
  if (!rows[0]) return null;
  return toOrder(rows[0], (await loadLines(db, [id])).get(id) ?? []);
}

type LineInput = { productId: string; quantity: string; unitPrice?: string };

/**
 * Checks the models and fills missing prices from each model's default price (kept in Birr, so only on
 * a Birr order; 0 otherwise); returns the lines and their total.
 */
async function prepareLines(db: Db, businessId: string, lines: LineInput[], currency: string) {
  if (!lines.length) return { lines: [] as Required<LineInput>[], total: '0' };
  const { rows } = await db.query(
    `select id, default_price::text as price from product where id = any($1) and business_id = $2 and archived_at is null`,
    [lines.map((l) => l.productId), businessId]);
  const price = new Map(rows.map((r) => [r.id as string, (r.price as string | null) ?? '0']));
  const out = lines.map((l, i) => {
    if (!price.has(l.productId)) throw fieldError(`lines.${i}.productId`, 'Model not found');
    return { productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice ?? (currency === 'ETB' ? price.get(l.productId)! : '0') };
  });
  const { rows: [t] } = await db.query(
    `select coalesce(sum(round(q::numeric * p::numeric, 2)), 0)::text as total from unnest($1::text[], $2::text[]) as x (q, p)`,
    [out.map((l) => l.quantity), out.map((l) => l.unitPrice)]);
  return { lines: out, total: t.total as string };
}

async function insertLines(db: Db, orderId: string, lines: Required<LineInput>[], me: string) {
  for (const [i, l] of lines.entries()) {
    await db.query(
      `insert into purchase_order_line (id, purchase_order_id, product_id, quantity, unit_price, sort_order, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [uuidv7(), orderId, l.productId, l.quantity, l.unitPrice, i + 1, me]);
  }
}

async function checkSourcingType(db: Db, businessId: string, value: string) {
  const { rowCount } = await db.query(
    `select 1 from list_option where business_id = $1 and list_key = '${SOURCING_TYPE_LIST}' and value = $2
       and is_active and archived_at is null`, [businessId, value]);
  if (!rowCount) throw fieldError('sourcingType', 'Not one of the sourcing types');
}

// ---------------------------------------------------------------- routes

export function shipmentRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>; hub?: LiveHub },
) {
  const { apiPool, requireUser, hub } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  /** After a saved change to a record, tells everyone who has it open to reload (Day 18, live). */
  const told = <T>(recordId: string, userId: string, result: T) => {
    hub?.changed(`pipeline_record:${recordId}`, { userId });
    return result;
  };
  const pre = { preHandler: requireUser };
  const orderTags = ['Purchase orders'];
  const recordTags = ['Pipeline records'];
  const stageConflict = {
    409: errorReply('STAGE_ALREADY_RECORDED: the stage already has an entry; details.existing holds it, details.actions the next steps'),
  };

  // ---------------------------------------------------------------- purchase orders

  v1.get('/businesses/:businessId/purchase-orders', {
    ...pre,
    schema: {
      tags: orderTags, summary: 'Purchase orders, newest first', description: 'Filters `status`, `supplierId`, `sourcingType`.',
      params: businessParams, querystring: json(purchaseOrderListQuerySchema, 'input'), response: { 200: json(listOf(purchaseOrderSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(purchaseOrderListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${ORDER_SELECT}
         where o.business_id = $1 and o.archived_at is null and ($2::text is null or o.status = $2)
           and ($3::uuid is null or o.supplier_contact_id = $3) and ($4::text is null or o.sourcing_type = $4)
         order by o.order_date desc nulls last, o.created_at desc limit $5 offset $6`,
        [businessId, q.status ?? null, q.supplierId ?? null, q.sourcingType ?? null, pg_.limit + 1, pg_.offset]);
      const lines = await loadLines(db, rows.map((r) => r.id));
      return pg_.result(rows.map((r) => toOrder(r, lines.get(r.id) ?? [])));
    });
  });

  v1.post('/businesses/:businessId/purchase-orders', {
    ...pre,
    schema: {
      tags: orderTags, summary: 'Add a purchase order (pipelines.create)',
      description: 'Code PO-001. `total` is worked out from the lines; a line without `unitPrice` takes the model\'s default price on a Birr order (0 otherwise). ' +
        '`pipelineId` starts a shipment for the order in that pipeline.',
      params: businessParams, body: json(createPurchaseOrderRequestSchema),
      response: { 200: json(purchaseOrderSchema), 201: json(purchaseOrderSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createPurchaseOrderRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      if (body.id) {
        const existing = await loadOrder(db, businessId, body.id);
        if (existing) return { status: 200, order: existing };
      }
      await requireRight(db, businessId, 'pipelines', 'create', 'Your role cannot add purchase orders.');
      await requireModule(db, businessId, 'pipelines');
      if (body.supplierId) await checkContact(db, businessId, body.supplierId, 'supplierId');
      if (body.sourcingType) await checkSourcingType(db, businessId, body.sourcingType);
      const { lines, total } = await prepareLines(db, businessId, body.lines ?? [], body.currency ?? 'ETB');
      const id = body.id ?? uuidv7();
      const shipmentId = body.pipelineId ? body.shipmentId ?? uuidv7() : null;
      // The shipment first (its link to the order is checked at commit), then the order pointing back.
      if (body.pipelineId) await insertShipment(db, { id: shipmentId!, businessId, pipelineId: body.pipelineId, purchaseOrderId: id, me });
      const { rows: [o] } = await db.query(
        `insert into purchase_order (id, business_id, code, supplier_contact_id, sourcing_type, pipeline_record_id, order_date, currency,
                                     total, payment_method, created_by, updated_by)
         values ($1, $2, private.next_code($2, 'PO'), $3, $4, $5, coalesce($6::date, ${TODAY}), $7, $8, $9, $10, $10)
         returning code`,
        [id, businessId, body.supplierId ?? null, body.sourcingType ?? null, shipmentId, body.orderDate ?? null, body.currency ?? 'ETB',
         total, body.paymentMethod ?? null, me]);
      await insertLines(db, id, lines, me);
      await recordActivity(db, { businessId, recordType: 'purchase_order', recordId: id, actorId: me, action: 'created', summary: o.code });
      return { status: 201, order: (await loadOrder(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.order);
  });

  v1.get('/businesses/:businessId/purchase-orders/:orderId', {
    ...pre,
    schema: { tags: orderTags, summary: 'One purchase order with its lines', params: childParams('orderId'), response: { 200: json(purchaseOrderSchema), ...common } },
  }, async (req) => {
    const { businessId, orderId } = req.params as { businessId: string; orderId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const order = await loadOrder(db, businessId, orderId);
      if (!order) throw notFound('Purchase order');
      return order;
    });
  });

  v1.patch('/businesses/:businessId/purchase-orders/:orderId', {
    ...pre,
    schema: {
      tags: orderTags, summary: 'Change a purchase order (pipelines.edit)',
      description: '`lines` replaces every line (old ones are archived). `status`: `open` or `cancelled`; a received order keeps its status.',
      params: childParams('orderId'), body: json(updatePurchaseOrderRequestSchema), response: { 200: json(purchaseOrderSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updatePurchaseOrderRequestSchema, req.body);
    const { businessId, orderId } = req.params as { businessId: string; orderId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadOrder(db, businessId, orderId);
      if (!current || current.archivedAt) throw notFound('Purchase order');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot change purchase orders.');
      await requireModule(db, businessId, 'pipelines');
      if (body.status && current.status === 'received') throw ruleError('order_received', 'This order has been received.');
      if (body.supplierId) await checkContact(db, businessId, body.supplierId, 'supplierId');
      if (body.sourcingType && body.sourcingType !== current.sourcingType) await checkSourcingType(db, businessId, body.sourcingType);
      const sets: Record<string, unknown> = {};
      if (body.supplierId !== undefined) sets.supplier_contact_id = body.supplierId;
      if (body.sourcingType !== undefined) sets.sourcing_type = body.sourcingType;
      if (body.orderDate !== undefined) sets.order_date = body.orderDate;
      if (body.currency !== undefined) sets.currency = body.currency;
      if (body.paymentMethod !== undefined) sets.payment_method = body.paymentMethod;
      if (body.status !== undefined) sets.status = body.status;
      const prepared = body.lines ? await prepareLines(db, businessId, body.lines, body.currency ?? current.currency) : null;
      if (prepared) sets.total = prepared.total;
      await updateVersioned(db, {
        table: 'purchase_order', where: { id: orderId }, version: body.version, userId: me, what: 'Purchase order', sets,
        load: () => loadOrder(db, businessId, orderId),
      });
      if (prepared) {
        await db.query(
          `update purchase_order_line set archived_at = now(), updated_by = $2 where purchase_order_id = $1 and archived_at is null`, [orderId, me]);
        await insertLines(db, orderId, prepared.lines, me);
      }
      const action = body.status === 'cancelled' && current.status !== 'cancelled' ? 'cancelled'
        : body.status === 'open' && current.status === 'cancelled' ? 'reopened' : 'edited';
      await recordActivity(db, { businessId, recordType: 'purchase_order', recordId: orderId, actorId: me, action });
      return (await loadOrder(db, businessId, orderId))!;
    });
  });

  v1.delete('/businesses/:businessId/purchase-orders/:orderId', {
    ...pre,
    schema: {
      tags: orderTags, summary: 'Archive a purchase order (pipelines.edit)', description: 'Kept in history; its shipment stays.',
      params: childParams('orderId'), response: { 200: json(purchaseOrderSchema), ...common },
    },
  }, async (req) => {
    const { businessId, orderId } = req.params as { businessId: string; orderId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadOrder(db, businessId, orderId);
      if (!current || current.archivedAt) throw notFound('Purchase order');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot archive purchase orders.');
      await db.query(`update purchase_order set archived_at = now(), updated_by = $2 where id = $1`, [orderId, me]);
      await recordActivity(db, { businessId, recordType: 'purchase_order', recordId: orderId, actorId: me, action: 'archived' });
      return (await loadOrder(db, businessId, orderId))!;
    });
  });

  // ---------------------------------------------------------------- shipments (pipeline records)

  v1.get('/businesses/:businessId/records', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Pipeline records (shipments), newest first', description: 'Filters `pipelineId`, `stageId`, `status`, `q` (code or title).',
      params: businessParams, querystring: json(shipmentListQuerySchema, 'input'), response: { 200: json(listOf(shipmentSummarySchema)), ...common },
    },
  }, async (req) => {
    const q = parse(shipmentListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${SHIPMENT_SELECT}
         where r.business_id = $1 and r.archived_at is null and ($2::uuid is null or r.pipeline_def_id = $2)
           and ($3::uuid is null or r.current_stage_id = $3) and ($4::text is null or r.status = $4)
           and ($5::text is null or r.code ilike '%' || $5 || '%' or r.title ilike '%' || $5 || '%')
         order by r.created_at desc, r.id desc limit $6 offset $7`,
        [businessId, q.pipelineId ?? null, q.stageId ?? null, q.status ?? null, q.q || null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toSummary));
    });
  });

  v1.post('/businesses/:businessId/records', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Add a pipeline record, e.g. a shipment (pipelines.create)',
      description: 'Its code comes from the pipeline\'s code prefix (SH-012).',
      params: businessParams, body: json(createShipmentRequestSchema), response: { 200: json(shipmentSchema), 201: json(shipmentSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createShipmentRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      if (body.id) {
        const existing = await loadShipment(db, businessId, body.id);
        if (existing) return { status: 200, shipment: existing };
      }
      await requireRight(db, businessId, 'pipelines', 'create', 'Your role cannot add shipments.');
      await requireModule(db, businessId, 'pipelines');
      const id = body.id ?? uuidv7();
      await insertShipment(db, { id, businessId, pipelineId: body.pipelineId, title: body.title, contactId: body.contactId, me });
      return { status: 201, shipment: (await loadShipment(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.shipment);
  });

  v1.get('/businesses/:businessId/records/:recordId', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'One pipeline record with its stages and stage history',
      description: 'Notes, files and the activity feed come from `/notes`, `/documents` and `/activity` with `recordType=pipeline_record`.',
      params: childParams('recordId'), response: { 200: json(shipmentSchema), ...common },
    },
  }, async (req) => {
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    return run(req, async (db) => {
      if (!UUID.test(businessId)) throw notFound('Business');
      const shipment = await loadShipment(db, businessId, recordId);   // members, or an outside party's grant
      if (!shipment) throw notFound('Record');
      return shipment;
    });
  });

  v1.patch('/businesses/:businessId/records/:recordId', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Change a pipeline record (pipelines.edit)',
      description: '`title`, `contactId`; `status` `cancelled` or back to `active` (done comes from reaching the final stage).',
      params: childParams('recordId'), body: json(updateShipmentRequestSchema), response: { 200: json(shipmentSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateShipmentRequestSchema, req.body);
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    const me = req.userId!;
    return told(recordId, me, await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadSummary(db, businessId, recordId);
      if (!current || current.archivedAt) throw notFound('Record');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot change shipments.');
      await requireModule(db, businessId, 'pipelines');
      if (body.contactId) await checkContact(db, businessId, body.contactId, 'contactId');
      const sets: Record<string, unknown> = {};
      if (body.title !== undefined) sets.title = body.title || null;
      if (body.contactId !== undefined) sets.contact_id = body.contactId;
      if (body.status !== undefined) sets.status = body.status;
      await updateVersioned(db, {
        table: 'pipeline_record', where: { id: recordId }, version: body.version, userId: me, what: 'Record', sets,
        load: () => loadShipment(db, businessId, recordId),
      });
      // Back to active: done again if the final stage was already reached.
      if (body.status === 'active' && current.status === 'cancelled') await refreshCurrentStage(db, recordId, me);
      const action = body.status === 'cancelled' && current.status !== 'cancelled' ? 'cancelled'
        : body.status === 'active' && current.status === 'cancelled' ? 'reopened' : 'edited';
      await recordActivity(db, { businessId, recordType: 'pipeline_record', recordId, actorId: me, action });
      return (await loadShipment(db, businessId, recordId))!;
    }));
  });

  v1.delete('/businesses/:businessId/records/:recordId', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Archive a pipeline record (pipelines.edit)', description: 'Kept in history with its stage entries.',
      params: childParams('recordId'), response: { 200: json(shipmentSchema), ...common },
    },
  }, async (req) => {
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    const me = req.userId!;
    return told(recordId, me, await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadSummary(db, businessId, recordId);
      if (!current || current.archivedAt) throw notFound('Record');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot archive shipments.');
      await db.query(`update pipeline_record set archived_at = now(), updated_by = $2 where id = $1`, [recordId, me]);
      await recordActivity(db, { businessId, recordType: 'pipeline_record', recordId, actorId: me, action: 'archived' });
      return (await loadShipment(db, businessId, recordId))!;
    }));
  });

  // ---------------------------------------------------------------- stage entries

  v1.get('/businesses/:businessId/records/:recordId/stage-events', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Stage history of a record, newest first', params: childParams('recordId'),
      response: { 200: json(listOf(stageEventSchema)), ...common },
    },
  }, async (req) => {
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    return run(req, async (db) => {
      if (!UUID.test(businessId)) throw notFound('Business');
      const shipment = await loadShipment(db, businessId, recordId);
      if (!shipment) throw notFound('Record');
      return { data: shipment.events, nextCursor: null };
    });
  });

  v1.post('/businesses/:businessId/records/:recordId/stage-events', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Record that a stage was reached (pipelines.edit, or a grant on the record)',
      description: 'Stages may be skipped or recorded out of order: `skippedStages` is a warning, never an error. A stage that ' +
        'already has an entry answers 409 STAGE_ALREADY_RECORDED with `details.existing` and `details.actions`. ' +
        '`source.contactId` names the outside party who gave the news by phone.',
      params: childParams('recordId'), body: json(recordStageRequestSchema),
      response: { 200: json(recordStageResponseSchema), 201: json(recordStageResponseSchema), ...common, ...stageConflict },
    },
  }, async (req, reply) => {
    const body = parse(recordStageRequestSchema, req.body);
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      if (!UUID.test(businessId)) throw notFound('Business');
      const record = await loadSummary(db, businessId, recordId);
      if (!record || record.archivedAt) throw notFound('Record');

      const respond = async (status: number, eventId: string) => {
        const shipment = (await loadShipment(db, businessId, recordId))!;
        const event = shipment.events.find((e) => e.id === eventId)!;
        const at = shipment.stages.find((s) => s.id === event.stageId);
        const reached = new Set(shipment.events.filter((e) => ['recorded', 'pending_confirmation', 'confirmed'].includes(e.status)).map((e) => e.stageId));
        const skippedStages = shipment.stages
          .filter((s) => at && !s.archived && s.sortOrder < at.sortOrder && !s.isOptional && !reached.has(s.id))
          .map((s) => ({ id: s.id, name: s.name }));
        return {
          status,
          body: {
            ...event,
            record: { id: shipment.id, code: shipment.code, currentStage: shipment.currentStage?.name ?? null, status: shipment.status, version: shipment.version },
            skippedStages,
          },
        };
      };

      if (body.id) {
        const { rowCount } = await db.query(`select 1 from stage_event where id = $1 and pipeline_record_id = $2`, [body.id, recordId]);
        if (rowCount) return respond(200, body.id);
      }
      const { rows: [may] } = await db.query(
        `select private.can($1, 'pipelines', 'edit') or private.grant_allows('pipeline_record', $2, 'record_stage') as ok`, [businessId, recordId]);
      if (!may.ok) throw forbidden('Your role cannot record stages.');
      await requireModule(db, businessId, 'pipelines');
      if (record.status === 'cancelled') throw ruleError('record_cancelled', 'This record was cancelled.');
      const { rows: [stage] } = await db.query(
        `select id, name from pipeline_stage where id = $1 and pipeline_def_id = $2 and archived_at is null`, [body.stageId, record.pipeline.id]);
      if (!stage) throw fieldError('stageId', 'Not a stage of this pipeline');
      const contactId = body.source?.contactId ?? null;
      if (contactId) await checkContact(db, businessId, contactId, 'source.contactId');

      const id = body.id ?? uuidv7();
      try {
        await db.query('savepoint record_stage');
        await db.query(
          `insert into stage_event (id, pipeline_record_id, stage_id, occurred_on, note, entered_by, source_type, source_contact_id,
                                    created_by, updated_by)
           values ($1, $2, $3, coalesce($4::date, ${TODAY}), $5, $6,
                   case when $7::uuid is not null then 'outside_by_phone' when private.is_business_owner($8) then 'owner'
                        when ${OUTSIDE_CONTACT('$8', '$6')} is not null then 'outside_direct' else 'staff' end,
                   coalesce($7, ${OUTSIDE_CONTACT('$8', '$6')}), $6, $6)`,
          [id, recordId, stage.id, body.occurredOn ?? null, body.note || null, me, contactId, businessId]);
      } catch (err: any) {
        if (err.code !== '23505') throw err;
        // First save wins (CNF-2): show the entry already there.
        await db.query('rollback to savepoint record_stage');
        const { rows: [e] } = await db.query(
          `${EVENT_SELECT} where e.pipeline_record_id = $1 and e.stage_id = $2 and e.status in ${ACTIVE} limit 1`, [recordId, stage.id]);
        const existing = toEvent(e);
        const by = existing.source.contact?.name ?? existing.enteredBy?.name ?? 'someone';
        throw new HttpError(409, 'STAGE_ALREADY_RECORDED', `"${stage.name}" was already recorded by ${by} on ${existing.occurredOn}.`, {
          existing, actions: ['confirm', 'correct', 'cancel'],
        });
      }
      await refreshCurrentStage(db, recordId, me);
      const activityId = await recordActivity(db, {
        businessId, recordType: 'pipeline_record', recordId, actorId: me, action: 'stage_recorded',
        summary: body.note ? `${stage.name}\n${body.note}` : stage.name, sourceContactId: contactId,
      });
      await tellOwner(db, { businessId, activityId, me, what: 'recorded', stage: stage.name, code: record.code });
      return respond(201, id);
    });
    if (result.status === 201) told(recordId, me, null);
    return reply.code(result.status).send(result.body);
  });

  // ---------------------------------------------------------------- confirm, correct, cancel (Day 18)

  const eventParams = {
    type: 'object',
    properties: {
      businessId: { type: 'string', format: 'uuid' }, recordId: { type: 'string', format: 'uuid' }, eventId: { type: 'string', format: 'uuid' },
    },
  };
  type EventParams = { businessId: string; recordId: string; eventId: string };

  /** The entry, its record (visible, not archived) and whether the caller may act on it. */
  async function loadForAction(db: Db, p: EventParams, me: string) {
    if (!UUID.test(p.businessId) || !UUID.test(p.eventId)) throw notFound('Entry');
    const record = await loadSummary(db, p.businessId, p.recordId);
    if (!record || record.archivedAt) throw notFound('Record');
    const { rows: [e] } = await db.query(`${EVENT_SELECT} where e.id = $1 and e.pipeline_record_id = $2`, [p.eventId, p.recordId]);
    if (!e) throw notFound('Entry');
    const { rows: [r] } = await db.query(
      `select private.can($1, 'pipelines', 'edit') or private.grant_allows('pipeline_record', $2, 'record_stage') as may,
              private.is_business_owner($1) as owner`, [p.businessId, p.recordId]);
    if (!r.may) throw forbidden('Your role cannot change stage entries.');
    await requireModule(db, p.businessId, 'pipelines');
    const event = toEvent(e);
    return { record, event, owner: r.owner as boolean, mine: event.enteredBy?.id === me };
  }

  /** Changes the entry's status only if it is still active; otherwise someone else got there first. */
  async function setEventStatus(db: Db, p: EventParams, from: string[], sets: string, me: string) {
    const res = await db.query(
      `update stage_event set ${sets}, updated_by = $2 where id = $1 and status = any($3)`, [p.eventId, me, from]);
    if (res.rowCount === 0) {
      throw new HttpError(409, 'VERSION_CONFLICT', 'This entry was changed by someone else after you opened it.', {
        current: await loadShipment(db, p.businessId, p.recordId),
      });
    }
  }

  const notOpen = () => ruleError('entry_not_active', 'This entry was already corrected or cancelled.');

  v1.post('/businesses/:businessId/records/:recordId/stage-events/:eventId/confirm', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Confirm someone else\'s stage entry (pipelines.edit, or a grant on the record)',
      description: 'The entry becomes `confirmed` by you. Your own entries cannot be confirmed by you (422 own_entry).',
      params: eventParams, response: { 200: json(shipmentSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const p = req.params as EventParams;
    const me = req.userId!;
    return told(p.recordId, me, await run(req, async (db) => {
      const { event } = await loadForAction(db, p, me);
      if (event.enteredBy?.id === me) throw ruleError('own_entry', 'You cannot confirm your own entry.');
      if (event.status === 'confirmed') return (await loadShipment(db, p.businessId, p.recordId))!;
      if (event.status !== 'recorded' && event.status !== 'pending_confirmation') throw notOpen();
      await setEventStatus(db, p, ['recorded', 'pending_confirmation'],
        `status = 'confirmed', confirmed_by = $2, confirmed_at = now()`, me);
      await recordActivity(db, {
        businessId: p.businessId, recordType: 'pipeline_record', recordId: p.recordId, actorId: me, action: 'stage_confirmed', summary: event.stageName,
      });
      return (await loadShipment(db, p.businessId, p.recordId))!;
    }));
  });

  v1.post('/businesses/:businessId/records/:recordId/stage-events/:eventId/correct', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Correct a stage entry: a new entry replaces it (its author, or the owner)',
      description: 'The old entry becomes `corrected` and stays in history; the new one carries `occurredOn`, `note` and `source`.',
      params: eventParams, body: json(correctStageRequestSchema), response: { 201: json(shipmentSchema), ...common, ...conflict },
    },
  }, async (req, reply) => {
    const body = parse(correctStageRequestSchema, req.body);
    const p = req.params as EventParams;
    const me = req.userId!;
    const shipment = await run(req, async (db) => {
      const { record, event, owner, mine } = await loadForAction(db, p, me);
      if (!owner && !mine) throw forbidden('Only the person who made this entry, or the owner, can correct it.');
      if (!['recorded', 'pending_confirmation', 'confirmed'].includes(event.status)) throw notOpen();
      const contactId = body.source?.contactId ?? null;
      if (contactId) await checkContact(db, p.businessId, contactId, 'source.contactId');
      await setEventStatus(db, p, ['recorded', 'pending_confirmation', 'confirmed'], `status = 'corrected'`, me);
      await db.query(
        `insert into stage_event (id, pipeline_record_id, stage_id, occurred_on, note, entered_by, source_type, source_contact_id,
                                  corrects_event_id, created_by, updated_by)
         values ($1, $2, $3, coalesce($4::date, ${TODAY}), $5, $6,
                 case when $7::uuid is not null then 'outside_by_phone' when private.is_business_owner($8) then 'owner'
                      when ${OUTSIDE_CONTACT('$8', '$6')} is not null then 'outside_direct' else 'staff' end,
                 coalesce($7, ${OUTSIDE_CONTACT('$8', '$6')}), $9, $6, $6)`,
        [body.id ?? uuidv7(), p.recordId, event.stageId, body.occurredOn ?? null, body.note || null, me, contactId, p.businessId, p.eventId]);
      await refreshCurrentStage(db, p.recordId, me);
      const activityId = await recordActivity(db, {
        businessId: p.businessId, recordType: 'pipeline_record', recordId: p.recordId, actorId: me, action: 'stage_corrected',
        summary: body.note ? `${event.stageName}\n${body.note}` : event.stageName, sourceContactId: contactId,
      });
      await tellOwner(db, { businessId: p.businessId, activityId, me, what: 'corrected', stage: event.stageName, code: record.code });
      return (await loadShipment(db, p.businessId, p.recordId))!;
    });
    told(p.recordId, me, null);
    return reply.code(201).send(shipment);
  });

  v1.post('/businesses/:businessId/records/:recordId/stage-events/:eventId/cancel', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Cancel a wrong stage entry (its author, or the owner)',
      description: 'The entry becomes `cancelled` and stays in history; the current stage is worked out again.',
      params: eventParams, response: { 200: json(shipmentSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const p = req.params as EventParams;
    const me = req.userId!;
    return told(p.recordId, me, await run(req, async (db) => {
      const { event, owner, mine } = await loadForAction(db, p, me);
      if (!owner && !mine) throw forbidden('Only the person who made this entry, or the owner, can cancel it.');
      if (!['recorded', 'pending_confirmation', 'confirmed'].includes(event.status)) throw notOpen();
      await setEventStatus(db, p, ['recorded', 'pending_confirmation', 'confirmed'], `status = 'cancelled'`, me);
      await refreshCurrentStage(db, p.recordId, me);
      await recordActivity(db, {
        businessId: p.businessId, recordType: 'pipeline_record', recordId: p.recordId, actorId: me, action: 'stage_cancelled', summary: event.stageName,
      });
      return (await loadShipment(db, p.businessId, p.recordId))!;
    }));
  });

  v1.post('/businesses/:businessId/records/:recordId/change-pipeline', {
    ...pre,
    schema: {
      tags: recordTags, summary: 'Move a record to another pipeline (pipelines.edit)',
      description: 'It keeps its code; entries from the old pipeline stay in its history, and its current stage starts again in the new one.',
      params: childParams('recordId'), body: json(changePipelineRequestSchema), response: { 200: json(shipmentSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(changePipelineRequestSchema, req.body);
    const { businessId, recordId } = req.params as { businessId: string; recordId: string };
    const me = req.userId!;
    return told(recordId, me, await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const current = await loadSummary(db, businessId, recordId);
      if (!current || current.archivedAt) throw notFound('Record');
      await requireRight(db, businessId, 'pipelines', 'edit', 'Your role cannot move shipments.');
      await requireModule(db, businessId, 'pipelines');
      const target = await activePipeline(db, businessId, body.pipelineId, 'pipelineId');
      if (target.id === current.pipeline.id) return (await loadShipment(db, businessId, recordId))!;
      await updateVersioned(db, {
        table: 'pipeline_record', where: { id: recordId }, version: body.version, userId: me, what: 'Record',
        sets: { pipeline_def_id: target.id, current_stage_id: null, current_stage_since: null },
        load: () => loadShipment(db, businessId, recordId),
      });
      await refreshCurrentStage(db, recordId, me);
      await recordActivity(db, {
        businessId, recordType: 'pipeline_record', recordId, actorId: me, action: 'pipeline_changed',
        summary: `${current.pipeline.name} → ${target.name}`,
      });
      return (await loadShipment(db, businessId, recordId))!;
    }));
  });
}
