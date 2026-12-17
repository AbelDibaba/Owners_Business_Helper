import { z } from 'zod';
import { amountString, currencySchema, moneySchema } from './escalations.ts';

// Money log (API_Documentation.md §6 "Money entries", "Money entry with duplicate check", §13 "money";
// Database_Design.md `money_entry`, `list_option`; PRD MNY-1, USR-2, CNF-6). Agreed on Day 11:
// recording needs only money.create; without money visibility a user sees only their own entries.

export const MONEY_DIRECTIONS = ['in', 'out'] as const;
export const moneyDirectionSchema = z.enum(MONEY_DIRECTIONS);
export type MoneyDirection = z.infer<typeof moneyDirectionSchema>;

export const MONEY_CHANNELS = ['cash', 'bank', 'telebirr', 'cbe_birr', 'other'] as const;
export const moneyChannelSchema = z.enum(MONEY_CHANNELS);
export type MoneyChannel = z.infer<typeof moneyChannelSchema>;

/** The category list of each direction (list_option.list_key). */
export const moneyCategoryListKey = (direction: MoneyDirection) => `money_category_${direction}` as const;

const id = z.uuid();
const person = z.object({ id, name: z.string().nullable() });
const rate = z.string().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Use a number like 57.25');
const text = (max: number) => z.string().trim().max(max).nullable().optional();

// ---------------------------------------------------------------- configurable lists

export const LIST_KEY = /^[a-z][a-z0-9_]{0,39}$/;

export const listOptionSchema = z.object({
  id,
  listKey: z.string(),
  value: z.string(),
  labelEn: z.string().nullable(),
  labelAm: z.string().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type ListOption = z.infer<typeof listOptionSchema>;

export const listOptionsQuerySchema = z.object({
  /** Also hidden (inactive) options, for the settings screen. */
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const createListOptionRequestSchema = z.object({
  labelEn: z.string().trim().min(1).max(80),
  labelAm: z.string().trim().max(80).nullable().optional(),
  /** Defaults to a key made from the English label. */
  value: z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});
export type CreateListOptionRequest = z.infer<typeof createListOptionRequestSchema>;

export const updateListOptionRequestSchema = z.object({
  version: z.number().int(),
  labelEn: z.string().trim().min(1).max(80).optional(),
  labelAm: z.string().trim().max(80).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateListOptionRequest = z.infer<typeof updateListOptionRequestSchema>;

// ---------------------------------------------------------------- money entries

export const moneyEntrySchema = z.object({
  id,
  businessId: id,
  location: z.object({ id, name: z.string() }).nullable(),
  entryDate: z.string(),
  direction: moneyDirectionSchema,
  amount: moneySchema,
  /** ETB per unit of a foreign currency; null for ETB. */
  fxRate: z.string().nullable(),
  amountEtb: z.string(),
  channel: moneyChannelSchema.nullable(),
  accountLabel: z.string().nullable(),
  category: z.object({ id, value: z.string(), labelEn: z.string().nullable(), labelAm: z.string().nullable() }).nullable(),
  contactId: id.nullable(),
  related: z.object({ recordType: z.string(), recordId: id }).nullable(),
  referenceNo: z.string().nullable(),
  description: z.string().nullable(),
  enteredBy: person.nullable(),
  sourceType: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type MoneyEntry = z.infer<typeof moneyEntrySchema>;

const positiveAmount = amountString.refine((a) => Number(a) > 0, 'The amount must be more than 0');

const entryFields = {
  entryDate: z.iso.date().optional(),
  direction: moneyDirectionSchema,
  amount: positiveAmount,
  currency: currencySchema.optional(),
  fxRate: rate.nullable().optional(),
  channel: moneyChannelSchema.nullable().optional(),
  accountLabel: text(80),
  categoryId: id.nullable().optional(),
  locationId: id.nullable().optional(),
  contactId: id.nullable().optional(),
  referenceNo: text(80),
  description: text(1000),
};

export const createMoneyEntryRequestSchema = z.object({
  id: id.optional(),
  ...entryFields,
  related: z.object({ recordType: z.string().regex(LIST_KEY), recordId: id }).nullable().optional(),
  /** Save even though a likely duplicate exists (after a 409 DUPLICATE_SUSPECTED). */
  confirmDuplicate: z.boolean().optional(),
});
export type CreateMoneyEntryRequest = z.infer<typeof createMoneyEntryRequestSchema>;

export const updateMoneyEntryRequestSchema = z.object({
  version: z.number().int(),
  ...Object.fromEntries(Object.entries(entryFields).map(([k, v]) => [k, v.optional()])) as {
    [K in keyof typeof entryFields]: z.ZodOptional<(typeof entryFields)[K]>
  },
});
export type UpdateMoneyEntryRequest = z.infer<typeof updateMoneyEntryRequestSchema>;

export const moneyEntryListQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  direction: moneyDirectionSchema.optional(),
  channel: moneyChannelSchema.optional(),
  categoryId: id.optional(),
  locationId: id.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type MoneyEntryListQuery = z.input<typeof moneyEntryListQuerySchema>;

/** details of 409 DUPLICATE_SUSPECTED. */
export const duplicateDetailsSchema = z.object({
  matches: z.array(moneyEntrySchema),
  /** Likely duplicates the user may not see (recorded by others, without money visibility). */
  hiddenMatches: z.number().int(),
});
export type DuplicateDetails = z.infer<typeof duplicateDetailsSchema>;
