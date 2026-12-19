import { z } from 'zod';

/** Response of GET /api/v1/me (API_Documentation.md §2). */
export const meResponseSchema = z.object({
  id: z.string(),
  fullName: z.string().nullable(),
  phone: z.string(),
  language: z.enum(['am', 'en']).nullable(),
  mustChangePassword: z.boolean(),
  /** The account the user owns, or else one they work in; isOwner says which. */
  account: z.object({ id: z.string(), name: z.string(), isOwner: z.boolean() }).nullable(),
  memberships: z.array(
    z.object({
      businessId: z.string(),
      businessName: z.string(),
      role: z.string(),
      canSeeMoney: z.boolean(),
      // "*" for the owner; otherwise "module.action", e.g. "escalations.create"
      permissions: z.array(z.string()),
      /** Set when the person is an outside party here (e.g. the clearing agent): they reach only granted records (Day 20). */
      contactId: z.string().nullable(),
    }),
  ),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

/** PATCH /api/v1/me (API_Documentation.md §2). Day 24: the app language, also used for Telegram messages. */
export const updateMeSchema = z.object({ language: z.enum(['am', 'en']) });
export type UpdateMeRequest = z.infer<typeof updateMeSchema>;
