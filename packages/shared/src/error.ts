import { z } from 'zod';

/** The one error shape for every endpoint (API_Documentation.md §1 "Errors"). */
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
