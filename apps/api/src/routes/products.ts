// Products: bajaj models, spare parts, drink products (PRD EV step 1, unit tracking; API_Documentation.md
// §8 "products"; Database_Design.md `product`). Agreed on Day 17: members read them; the Units
// module's rights add (units.create) and change or archive them (units.edit); the screen shows
// name, code, tracking, unit of measure and default price. One active model per name.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  createProductRequestSchema,
  listOf,
  productListQuerySchema,
  productSchema,
  updateProductRequestSchema,
  type Product,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, pick, requireModule, updateVersioned, type Db } from './common.ts';

const PRODUCT_SELECT = `
  select id, business_id, name, sku, tracking, uom, default_price::text as default_price, version, archived_at
  from product`;

const toProduct = (r: any): Product => ({
  id: r.id, businessId: r.business_id, name: r.name, sku: r.sku, tracking: r.tracking, uom: r.uom,
  defaultPrice: r.default_price, version: r.version, archivedAt: iso(r.archived_at),
});

export async function loadProduct(db: Db, businessId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${PRODUCT_SELECT} where id = $1 and business_id = $2`, [id, businessId]);
  return rows[0] ? toProduct(rows[0]) : null;
}

/** 403 unless the user has this right on the business (the owner always does). */
export async function requireRight(db: Db, businessId: string, module: string, action: string, message: string) {
  const { rows } = await db.query(`select private.can($1, $2, $3) as ok`, [businessId, module, action]);
  if (!rows[0].ok) throw forbidden(message);
}

const sameName = () =>
  new HttpError(409, 'DUPLICATE', 'A model with this name already exists.', { fields: [{ path: 'name', message: 'Already used' }] });

export function productRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Products'];

  v1.get('/businesses/:businessId/products', {
    ...pre,
    schema: {
      tags, summary: 'Products (bajaj models, parts) of a business', description: 'Members read; `includeArchived=true` adds archived ones.',
      params: businessParams, querystring: json(productListQuerySchema, 'input'), response: { 200: json(listOf(productSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(productListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const { rows } = await db.query(
        `${PRODUCT_SELECT} where business_id = $1 and ($2 or archived_at is null) order by archived_at nulls first, lower(name)`,
        [businessId, q.includeArchived ?? false]);
      return { data: rows.map(toProduct), nextCursor: null };
    });
  });

  v1.post('/businesses/:businessId/products', {
    ...pre,
    schema: {
      tags, summary: 'Add a product (units.create)', description: 'Needs the Units module on. Same name as an active product: 409 DUPLICATE.',
      params: businessParams, body: json(createProductRequestSchema),
      response: { 200: json(productSchema), 201: json(productSchema), 409: common[400], ...common },
    },
  }, async (req, reply) => {
    const body = parse(createProductRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      if (body.id) {
        const existing = await loadProduct(db, businessId, body.id);
        if (existing) return { status: 200, product: existing };
      }
      await requireRight(db, businessId, 'units', 'create', 'Your role cannot add models.');
      await requireModule(db, businessId, 'units');
      const id = body.id ?? uuidv7();
      try {
        await db.query('savepoint add_product');
        await db.query(
          `insert into product (id, business_id, name, sku, tracking, uom, default_price, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
          [id, businessId, body.name, body.sku || null, body.tracking ?? 'unit', body.uom ?? 'piece', body.defaultPrice ?? null, me]);
      } catch (err: any) {
        if (err.code === '23505') { await db.query('rollback to savepoint add_product'); throw sameName(); }
        throw err;
      }
      return { status: 201, product: (await loadProduct(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.product);
  });

  v1.patch('/businesses/:businessId/products/:productId', {
    ...pre,
    schema: {
      tags, summary: 'Change or archive a product (units.edit)', params: childParams('productId'), body: json(updateProductRequestSchema),
      response: { 200: json(productSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateProductRequestSchema, req.body);
    const { businessId, productId } = req.params as { businessId: string; productId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      if (!(await loadProduct(db, businessId, productId))) throw notFound('Product');
      await requireRight(db, businessId, 'units', 'edit', 'Your role cannot change models.');
      await requireModule(db, businessId, 'units');
      const sets = pick({ ...body, sku: body.sku === '' ? null : body.sku }, {
        name: 'name', sku: 'sku', tracking: 'tracking', uom: 'uom', defaultPrice: 'default_price',
      });
      if (body.archived !== undefined) sets.archived_at = body.archived ? new Date() : null;
      try {
        await db.query('savepoint change_product');
        return await updateVersioned(db, {
          table: 'product', where: { id: productId }, version: body.version, userId: me, what: 'Product', sets,
          load: () => loadProduct(db, businessId, productId),
        });
      } catch (err: any) {
        if (err.code === '23505') { await db.query('rollback to savepoint change_product'); throw sameName(); }
        throw err;
      }
    });
  });
}
