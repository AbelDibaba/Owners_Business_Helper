import { z } from 'zod';
import { amountString } from './escalations.ts';

// Bajaj models (products), purchase orders, shipments (pipeline records) and stage entries
// (PRD EV steps 1 and 3, PIP-1, CNF-1, CNF-2; API_Documentation.md §7 and §8; Database_Design.md
// `product`, `purchase_order`, `purchase_order_line`, `pipeline_record`, `stage_event`). Agreed on
// Day 17: models follow the Units module's rights, orders and shipments the Pipelines module's; an
// order may start one shipment in a pipeline the person picks; the current stage is the furthest
// one reached, and reaching the final stage marks the shipment done; a stage recorded twice answers
// 409 STAGE_ALREADY_RECORDED (the confirm/correct/cancel screen comes on Day 18).

const id = z.uuid();
const person = z.object({ id, name: z.string().nullable() });
const ref = z.object({ id, name: z.string().nullable() });

export const SOURCING_TYPE_LIST = 'sourcing_type';
export const ORDER_CURRENCIES = ['ETB', 'USD', 'CNY'] as const;
export const PAYMENT_METHODS = ['LC', 'bank_permit', 'prepaid', 'credit', 'other'] as const;
export const PURCHASE_ORDER_STATUSES = ['open', 'received', 'cancelled'] as const;
export const PRODUCT_TRACKING = ['unit', 'quantity'] as const;
export const PRODUCT_UOMS = ['piece', 'case', 'crate'] as const;
export const RECORD_STATUSES = ['active', 'done', 'cancelled'] as const;
export const STAGE_EVENT_STATUSES = ['recorded', 'pending_confirmation', 'confirmed', 'corrected', 'cancelled'] as const;
export const STAGE_SOURCE_TYPES = ['owner', 'staff', 'outside_by_phone', 'outside_direct', 'system'] as const;

const limit = z.coerce.number().int().min(1).max(200).optional();
const cursor = z.string().max(20).optional();
const price = amountString.nullable().optional();

// ---------------------------------------------------------------- products (bajaj models)
export const productSchema = z.object({
  id,
  businessId: id,
  name: z.string(),
  sku: z.string().nullable(),
  /** `unit`: each one tracked (bajajs, by chassis number); `quantity`: counted (spare parts). */
  tracking: z.enum(PRODUCT_TRACKING),
  uom: z.enum(PRODUCT_UOMS),
  defaultPrice: z.string().nullable(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Product = z.infer<typeof productSchema>;

const productName = z.string().trim().min(1).max(120);
const sku = z.string().trim().max(60).nullable().optional();

export const createProductRequestSchema = z.object({
  id: id.optional(),
  name: productName,
  sku,
  tracking: z.enum(PRODUCT_TRACKING).optional(),
  uom: z.enum(PRODUCT_UOMS).optional(),
  defaultPrice: price,
});
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;

export const updateProductRequestSchema = z.object({
  version: z.number().int(),
  name: productName.optional(),
  sku,
  tracking: z.enum(PRODUCT_TRACKING).optional(),
  uom: z.enum(PRODUCT_UOMS).optional(),
  defaultPrice: price,
  /** true archives the model, false brings it back. */
  archived: z.boolean().optional(),
});
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;

export const productListQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

// ---------------------------------------------------------------- purchase orders
export const purchaseOrderLineSchema = z.object({
  id,
  product: ref,
  quantity: z.string(),
  unitPrice: z.string(),
  /** quantity × unit price. */
  lineTotal: z.string(),
  /** Units received into stock so far for this model (Day 19). */
  received: z.number().int(),
});
export type PurchaseOrderLine = z.infer<typeof purchaseOrderLineSchema>;

export const purchaseOrderSchema = z.object({
  id,
  businessId: id,
  code: z.string().nullable(),
  supplier: ref.nullable(),
  /** A value of the business's `sourcing_type` list (import, local_purchase, other, ...). */
  sourcingType: z.string().nullable(),
  orderDate: z.string().nullable(),
  currency: z.enum(ORDER_CURRENCIES),
  total: z.string(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable(),
  status: z.enum(PURCHASE_ORDER_STATUSES),
  lines: z.array(purchaseOrderLineSchema),
  /** The shipment it started, if any. */
  shipment: z.object({ id, code: z.string().nullable(), currentStage: z.string().nullable(), status: z.enum(RECORD_STATUSES) }).nullable(),
  createdBy: person.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>;

const lineInput = z.object({
  productId: id,
  quantity: z.string().regex(/^\d{1,10}(\.\d{1,3})?$/, 'Use a number like 20').refine((q) => Number(q) > 0, 'The quantity must be more than 0'),
  unitPrice: amountString.optional(),
});
const sourcingType = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).nullable().optional();

export const createPurchaseOrderRequestSchema = z.object({
  id: id.optional(),
  supplierId: id.nullable().optional(),
  sourcingType,
  /** Defaults to today (Addis Ababa). */
  orderDate: z.iso.date().nullable().optional(),
  currency: z.enum(ORDER_CURRENCIES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
  lines: z.array(lineInput).max(100).optional(),
  /** Start a shipment for the order in this pipeline (none when left out). */
  pipelineId: id.nullable().optional(),
  /** Id for that shipment (offline-safe), optional. */
  shipmentId: id.optional(),
});
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderRequestSchema>;

export const updatePurchaseOrderRequestSchema = z.object({
  version: z.number().int(),
  supplierId: id.nullable().optional(),
  sourcingType,
  orderDate: z.iso.date().nullable().optional(),
  currency: z.enum(ORDER_CURRENCIES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
  /** Replaces all lines (old ones are archived). */
  lines: z.array(lineInput).max(100).optional(),
  /** `open` or `cancelled` here; `received` comes from receiving the goods (`/receive`). */
  status: z.enum(['open', 'cancelled']).optional(),
});
export type UpdatePurchaseOrderRequest = z.infer<typeof updatePurchaseOrderRequestSchema>;

export const purchaseOrderListQuerySchema = z.object({
  status: z.enum(PURCHASE_ORDER_STATUSES).optional(),
  supplierId: id.optional(),
  sourcingType: z.string().max(40).optional(),
  limit,
  cursor,
});
export type PurchaseOrderListQuery = z.input<typeof purchaseOrderListQuerySchema>;

// ---------------------------------------------------------------- stage entries
export const stageEventSchema = z.object({
  id,
  stageId: id,
  stageName: z.string(),
  occurredOn: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(STAGE_EVENT_STATUSES),
  enteredBy: person.nullable(),
  /** Where the news came from: the person themself, or an outside party by phone. */
  source: z.object({ type: z.enum(STAGE_SOURCE_TYPES).nullable(), contact: ref.nullable() }),
  /** Who confirmed it (someone other than its author, Day 18). */
  confirmedBy: person.nullable(),
  /** The entry this one corrects, if any. */
  correctsEventId: id.nullable(),
  createdAt: z.string(),
});
export type StageEvent = z.infer<typeof stageEventSchema>;

export const recordStageRequestSchema = z.object({
  id: id.optional(),
  stageId: id,
  /** Defaults to today (Addis Ababa). */
  occurredOn: z.iso.date().nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  /** Who told us, when it was not seen first-hand (e.g. the clearing agent by phone). */
  source: z.object({ type: z.literal('outside_by_phone'), contactId: id }).nullable().optional(),
});
export type RecordStageRequest = z.infer<typeof recordStageRequestSchema>;

// ---------------------------------------------------------------- shipments (pipeline records)
const stageRef = z.object({ id, name: z.string() });

export const shipmentSummarySchema = z.object({
  id,
  businessId: id,
  code: z.string().nullable(),
  title: z.string().nullable(),
  pipeline: z.object({ id, name: z.string(), recordLabel: z.string().nullable() }),
  currentStage: stageRef.nullable(),
  /** Day the current stage was reached. */
  currentStageSince: z.string().nullable(),
  status: z.enum(RECORD_STATUSES),
  contact: ref.nullable(),
  purchaseOrder: z.object({ id, code: z.string().nullable() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type ShipmentSummary = z.infer<typeof shipmentSummarySchema>;

export const shipmentSchema = shipmentSummarySchema.extend({
  /** The pipeline's active stages in order, plus archived ones this record reached. */
  stages: z.array(z.object({ id, name: z.string(), sortOrder: z.number().int(), isOptional: z.boolean(), isFinal: z.boolean(), archived: z.boolean() })),
  /** Every entry, newest first (corrected and cancelled ones too). */
  events: z.array(stageEventSchema),
});
export type Shipment = z.infer<typeof shipmentSchema>;

export const recordStageResponseSchema = stageEventSchema.extend({
  record: z.object({ id, code: z.string().nullable(), currentStage: z.string().nullable(), status: z.enum(RECORD_STATUSES), version: z.number().int() }),
  /** Earlier, not optional stages with no entry: a warning, never an error. */
  skippedStages: z.array(stageRef),
});
export type RecordStageResponse = z.infer<typeof recordStageResponseSchema>;

export const createShipmentRequestSchema = z.object({
  id: id.optional(),
  pipelineId: id,
  title: z.string().trim().max(200).nullable().optional(),
  /** E.g. the clearing agent. */
  contactId: id.nullable().optional(),
});
export type CreateShipmentRequest = z.infer<typeof createShipmentRequestSchema>;

export const updateShipmentRequestSchema = z.object({
  version: z.number().int(),
  title: z.string().trim().max(200).nullable().optional(),
  contactId: id.nullable().optional(),
  /** Cancel, or bring back to active. `done` comes from reaching the final stage. */
  status: z.enum(['active', 'cancelled']).optional(),
});
export type UpdateShipmentRequest = z.infer<typeof updateShipmentRequestSchema>;

export const shipmentListQuerySchema = z.object({
  pipelineId: id.optional(),
  stageId: id.optional(),
  status: z.enum(RECORD_STATUSES).optional(),
  /** Code or title. */
  q: z.string().trim().max(80).optional(),
  limit,
  cursor,
});
export type ShipmentListQuery = z.input<typeof shipmentListQuerySchema>;

// ---------------------------------------------------------------- Day 18: conflicts and pipeline changes
// Agreed on Day 18: anyone who may record stages confirms someone else's entry and corrects or
// cancels their own; the owner corrects or cancels any entry (CNF-4). A correction is a new entry and
// the old one becomes `corrected`; a cancelled entry stays in history. A record keeps its code when
// it moves to another pipeline; its earlier entries stay in its history.

/** "Correct it with mine": a new entry for the same stage replaces this one. */
export const correctStageRequestSchema = z.object({
  id: id.optional(),
  occurredOn: z.iso.date().nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  source: z.object({ type: z.literal('outside_by_phone'), contactId: id }).nullable().optional(),
});
export type CorrectStageRequest = z.infer<typeof correctStageRequestSchema>;

export const changePipelineRequestSchema = z.object({
  version: z.number().int(),
  pipelineId: id,
});
export type ChangePipelineRequest = z.infer<typeof changePipelineRequestSchema>;
