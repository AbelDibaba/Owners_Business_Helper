import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import { validate } from '@obh/shared';

/** The one error shape for every endpoint (API_Documentation.md §1 "Errors"). */
export function sendError(reply: FastifyReply, status: number, code: string, message: string, details = {}) {
  return reply.code(status).send({ error: { code, message, details } });
}

/** An error the client should see, in the shape of API_Documentation.md §1 "Errors". */
export class HttpError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = 'Record') => new HttpError(404, 'NOT_FOUND', `${what} not found.`);
export const forbidden = (message = 'You do not have permission to do this.') =>
  new HttpError(403, 'FORBIDDEN', message);

/** Validates input against a shared Zod schema; 400 VALIDATION_ERROR with `details.fields` on failure. */
export function parse<S extends Parameters<typeof validate>[0]>(schema: S, input: unknown) {
  const result = validate(schema, input ?? {});
  if (!result.ok) throw new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: result.fields });
  return result.data;
}

/** Turns thrown errors into the one error shape. */
export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError & { code?: string }, req, reply) => {
    if (err instanceof HttpError) return sendError(reply, err.status, err.code, err.message, err.details);
    // Postgres: row-level security refused the write, or a unique value is taken.
    if (err.code === '42501') return sendError(reply, 403, 'FORBIDDEN', 'You do not have permission to do this.');
    if (err.code === '23505') return sendError(reply, 409, 'ALREADY_EXISTS', 'This already exists.');
    if (err.statusCode && err.statusCode < 500) {
      return sendError(reply, err.statusCode, 'VALIDATION_ERROR', err.message);
    }
    req.log.error(err);
    return sendError(reply, 500, 'INTERNAL', 'Something went wrong.', { requestId: req.id });
  });
}
