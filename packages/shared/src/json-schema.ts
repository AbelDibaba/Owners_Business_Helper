import { z } from 'zod';

/**
 * Turns a Zod schema into plain JSON Schema (draft 2020-12, the dialect OpenAPI 3.1 uses),
 * so API routes can describe their requests and responses in the OpenAPI file.
 */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}
