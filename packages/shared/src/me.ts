import { z } from 'zod';

/** Response of GET /api/v1/me (API_Documentation.md §2). */
export const meResponseSchema = z.object({
  id: z.string(),
  fullName: z.string().nullable(),
  phone: z.string(),
  language: z.enum(['am', 'en']).nullable(),
  mustChangePassword: z.boolean(),
  account: z.object({ id: z.string(), name: z.string() }).nullable(),
  memberships: z.array(
    z.object({
      businessId: z.string(),
      businessName: z.string(),
      role: z.string(),
      canSeeMoney: z.boolean(),
      // "*" for the owner; otherwise "module.action", e.g. "escalations.create"
      permissions: z.array(z.string()),
    }),
  ),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
