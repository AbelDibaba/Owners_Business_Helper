import { z } from 'zod';
import { amountString } from './escalations.ts';
import { ORDER_CURRENCIES, purchaseOrderSchema } from './shipments.ts';

// Tracked units (bajajs) and receiving an order into stock (PRD EV step 5, UNT-1, principle 9;
// API_Documentation.md §8 units and purchase-orders receive; Database_Design.md `unit`, `unit_movement`).
// Agreed on Day 19: units may be added one by one or in bulk (pasted lines "chassis, motor, battery"),
// and with no order; an order may be received in parts, each bajaj becoming one unit in stock; the
// numbers may be filled in later; marking a unit sold keeps the buyer, the date and an optional price
// (shown only to people who can see money, and to whoever recorded it).

const id = z.uuid();
const ref = z.object({ id, name: z.string().nullable() });
const person = z.object({ id, name: z.string().nullable() });

export const UNIT_STATUSES = ['ordered', 'in_transit', 'in_stock', 'at_dealer', 'sold', 'returned', 'written_off'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];
export const BULK_UNITS_MAX = 200;

/** Chassis, motor and battery numbers: the API trims and upper-cases them; empty means "not known yet". */
const serial = z.string().trim().max(60).nullable().optional();

export const unitNumbersSchema = z.object({
  /** Chassis number; unique in the business. */
  serialNo: serial,
  motorNo: serial,
  batteryNo: serial,
});
export type UnitNumbers = z.infer<typeof unitNumbersSchema>;

export const unitMovementSchema = z.object({
  id,
  newStatus: z.enum(UNIT_STATUSES),
  movedOn: z.string(),
  toLocation: ref.nullable(),
  /** The dealer, or the buyer when sold. */
  toContact: ref.nullable(),
  /** Sale price: null for people who cannot see money (unless they recorded it). */
  price: z.string().nullable(),
  currency: z.string().nullable(),
  note: z.string().nullable(),
  enteredBy: person.nullable(),
  createdAt: z.string(),
});
export type UnitMovement = z.infer<typeof unitMovementSchema>;

export const unitSummarySchema = z.object({
  id,
  businessId: id,
  product: ref.nullable(),
  serialNo: z.string().nullable(),
  motorNo: z.string().nullable(),
  batteryNo: z.string().nullable(),
  status: z.enum(UNIT_STATUSES),
  location: ref.nullable(),
  /** The dealer holding it. */
  holder: ref.nullable(),
  purchaseOrder: z.object({ id, code: z.string().nullable() }).nullable(),
  shipment: z.object({ id, code: z.string().nullable() }).nullable(),
  warrantyUntil: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type UnitSummary = z.infer<typeof unitSummarySchema>;

export const unitSchema = unitSummarySchema.extend({
  /** Landed cost in Birr: null for people who cannot see money, or not worked out yet. */
  landedCostEtb: z.string().nullable(),
  /** Every move, newest first. */
  movements: z.array(unitMovementSchema),
});
export type Unit = z.infer<typeof unitSchema>;

const placeFields = {
  /** Defaults to `in_stock`. */
  status: z.enum(UNIT_STATUSES).optional(),
  locationId: id.nullable().optional(),
  /** The dealer holding it (status `at_dealer`). */
  holderContactId: id.nullable().optional(),
};

export const createUnitRequestSchema = unitNumbersSchema.extend({
  id: id.optional(),
  productId: id.nullable().optional(),
  ...placeFields,
  /** The shipment it came with, if any. */
  recordId: id.nullable().optional(),
  warrantyUntil: z.iso.date().nullable().optional(),
});
export type CreateUnitRequest = z.input<typeof createUnitRequestSchema>;

export const bulkUnitsRequestSchema = z.object({
  productId: id.nullable().optional(),
  ...placeFields,
  recordId: id.nullable().optional(),
  units: z.array(unitNumbersSchema.extend({ id: id.optional() })).min(1).max(BULK_UNITS_MAX),
});
export type BulkUnitsRequest = z.input<typeof bulkUnitsRequestSchema>;

export const bulkUnitsResponseSchema = z.object({ data: z.array(unitSummarySchema), count: z.number().int() });
export type BulkUnitsResponse = z.infer<typeof bulkUnitsResponseSchema>;

export const updateUnitRequestSchema = unitNumbersSchema.extend({
  version: z.number().int(),
  productId: id.nullable().optional(),
  warrantyUntil: z.iso.date().nullable().optional(),
  /** true archives the unit (e.g. added by mistake), false brings it back. */
  archived: z.boolean().optional(),
});
export type UpdateUnitRequest = z.input<typeof updateUnitRequestSchema>;

export const moveUnitRequestSchema = z.object({
  version: z.number().int(),
  newStatus: z.enum(UNIT_STATUSES),
  toLocationId: id.nullable().optional(),
  /** The dealer (`at_dealer`), or the buyer (`sold`). */
  toContactId: id.nullable().optional(),
  /** Defaults to today (Addis Ababa). */
  movedOn: z.iso.date().nullable().optional(),
  /** Sale price, only when sold. */
  price: amountString.nullable().optional(),
  currency: z.enum(ORDER_CURRENCIES).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).refine((m) => m.price == null || m.newStatus === 'sold', { message: 'A price goes only with "sold"', path: ['price'] });
export type MoveUnitRequest = z.input<typeof moveUnitRequestSchema>;

export const unitListQuerySchema = z.object({
  status: z.enum(UNIT_STATUSES).optional(),
  locationId: id.optional(),
  holderContactId: id.optional(),
  productId: id.optional(),
  /** The shipment the units came with. */
  recordId: id.optional(),
  purchaseOrderId: id.optional(),
  /** Chassis, motor or battery number. */
  q: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type UnitListQuery = z.input<typeof unitListQuerySchema>;

export const unitCountsQuerySchema = z.object({
  /** "Where I am" on Today: count only the units at this location. */
  locationId: id.optional(),
});

export const unitCountsSchema = z.object({
  businessId: id,
  /** Units per status (archived ones left out). */
  counts: z.record(z.enum(UNIT_STATUSES), z.number().int()),
  total: z.number().int(),
});
export type UnitCounts = z.infer<typeof unitCountsSchema>;

// ---------------------------------------------------------------- receiving an order
const wholeQuantity = z.string().regex(/^\d{1,6}$/, 'Use a whole number like 5').refine((q) => Number(q) > 0, 'More than 0');

export const receiveOrderRequestSchema = z.object({
  locationId: id.nullable().optional(),
  /** Defaults to today (Addis Ababa). */
  receivedOn: z.iso.date().nullable().optional(),
  lines: z.array(z.object({
    productId: id,
    quantity: wholeQuantity,
    /** Numbers for some or all of them; the rest can be filled in later. */
    units: z.array(unitNumbersSchema).max(BULK_UNITS_MAX).optional(),
  })).min(1).max(100),
});
export type ReceiveOrderRequest = z.input<typeof receiveOrderRequestSchema>;

export const receiveOrderResponseSchema = z.object({
  order: purchaseOrderSchema,
  units: z.array(unitSummarySchema),
});
export type ReceiveOrderResponse = z.infer<typeof receiveOrderResponseSchema>;
