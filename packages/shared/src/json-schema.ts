import { z } from 'zod';

/**
 * Turns a Zod schema into plain JSON Schema (draft 2020-12, the dialect OpenAPI 3.1 uses),
 * so API routes can describe their requests and responses in the OpenAPI file.
 */
export function toJsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'output'): Record<string, unknown> {
  // io 'input' describes what the client sends (e.g. a comma list before it is split).
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io }) as Record<string, unknown>;
  return rest;
}

export type FieldProblem = { path: string; message: string };

/** Checks input against a schema; on failure lists each problem by field path. */
export function validate<T extends z.ZodType>(
  schema: T,
  input: unknown,
): { ok: true; data: z.infer<T> } | { ok: false; fields: FieldProblem[] } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, fields: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
}
