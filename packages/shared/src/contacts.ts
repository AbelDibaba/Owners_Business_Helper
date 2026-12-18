import { z } from 'zod';
import { moneyEntrySchema } from './money.ts';

// Contacts (API_Documentation.md §6 "Contacts", §1 DUPLICATE_SUSPECTED; Database_Design.md
// `contact`; PRD CON-1). Agreed on Day 13: a contact belongs to one business or to the owner's
// General space; types come from the editable `contact_type` list; a phone already used by
// another contact in the same space asks "save anyway?".

export const CONTACT_TYPE_LIST = 'contact_type';

const id = z.uuid();
const text = (max: number) => z.string().trim().max(max).nullable().optional();
/** A phone as typed; Ethiopian numbers are stored as +251…, others as typed (digits, spaces, +). */
const phone = z.string().trim().max(30).regex(/^\+?[\d\s\-().]{6,}$/, 'Use digits, like 0911 234 567 or +86 138 0000 0000');

export const contactSchema = z.object({
  id,
  /** null = the owner's General space. */
  businessId: id.nullable(),
  /** A `contact_type` list value, e.g. "supplier". */
  type: z.string().nullable(),
  name: z.string(),
  company: z.string().nullable(),
  phone: z.string().nullable(),
  altPhone: z.string().nullable(),
  telegram: z.string().nullable(),
  town: z.string().nullable(),
  tin: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Contact = z.infer<typeof contactSchema>;

const fields = {
  type: z.string().regex(/^[a-z0-9_]{1,40}$/).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  company: text(120),
  phone: phone.nullable().optional(),
  altPhone: phone.nullable().optional(),
  telegram: text(60),
  town: text(80),
  tin: text(20),
  notes: text(2000),
};

export const createContactRequestSchema = z.object({
  id: id.optional(),
  ...fields,
  /** Save even though another contact has the same phone (after a 409 DUPLICATE_SUSPECTED). */
  confirmDuplicate: z.boolean().optional(),
});
export type CreateContactRequest = z.infer<typeof createContactRequestSchema>;

export const updateContactRequestSchema = z.object({
  version: z.number().int(),
  ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])) as {
    [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]>
  },
  confirmDuplicate: z.boolean().optional(),
});
export type UpdateContactRequest = z.infer<typeof updateContactRequestSchema>;

export const contactListQuerySchema = z.object({
  type: z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  /** Name, company, phone or town contains this. */
  q: z.string().trim().max(80).optional(),
  includeArchived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type ContactListQuery = z.input<typeof contactListQuerySchema>;

/** details of 409 DUPLICATE_SUSPECTED for contacts. */
export const contactDuplicateDetailsSchema = z.object({ matches: z.array(contactSchema) });
export type ContactDuplicateDetails = z.infer<typeof contactDuplicateDetailsSchema>;

/**
 * GET /contacts/{id}/summary. Money entries with this contact are those the user may see (all of
 * the business's with money visibility, otherwise their own); totals are in ETB. Balances and
 * agreements are added when receivables and partners are built.
 */
export const contactSummarySchema = z.object({
  contact: contactSchema,
  money: z.object({
    totalInEtb: z.string(),
    totalOutEtb: z.string(),
    count: z.number().int(),
    /** The latest 20. */
    recent: z.array(moneyEntrySchema),
  }),
});
export type ContactSummary = z.infer<typeof contactSummarySchema>;

/** Ethiopian numbers in +251… form; other numbers kept as typed without spaces. */
export function cleanContactPhone(input: string, normalize: (s: string) => string | null): string {
  return normalize(input) ?? input.replace(/[\s\-().]/g, '');
}
