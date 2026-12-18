import { z } from 'zod';

// Outside-party access to one record, e.g. the clearing agent on one shipment (PRD "Owner first",
// EV step 3; API_Documentation.md §7 records/{id}/access, §5 grants, §13 "Outside parties"). Agreed on
// Day 20: the owner gives it from the shipment page by picking the contact; a new login gets a
// temporary password, shown once; it allows view, record_stage and add_files, until the owner removes it.

const id = z.uuid();

export const GRANT_ACTIONS = ['view', 'record_stage', 'add_files'] as const;
export type GrantAction = (typeof GRANT_ACTIONS)[number];

export const recordAccessSchema = z.object({
  grantId: id,
  /** The outside party (a contact of the business). */
  contact: z.object({ id, name: z.string().nullable() }),
  /** Their login. */
  person: z.object({ id, name: z.string().nullable(), phone: z.string().nullable() }),
  actions: z.array(z.enum(GRANT_ACTIONS)),
  grantedBy: z.object({ id, name: z.string().nullable() }).nullable(),
  grantedAt: z.string(),
});
export type RecordAccess = z.infer<typeof recordAccessSchema>;

export const giveAccessRequestSchema = z.object({
  /** The contact to give access to; it needs a phone number. */
  contactId: id,
});
export type GiveAccessRequest = z.infer<typeof giveAccessRequestSchema>;

export const giveAccessResponseSchema = z.object({
  access: recordAccessSchema,
  /** Only for a new login: give it to the person by hand; they choose their own at first sign-in. */
  temporaryPassword: z.string().nullable(),
});
export type GiveAccessResponse = z.infer<typeof giveAccessResponseSchema>;
