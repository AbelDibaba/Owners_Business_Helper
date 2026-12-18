// Businesses, templates, modules, locations and setup checklist (API_Documentation.md §4;
// PRD BUS-1, BUS-2, BUS-3, CHK-1). Every query runs as the signed-in user, so row-level
// security limits what is seen; owner-only actions are also checked up front for clear errors.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  BUSINESS_ICONS,
  DEFAULT_HOLD_TO_CONFIRM_ABOVE,
  MODULES,
  businessModuleSchema,
  businessSchema,
  checklistItemSchema,
  createBusinessRequestSchema,
  createChecklistItemRequestSchema,
  createLocationRequestSchema,
  listOf,
  locationSchema,
  templateSchema,
  toJsonSchema,
  updateBusinessRequestSchema,
  updateChecklistItemRequestSchema,
  updateLocationRequestSchema,
  updateModulesRequestSchema,
  type Business,
  type BusinessModule,
  type ChecklistItem,
  type Location,
  type Module,
  type Template,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import {
  UUID, checkAccess, childParams, common, conflict, businessParams, iso, json, pick, updateVersioned, ymd, type Db,
} from './common.ts';
import { seedContactTypes, seedSourcingTypes } from '../starter-lists.ts';

const tags = ['Businesses'];

// ---------------------------------------------------------------- row mapping

const BUSINESS_COLS = `id, name, sector, template_id, run_mode, status, tin, license_no, fiscal_year_start,
                       color, icon, settings, version, created_at, archived_at`;
const toBusiness = (r: any): Business => ({
  id: r.id,
  name: r.name,
  sector: r.sector,
  templateId: r.template_id,
  runMode: r.run_mode,
  status: r.status,
  tin: r.tin,
  licenseNo: r.license_no,
  fiscalYearStart: r.fiscal_year_start,
  color: r.color,
  // An icon key the app no longer knows falls back to the default.
  icon: (BUSINESS_ICONS as readonly string[]).includes(r.icon) ? r.icon : 'building',
  settings: {
    holdToConfirmAbove: typeof r.settings?.holdToConfirmAbove === 'number'
      ? r.settings.holdToConfirmAbove : DEFAULT_HOLD_TO_CONFIRM_ABOVE,
  },
  version: r.version,
  createdAt: iso(r.created_at)!,
  archivedAt: iso(r.archived_at),
});

const LOCATION_COLS = 'id, name, type, town, address, is_active, version';
const toLocation = (r: any): Location => ({
  id: r.id,
  name: r.name,
  type: r.type,
  town: r.town,
  address: r.address,
  isActive: r.is_active,
  version: r.version,
});

const CHECKLIST_COLS = 'id, title, due_date::text as due_date, done_at, done_by, version';
const toChecklistItem = (r: any): ChecklistItem => ({
  id: r.id,
  title: r.title,
  dueDate: ymd(r.due_date),
  doneAt: iso(r.done_at),
  doneBy: r.done_by,
  version: r.version,
});

const toTemplate = (r: any): Template => ({
  id: r.id,
  name: r.name,
  description: r.config.description ?? null,
  sector: r.config.sector ?? null,
  builtIn: r.account_id == null,
  modules: (r.config.modules ?? []).filter((m: string) => (MODULES as readonly string[]).includes(m)),
  checklist: r.config.checklist ?? [],
});

// ---------------------------------------------------------------- loaders

async function loadBusiness(db: Db, id: string) {
  const { rows } = await db.query(`select ${BUSINESS_COLS} from business where id = $1`, [id]);
  return rows[0] ? toBusiness(rows[0]) : null;
}
async function loadLocation(db: Db, businessId: string, id: string) {
  const { rows } = await db.query(`select ${LOCATION_COLS} from location where id = $1 and business_id = $2`, [id, businessId]);
  return rows[0] ? toLocation(rows[0]) : null;
}
async function loadChecklistItem(db: Db, businessId: string, id: string) {
  const { rows } = await db.query(
    `select ${CHECKLIST_COLS} from setup_checklist_item where id = $1 and business_id = $2`, [id, businessId]);
  return rows[0] ? toChecklistItem(rows[0]) : null;
}
async function loadModules(db: Db, businessId: string): Promise<BusinessModule[]> {
  const { rows } = await db.query(`select module, enabled from business_module where business_id = $1`, [businessId]);
  const on = new Map(rows.map((r) => [r.module as string, r.enabled as boolean]));
  return MODULES.map((module) => ({ module, enabled: on.get(module) ?? false }));
}

// ---------------------------------------------------------------- OpenAPI helpers

// ---------------------------------------------------------------- routes

export function businessRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };

  v1.get('/templates', {
    ...pre,
    schema: { tags, summary: 'Built-in and saved business templates', response: { 200: json(listOf(templateSchema)), 401: common[401] } },
  }, async (req) => run(req, async (db) => {
    const { rows } = await db.query(
      `select id, account_id, name, config from template where archived_at is null
       order by account_id is not null, id`);
    return { data: rows.map(toTemplate), nextCursor: null };
  }));

  v1.get('/businesses', {
    ...pre,
    schema: {
      tags, summary: 'Businesses the user belongs to',
      querystring: { type: 'object', properties: { includeArchived: { type: 'boolean' } } },
      response: { 200: json(listOf(businessSchema)), 401: common[401] },
    },
  }, async (req) => run(req, async (db) => {
    const includeArchived = (req.query as { includeArchived?: string }).includeArchived === 'true';
    const { rows } = await db.query(
      `select ${BUSINESS_COLS} from business where archived_at is null or $1 order by name`, [includeArchived]);
    return { data: rows.map(toBusiness), nextCursor: null };
  }));

  v1.post('/businesses', {
    ...pre,
    schema: {
      tags,
      summary: 'Create a business, optionally from a template',
      description:
        'Owner only. Adds the owner as a member with the Owner role, switches on the template\'s modules ' +
        '(without a template: escalations, tasks and notes) and creates its setup checklist. Starts as ' +
        '`registering` unless `alreadyOperating` is true. Sending an `id` that already exists returns that business with 200.',
      body: json(createBusinessRequestSchema),
      response: { 200: json(businessSchema), 201: json(businessSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createBusinessRequestSchema, req.body);
    const userId = req.userId!;
    const result = await run(req, async (db) => {
      if (body.id) {
        const existing = await loadBusiness(db, body.id);
        if (existing) return { status: 200, business: existing };
      }
      const account = await db.query(
        `select id from account where owner_user_id = $1 and archived_at is null order by created_at limit 1`, [userId]);
      const accountId: string | undefined = account.rows[0]?.id;
      if (!accountId) throw forbidden('Only a business owner can add businesses.');

      let template: Template | null = null;
      if (body.templateId) {
        const t = await db.query(
          `select id, account_id, name, config from template where id = $1 and archived_at is null`, [body.templateId]);
        if (!t.rows[0]) {
          throw new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
            fields: [{ path: 'templateId', message: 'Template not found' }],
          });
        }
        template = toTemplate(t.rows[0]);
      }

      const id = body.id ?? uuidv7();
      await db.query(
        `insert into business (id, account_id, name, sector, template_id, run_mode, status, tin, license_no,
                               fiscal_year_start, color, icon, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)`,
        [id, accountId, body.name, body.sector ?? template?.sector ?? null, template?.id ?? null, body.runMode ?? null,
         body.alreadyOperating ? 'active' : 'registering', body.tin ?? null, body.licenseNo ?? null,
         body.fiscalYearStart ?? null, body.color ?? 'slate', body.icon ?? 'building', userId]);

      // "The owner is a member of every business with the Owner role" (Database_Design.md).
      const role = await db.query(
        `select id from role where account_id = $1 and name = 'Owner' and archived_at is null`, [accountId]);
      let roleId: string | undefined = role.rows[0]?.id;
      if (!roleId) {
        roleId = uuidv7();
        await db.query(
          `insert into role (id, account_id, name, is_system, created_by, updated_by) values ($1, $2, 'Owner', true, $3, $3)`,
          [roleId, accountId, userId]);
      }
      await db.query(
        `insert into membership (id, user_id, business_id, role_id, can_see_money, created_by, updated_by)
         values ($1, $2, $3, $4, true, $2, $2)`,
        [uuidv7(), userId, id, roleId]);

      const enabled = new Set<Module>(template?.modules ?? ['escalations', 'tasks', 'notes']);
      for (const module of MODULES) {
        await db.query(
          `insert into business_module (business_id, module, enabled, created_by, updated_by) values ($1, $2, $3, $4, $4)`,
          [id, module, enabled.has(module), userId]);
      }
      // clock_timestamp() keeps the template's order (now() is the same for the whole transaction).
      for (const title of template?.checklist ?? []) {
        await db.query(
          `insert into setup_checklist_item (id, business_id, title, created_by, updated_by, created_at)
           values ($1, $2, $3, $4, $4, clock_timestamp())`,
          [uuidv7(), id, title, userId]);
      }
      // Money categories from the template (the Blank template's list when there is none), Day 11.
      await db.query(
        `insert into list_option (id, account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
         select gen_random_uuid(), $2, $1, 'money_category_' || d.dir, c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, $4, $4
         from template blank
         left join template t on t.id = $3
         cross join (values ('in'), ('out')) d (dir)
         cross join lateral jsonb_array_elements(
           coalesce(t.config -> 'moneyCategories', blank.config -> 'moneyCategories') -> d.dir) with ordinality c (item, ord)
         where blank.id = '01930000-0000-7000-8000-000000000004'`,
        [id, accountId, template?.id ?? null, userId]);
      // The starter contact types (Day 13).
      await seedContactTypes(db, accountId, id, userId);
      await seedSourcingTypes(db, accountId, id, userId);
      // The template's ready-made pipelines (Day 16), e.g. "Import from China" and "Local assembler".
      await db.query(
        `select private.add_ready_made_pipeline($1, k.key, $2)
         from template t cross join lateral jsonb_array_elements_text(t.config -> 'pipelines') with ordinality k (key, ord)
         where t.id = $3 order by k.ord`,
        [id, userId, template?.id ?? null]);
      for (const loc of body.locations ?? []) {
        await db.query(
          `insert into location (id, business_id, name, type, town, address, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, $7, $7)`,
          [uuidv7(), id, loc.name, loc.type ?? null, loc.town ?? null, loc.address ?? null, userId]);
      }
      return { status: 201, business: (await loadBusiness(db, id))! };
    });
    return reply.code(result.status).send(result.business);
  });

  v1.get('/businesses/:businessId', {
    ...pre,
    schema: { tags, summary: 'Business details', params: businessParams, response: { 200: json(businessSchema), 401: common[401], 404: common[404] } },
  }, async (req) => run(req, async (db) => {
    const { businessId } = req.params as { businessId: string };
    await checkAccess(db, businessId, 'member');
    const business = await loadBusiness(db, businessId);
    if (!business) throw notFound('Business');
    return business;
  }));

  v1.patch('/businesses/:businessId', {
    ...pre,
    schema: {
      tags, summary: 'Update details, run mode, status (pause, close, reopen), colour, icon or settings', params: businessParams,
      body: json(updateBusinessRequestSchema), response: { 200: json(businessSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateBusinessRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const sets = pick(body, { name: 'name', sector: 'sector', runMode: 'run_mode', status: 'status', tin: 'tin',
                                licenseNo: 'license_no', fiscalYearStart: 'fiscal_year_start', color: 'color', icon: 'icon' });
      if (body.settings) {
        // Merge, so keys this request leaves out keep their stored value.
        const { rows } = await db.query(`select settings from business where id = $1`, [businessId]);
        if (!rows[0]) throw notFound('Business');
        sets.settings = { ...rows[0].settings, ...body.settings };
      }
      return updateVersioned(db, {
        table: 'business', where: { id: businessId }, version: body.version, userId: req.userId!, what: 'Business',
        sets,
        load: () => loadBusiness(db, businessId),
      });
    });
  });

  v1.delete('/businesses/:businessId', {
    ...pre,
    schema: { tags, summary: 'Archive the business (its history stays readable)', params: businessParams, response: { 200: json(businessSchema), ...common } },
  }, async (req) => {
    const { businessId } = req.params as { businessId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      await db.query(
        `update business set archived_at = now(), updated_by = $2 where id = $1 and archived_at is null`, [businessId, req.userId]);
      return (await loadBusiness(db, businessId))!;
    });
  });

  // ---------------------------------------------------------------- modules

  const modulesReply = json(listOf(businessModuleSchema));
  v1.get('/businesses/:businessId/modules', {
    ...pre,
    schema: { tags, summary: 'Modules and whether each is switched on', params: businessParams, response: { 200: modulesReply, 401: common[401], 404: common[404] } },
  }, async (req) => run(req, async (db) => {
    const { businessId } = req.params as { businessId: string };
    await checkAccess(db, businessId, 'member');
    return { data: await loadModules(db, businessId), nextCursor: null };
  }));

  v1.put('/businesses/:businessId/modules', {
    ...pre,
    schema: {
      tags, summary: 'Switch modules on or off (only the ones sent change)', params: businessParams,
      body: json(updateModulesRequestSchema), response: { 200: modulesReply, ...common },
    },
  }, async (req) => {
    const body = parse(updateModulesRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      for (const m of body.modules) {
        await db.query(
          `insert into business_module (business_id, module, enabled, created_by, updated_by) values ($1, $2, $3, $4, $4)
           on conflict (business_id, module) do update set enabled = excluded.enabled, updated_by = excluded.updated_by
           where business_module.enabled is distinct from excluded.enabled`,
          [businessId, m.module, m.enabled, req.userId]);
      }
      return { data: await loadModules(db, businessId), nextCursor: null };
    });
  });

  // ---------------------------------------------------------------- locations

  const locationParams = childParams('locationId');
  v1.get('/businesses/:businessId/locations', {
    ...pre,
    schema: { tags, summary: 'Locations (showroom, warehouse, store, office)', params: businessParams, response: { 200: json(listOf(locationSchema)), 401: common[401], 404: common[404] } },
  }, async (req) => run(req, async (db) => {
    const { businessId } = req.params as { businessId: string };
    await checkAccess(db, businessId, 'member');
    const { rows } = await db.query(
      `select ${LOCATION_COLS} from location where business_id = $1 and archived_at is null order by name`, [businessId]);
    return { data: rows.map(toLocation), nextCursor: null };
  }));

  v1.post('/businesses/:businessId/locations', {
    ...pre,
    schema: {
      tags, summary: 'Add a location', params: businessParams, body: json(createLocationRequestSchema),
      response: { 200: json(locationSchema), 201: json(locationSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createLocationRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (body.id) {
        const existing = await loadLocation(db, businessId, body.id);
        if (existing) return { status: 200, location: existing };
      }
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into location (id, business_id, name, type, town, address, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $7)`,
        [id, businessId, body.name, body.type ?? null, body.town ?? null, body.address ?? null, req.userId]);
      return { status: 201, location: (await loadLocation(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.location);
  });

  v1.patch('/businesses/:businessId/locations/:locationId', {
    ...pre,
    schema: {
      tags, summary: 'Update a location', params: locationParams, body: json(updateLocationRequestSchema),
      response: { 200: json(locationSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateLocationRequestSchema, req.body);
    const { businessId, locationId } = req.params as { businessId: string; locationId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (!UUID.test(locationId)) throw notFound('Location');
      return updateVersioned(db, {
        table: 'location', where: { id: locationId, business_id: businessId }, version: body.version,
        userId: req.userId!, what: 'Location',
        sets: pick(body, { name: 'name', type: 'type', town: 'town', address: 'address', isActive: 'is_active' }),
        load: () => loadLocation(db, businessId, locationId),
      });
    });
  });

  v1.delete('/businesses/:businessId/locations/:locationId', {
    ...pre,
    schema: { tags, summary: 'Archive a location', params: locationParams, response: { 200: json(locationSchema), ...common } },
  }, async (req) => {
    const { businessId, locationId } = req.params as { businessId: string; locationId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (!UUID.test(locationId)) throw notFound('Location');
      await db.query(
        `update location set archived_at = now(), updated_by = $3
         where id = $1 and business_id = $2 and archived_at is null`, [locationId, businessId, req.userId]);
      const location = await loadLocation(db, businessId, locationId);
      if (!location) throw notFound('Location');
      return location;
    });
  });

  // ---------------------------------------------------------------- setup checklist

  const itemParams = childParams('itemId');
  v1.get('/businesses/:businessId/checklist', {
    ...pre,
    schema: { tags, summary: 'Setup checklist items', params: businessParams, response: { 200: json(listOf(checklistItemSchema)), 401: common[401], 404: common[404] } },
  }, async (req) => run(req, async (db) => {
    const { businessId } = req.params as { businessId: string };
    await checkAccess(db, businessId, 'member');
    const { rows } = await db.query(
      `select ${CHECKLIST_COLS} from setup_checklist_item where business_id = $1 and archived_at is null
       order by created_at, id`, [businessId]);
    return { data: rows.map(toChecklistItem), nextCursor: null };
  }));

  v1.post('/businesses/:businessId/checklist', {
    ...pre,
    schema: {
      tags, summary: 'Add a checklist item', params: businessParams, body: json(createChecklistItemRequestSchema),
      response: { 200: json(checklistItemSchema), 201: json(checklistItemSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createChecklistItemRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (body.id) {
        const existing = await loadChecklistItem(db, businessId, body.id);
        if (existing) return { status: 200, item: existing };
      }
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into setup_checklist_item (id, business_id, title, due_date, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [id, businessId, body.title, body.dueDate ?? null, req.userId]);
      return { status: 201, item: (await loadChecklistItem(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.item);
  });

  v1.patch('/businesses/:businessId/checklist/:itemId', {
    ...pre,
    schema: {
      tags, summary: 'Tick, untick or edit a checklist item', params: itemParams, body: json(updateChecklistItemRequestSchema),
      response: { 200: json(checklistItemSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateChecklistItemRequestSchema, req.body);
    const { businessId, itemId } = req.params as { businessId: string; itemId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (!UUID.test(itemId)) throw notFound('Checklist item');
      const sets = pick(body, { title: 'title', dueDate: 'due_date' });
      if (body.done !== undefined) {
        const current = await loadChecklistItem(db, businessId, itemId);
        if (!current) throw notFound('Checklist item');
        if (body.done && !current.doneAt) Object.assign(sets, { done_at: new Date(), done_by: req.userId });
        if (!body.done) Object.assign(sets, { done_at: null, done_by: null });
      }
      return updateVersioned(db, {
        table: 'setup_checklist_item', where: { id: itemId, business_id: businessId }, version: body.version,
        userId: req.userId!, what: 'Checklist item', sets,
        load: () => loadChecklistItem(db, businessId, itemId),
      });
    });
  });
}
