// Pipelines and stages (PRD principle 3, PIP-1; API_Documentation.md §7 "Pipelines";
// Database_Design.md `pipeline_def`, `pipeline_stage`). Agreed on Day 16:
//   * members read pipelines; only the owner adds, changes or archives them (row-level rules too);
//   * each pipeline has its own code prefix (SH-012);
//   * ready-made "Import from China" and "Local assembler" come from the Import and sales template
//     (private.add_ready_made_pipeline); adding one that is already there returns it;
//   * replacing the stage list keeps the ids sent, adds new stages and archives the ones left out,
//     so stage history stays; when no stage is marked final, the last one is.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  createPipelineRequestSchema,
  listOf,
  pipelineListQuerySchema,
  pipelineSchema,
  pipelineStageSchema,
  replaceStagesRequestSchema,
  updatePipelineRequestSchema,
  type Pipeline,
  type PipelineStage,
  type StageInput,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { withUser } from '../db.ts';
import { HttpError, notFound, parse } from '../http.ts';
import { UUID, businessParams, checkAccess, common, conflict, iso, json, updateVersioned, type Db } from './common.ts';

const toStage = (r: any): PipelineStage => ({
  id: r.id,
  name: r.name,
  sortOrder: r.sort_order,
  maxDays: r.max_days,
  isOptional: r.is_optional,
  isFinal: r.is_final,
  requiredDocTypes: r.required_doc_types ?? [],
  appliesToSourcing: r.applies_to_sourcing ?? [],
  archivedAt: iso(r.archived_at),
});

async function loadStages(db: Db, pipelineIds: string[]) {
  const { rows } = await db.query(
    `select id, pipeline_def_id, name, sort_order, max_days, is_optional, is_final, required_doc_types, applies_to_sourcing,
            archived_at
     from pipeline_stage where pipeline_def_id = any($1) and archived_at is null
     order by sort_order, created_at`, [pipelineIds]);
  const by = new Map<string, PipelineStage[]>();
  for (const r of rows) by.set(r.pipeline_def_id, [...(by.get(r.pipeline_def_id) ?? []), toStage(r)]);
  return by;
}

async function listPipelines(db: Db, businessId: string, includeArchived: boolean, onlyId?: string) {
  const { rows } = await db.query(
    `select id, business_id, name, record_label, code_prefix, version, archived_at, created_at
     from pipeline_def
     where business_id = $1 and ($2 or archived_at is null) and ($3::uuid is null or id = $3)
     order by archived_at nulls first, created_at, name`, [businessId, includeArchived, onlyId ?? null]);
  const stages = await loadStages(db, rows.map((r) => r.id));
  return rows.map((r): Pipeline => ({
    id: r.id, businessId: r.business_id, name: r.name, recordLabel: r.record_label, codePrefix: r.code_prefix,
    stages: stages.get(r.id) ?? [], version: r.version, archivedAt: iso(r.archived_at),
  }));
}

const loadPipeline = async (db: Db, businessId: string, id: string) =>
  UUID.test(id) ? (await listPipelines(db, businessId, true, id))[0] ?? null : null;

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

/** Stage names must differ within a pipeline (case and spaces ignored). */
function checkNames(stages: StageInput[]) {
  const seen = new Set<string>();
  stages.forEach((s, i) => {
    const key = s.name.trim().toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) throw fieldError(`stages.${i}.name`, 'Two stages have the same name');
    seen.add(key);
  });
}

/** When no stage is marked final, the last one is. */
const withFinal = (stages: StageInput[]) =>
  stages.some((s) => s.isFinal) ? stages : stages.map((s, i) => ({ ...s, isFinal: i === stages.length - 1 }));

async function insertStage(db: Db, pipelineId: string, s: StageInput, sortOrder: number, me: string) {
  await db.query(
    `insert into pipeline_stage (id, pipeline_def_id, name, sort_order, max_days, is_optional, is_final, required_doc_types,
                                 applies_to_sourcing, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
    [uuidv7(), pipelineId, s.name, sortOrder, s.maxDays ?? null, s.isOptional ?? false, s.isFinal ?? false,
     s.requiredDocTypes?.length ? s.requiredDocTypes : null, s.appliesToSourcing?.length ? s.appliesToSourcing : null, me]);
}

export function pipelineRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Pipelines'];
  const pipelineParams = {
    type: 'object',
    properties: { businessId: { type: 'string', format: 'uuid' }, pipelineId: { type: 'string', format: 'uuid' } },
  };

  v1.get('/businesses/:businessId/pipelines', {
    ...pre,
    schema: {
      tags, summary: 'Pipelines of a business with their stages', description: 'Members read; `includeArchived=true` adds archived ones.',
      params: businessParams, querystring: json(pipelineListQuerySchema, 'input'), response: { 200: json(listOf(pipelineSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(pipelineListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      return { data: await listPipelines(db, businessId, q.includeArchived ?? false), nextCursor: null };
    });
  });

  v1.post('/businesses/:businessId/pipelines', {
    ...pre,
    schema: {
      tags, summary: 'Add a pipeline (owner)',
      description: '`{ readyMade: "import_from_china" | "local_assembler" }` adds a ready-made one with its stages (returns it ' +
        'with 200 when it is already there), or send `name`, `recordLabel`, `codePrefix` and `stages`.',
      params: businessParams, body: json(createPipelineRequestSchema),
      response: { 200: json(pipelineSchema), 201: json(pipelineSchema), ...common },
    },
  }, async (req, reply) => {
    const body = parse(createPipelineRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if ('readyMade' in body) {
        const { rows: [spec] } = await db.query(
          `select config -> 'readyMadePipelines' -> $1 as spec from template where id = '01930000-0000-7000-8000-000000000001'`,
          [body.readyMade]);
        const { rows: [existing] } = await db.query(
          `select id from pipeline_def where business_id = $1 and name = $2 and code_prefix = $3 and archived_at is null limit 1`,
          [businessId, spec.spec.name, spec.spec.codePrefix]);
        if (existing) return { status: 200, pipeline: (await loadPipeline(db, businessId, existing.id))! };
        const { rows: [added] } = await db.query(`select private.add_ready_made_pipeline($1, $2, $3) as id`, [businessId, body.readyMade, me]);
        return { status: 201, pipeline: (await loadPipeline(db, businessId, added.id))! };
      }
      if (body.id) {
        const existing = await loadPipeline(db, businessId, body.id);
        if (existing) return { status: 200, pipeline: existing };
      }
      checkNames(body.stages);
      const id = body.id ?? uuidv7();
      await db.query(
        `insert into pipeline_def (id, business_id, name, record_label, code_prefix, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $6)`,
        [id, businessId, body.name, body.recordLabel ?? null, body.codePrefix, me]);
      for (const [i, s] of withFinal(body.stages).entries()) await insertStage(db, id, s, i + 1, me);
      return { status: 201, pipeline: (await loadPipeline(db, businessId, id))! };
    });
    return reply.code(result.status).send(result.pipeline);
  });

  v1.patch('/businesses/:businessId/pipelines/:pipelineId', {
    ...pre,
    schema: {
      tags, summary: 'Rename, change the code prefix, or archive a pipeline (owner)',
      description: 'A new code prefix applies to records created afterwards. `archived: true` hides it from new records.',
      params: pipelineParams, body: json(updatePipelineRequestSchema), response: { 200: json(pipelineSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updatePipelineRequestSchema, req.body);
    const { businessId, pipelineId } = req.params as { businessId: string; pipelineId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const current = await loadPipeline(db, businessId, pipelineId);
      if (!current) throw notFound('Pipeline');
      const sets: Record<string, unknown> = {};
      if (body.name !== undefined) sets.name = body.name;
      if (body.recordLabel !== undefined) sets.record_label = body.recordLabel;
      if (body.codePrefix !== undefined) sets.code_prefix = body.codePrefix;
      if (body.archived !== undefined) sets.archived_at = body.archived ? new Date() : null;
      return updateVersioned(db, {
        table: 'pipeline_def', where: { id: pipelineId }, version: body.version, userId: me, what: 'Pipeline', sets,
        load: () => loadPipeline(db, businessId, pipelineId),
      });
    });
  });

  v1.get('/businesses/:businessId/pipelines/:pipelineId/stages', {
    ...pre,
    schema: { tags, summary: 'The stages of a pipeline, in order', params: pipelineParams, response: { 200: json(listOf(pipelineStageSchema)), ...common } },
  }, async (req) => {
    const { businessId, pipelineId } = req.params as { businessId: string; pipelineId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const pipeline = await loadPipeline(db, businessId, pipelineId);
      if (!pipeline) throw notFound('Pipeline');
      return { data: pipeline.stages, nextCursor: null };
    });
  });

  v1.put('/businesses/:businessId/pipelines/:pipelineId/stages', {
    ...pre,
    schema: {
      tags, summary: 'Replace the ordered stage list (owner)',
      description: 'Send every stage in order: `id` for existing ones, none for new ones. Stages left out are archived, so history ' +
        'keeps them. `version` is the pipeline\'s; someone else\'s change in between answers 409 VERSION_CONFLICT.',
      params: pipelineParams, body: json(replaceStagesRequestSchema), response: { 200: json(pipelineSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(replaceStagesRequestSchema, req.body);
    const { businessId, pipelineId } = req.params as { businessId: string; pipelineId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const current = await loadPipeline(db, businessId, pipelineId);
      if (!current) throw notFound('Pipeline');
      checkNames(body.stages);
      const known = new Set(current.stages.map((s) => s.id));
      body.stages.forEach((s, i) => {
        if (s.id && !known.has(s.id)) throw fieldError(`stages.${i}.id`, 'Not a stage of this pipeline');
      });
      // Claims the pipeline's version first, so two people editing the list never mix their changes.
      await updateVersioned(db, {
        table: 'pipeline_def', where: { id: pipelineId }, version: body.version, userId: me, what: 'Pipeline', sets: {},
        load: () => loadPipeline(db, businessId, pipelineId),
      });
      const kept = new Set(body.stages.flatMap((s) => (s.id ? [s.id] : [])));
      const removed = current.stages.filter((s) => !kept.has(s.id)).map((s) => s.id);
      if (removed.length) {
        await db.query(`update pipeline_stage set archived_at = now(), updated_by = $2 where id = any($1)`, [removed, me]);
      }
      for (const [i, s] of withFinal(body.stages).entries()) {
        if (s.id) {
          await db.query(
            // Required documents and sourcing types left out keep their values (the screens do not edit them yet).
            `update pipeline_stage set name = $2, sort_order = $3, max_days = $4, is_optional = $5, is_final = $6,
                                       required_doc_types = case when $10 then $7 else required_doc_types end,
                                       applies_to_sourcing = case when $11 then $8 else applies_to_sourcing end, updated_by = $9
             where id = $1`,
            [s.id, s.name, i + 1, s.maxDays ?? null, s.isOptional ?? false, s.isFinal ?? false,
             s.requiredDocTypes?.length ? s.requiredDocTypes : null, s.appliesToSourcing?.length ? s.appliesToSourcing : null, me,
             s.requiredDocTypes !== undefined, s.appliesToSourcing !== undefined]);
        } else {
          await insertStage(db, pipelineId, s, i + 1, me);
        }
      }
      return (await loadPipeline(db, businessId, pipelineId))!;
    });
  });
}
