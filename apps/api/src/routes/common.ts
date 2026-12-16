// Helpers shared by the route files: access checks, versioned updates, OpenAPI fragments.
import type pg from 'pg';
import { toJsonSchema } from '@obh/shared';
import { HttpError, forbidden, notFound } from '../http.ts';
import { errorReply } from '../openapi.ts';

export type Db = pg.PoolClient;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const iso = (v: Date | null) => (v ? v.toISOString() : null);
export const ymd = (v: Date | string | null) =>
  v == null ? null : typeof v === 'string' ? v : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;

/** 404 unless the user belongs to the business; with `owner`, 403 unless they own it. */
export async function checkAccess(db: Db, businessId: string, need: 'member' | 'owner') {
  if (!UUID.test(businessId)) throw notFound('Business');
  const { rows } = await db.query(
    `select private.has_membership($1) as member, private.is_business_owner($1) as owner`, [businessId]);
  if (!rows[0].member) throw notFound('Business');
  if (need === 'owner' && !rows[0].owner) throw forbidden('Only the owner can change business settings.');
}

/**
 * Updates one row only if `version` still matches (API_Documentation.md "version conflicts").
 * 409 VERSION_CONFLICT with the current record if someone saved first; 404 if it is gone.
 */
export async function updateVersioned<T>(
  db: Db,
  opts: {
    table: string;
    where: Record<string, string>;
    version: number;
    sets: Record<string, unknown>;
    userId: string;
    load: () => Promise<T | null>;
    what: string;
  },
): Promise<T> {
  const sets: Record<string, unknown> = { ...opts.sets, updated_by: opts.userId };
  const cols = Object.keys(sets);
  const whereCols = Object.keys(opts.where);
  const values = [...cols.map((c) => sets[c]), ...whereCols.map((c) => opts.where[c]), opts.version];
  const sql =
    `update ${opts.table} set ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} ` +
    `where ${whereCols.map((c, i) => `${c} = $${cols.length + i + 1}`).join(' and ')} ` +
    `and version = $${values.length}`;
  const res = await db.query(sql, values);
  if (res.rowCount === 0) {
    const current = await opts.load();
    if (!current) throw notFound(opts.what);
    throw new HttpError(409, 'VERSION_CONFLICT', `This ${opts.what.toLowerCase()} was changed by someone else after you opened it.`, { current });
  }
  return (await opts.load())!;
}

/** Copies only the fields present in the request into column names. */
export function pick(body: Record<string, unknown>, map: Record<string, string>) {
  const out: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(map)) if (body[field] !== undefined) out[col] = body[field];
  return out;
}

/** The account this user owns, or 403. */
export async function ownedAccountId(db: Db, userId: string): Promise<string> {
  const { rows } = await db.query(
    `select id from account where owner_user_id = $1 and archived_at is null order by created_at limit 1`, [userId]);
  if (!rows[0]) throw forbidden('Only a business owner can do this.');
  return rows[0].id;
}

// ---------------------------------------------------------------- OpenAPI fragments

export const json = toJsonSchema;
export const businessParams = { type: 'object', properties: { businessId: { type: 'string', format: 'uuid' } } };
export const childParams = (key: string) => ({
  type: 'object',
  properties: { businessId: { type: 'string', format: 'uuid' }, [key]: { type: 'string', format: 'uuid' } },
});
export const common = {
  400: errorReply('Some fields are not valid'),
  401: errorReply('Not signed in'),
  403: errorReply('Only the owner may do this'),
  404: errorReply('Not found, or not visible to you'),
};
export const conflict = { 409: errorReply('Changed by someone else (VERSION_CONFLICT); details.current holds it now') };


// ---------------------------------------------------------------- lists

/** Cursor pagination (API_Documentation.md §1 "Lists"): the cursor is the offset of the next page. */
export function page(query: { limit?: number; cursor?: string }) {
  const limit = query.limit ?? 50;
  const offset = query.cursor && /^\d+$/.test(query.cursor) ? Number(query.cursor) : 0;
  return {
    limit,
    offset,
    /** Pass rows fetched with `limit + 1`; returns the page and the next cursor. */
    result<T>(rows: T[]) {
      return { data: rows.slice(0, limit), nextCursor: rows.length > limit ? String(offset + limit) : null };
    },
  };
}

// ---------------------------------------------------------------- modules

/**
 * New work in a module needs the module switched on for the business (agreed on Day 8): otherwise
 * 422 BUSINESS_RULE "module_off". Reading existing records stays allowed. A business without a
 * row for the module (created before Day 6) counts as switched on.
 */
export async function requireModule(db: Db, businessId: string, module: string) {
  const { rows } = await db.query(
    `select enabled from business_module where business_id = $1 and module = $2`, [businessId, module]);
  if (rows[0] && !rows[0].enabled) {
    throw new HttpError(422, 'BUSINESS_RULE', `The ${module} module is switched off for this business.`, {
      rule: 'module_off', module,
    });
  }
}
