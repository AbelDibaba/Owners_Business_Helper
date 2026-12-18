import { z } from 'zod';
import { amountString, createEscalationRequestSchema, currencySchema, moneySchema } from './escalations.ts';
import { createMoneyEntryRequestSchema } from './money.ts';
import { createTaskRequestSchema } from './tasks.ts';
import { createUnitRequestSchema } from './units.ts';

// Quick log (PRD principle 9; API_Documentation.md §6 "Quick log"; Database_Design.md `note`,
// "Quick log"). Agreed on Day 14: writing needs notes.create (General: the owner); the amount is
// shown with money visibility or to the author; photos are files on the quick log (business only)
// and move to the new record on convert; the author or notes.edit may change or archive one until
// it is converted; converting creates the record with its own create rules, in one step.

const id = z.uuid();
const person = z.object({ id, name: z.string().nullable() });

/** What a quick log can be turned into (units since Day 19). */
export const QUICK_LOG_TARGETS = ['task', 'money_entry', 'escalation', 'unit'] as const;
export const quickLogTargetSchema = z.enum(QUICK_LOG_TARGETS);
export type QuickLogTarget = z.infer<typeof quickLogTargetSchema>;

export const quickLogSchema = z.object({
  id,
  /** null = the owner's General space. */
  businessId: id.nullable(),
  text: z.string(),
  /** null when there is none, or when you may not see it (no money visibility and not yours). */
  amount: moneySchema.nullable(),
  contact: person.nullable(),
  author: person.nullable(),
  /** Number of files (photos) on it. */
  fileCount: z.number().int(),
  convertedTo: z.object({ recordType: z.string(), recordId: id, businessId: id.nullable() }).nullable(),
  /** You may change, archive or convert it (its author, or notes.edit; General: the owner). */
  canChange: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type QuickLog = z.infer<typeof quickLogSchema>;

const text = z.string().trim().min(1).max(4000);

export const createQuickLogRequestSchema = z.object({
  id: id.optional(),
  text,
  amount: amountString.nullable().optional(),
  currency: currencySchema.optional(),
  contactId: id.nullable().optional(),
});
export type CreateQuickLogRequest = z.infer<typeof createQuickLogRequestSchema>;

export const updateQuickLogRequestSchema = z.object({
  version: z.number().int(),
  text: text.optional(),
  amount: amountString.nullable().optional(),
  currency: currencySchema.optional(),
  contactId: id.nullable().optional(),
  /** true archives it. */
  archived: z.boolean().optional(),
});
export type UpdateQuickLogRequest = z.infer<typeof updateQuickLogRequestSchema>;

export const quickLogListQuerySchema = z.object({
  /** Only those not yet turned into a record. */
  unconverted: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** One business, or `general`; all you can see when left out. */
  businessId: z.union([id, z.literal('general')]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type QuickLogListQuery = z.input<typeof quickLogListQuerySchema>;

/**
 * Turn a quick log into a record. `data` is the body the record's own create endpoint takes.
 * `businessId` picks the business when a General quick log becomes a money entry, escalation or unit.
 */
export const convertQuickLogRequestSchema = z.discriminatedUnion('recordType', [
  z.object({ recordType: z.literal('task'), businessId: id.optional(), data: createTaskRequestSchema }),
  z.object({ recordType: z.literal('money_entry'), businessId: id.optional(), data: createMoneyEntryRequestSchema }),
  z.object({ recordType: z.literal('escalation'), businessId: id.optional(), data: createEscalationRequestSchema }),
  z.object({ recordType: z.literal('unit'), businessId: id.optional(), data: createUnitRequestSchema }),
]);
export type ConvertQuickLogRequest = z.infer<typeof convertQuickLogRequestSchema>;

export const convertQuickLogResponseSchema = z.object({
  quickLog: quickLogSchema,
  record: z.object({ recordType: quickLogTargetSchema, recordId: id, businessId: id.nullable() }),
  /** Files moved from the quick log to the new record. */
  movedFiles: z.number().int(),
});
export type ConvertQuickLogResponse = z.infer<typeof convertQuickLogResponseSchema>;
