import { z } from 'zod';

// Pipelines and stages (PRD principle 3, PIP-1; API_Documentation.md §7; Database_Design.md
// `pipeline_def`, `pipeline_stage`). Agreed on Day 16: each pipeline has its own code prefix; two
// ready-made pipelines ("Import from China", "Local assembler"); one stage name in any language;
// stages left out of a new list are archived, never deleted. Only the owner changes them.

const id = z.uuid();

export const READY_MADE_PIPELINES = ['import_from_china', 'local_assembler'] as const;
export const readyMadePipelineSchema = z.enum(READY_MADE_PIPELINES);
export type ReadyMadePipeline = z.infer<typeof readyMadePipelineSchema>;

export const SOURCING_TYPES = ['import', 'local_purchase', 'other'] as const;
export const sourcingTypeSchema = z.enum(SOURCING_TYPES);

export const pipelineStageSchema = z.object({
  id,
  name: z.string(),
  sortOrder: z.number().int(),
  /** Alert when a record stays longer than this many days (PIP-2). */
  maxDays: z.number().int().nullable(),
  isOptional: z.boolean(),
  isFinal: z.boolean(),
  requiredDocTypes: z.array(z.string()),
  /** Sourcing types the stage applies to; empty = all. */
  appliesToSourcing: z.array(sourcingTypeSchema),
  archivedAt: z.string().nullable(),
});
export type PipelineStage = z.infer<typeof pipelineStageSchema>;

export const pipelineSchema = z.object({
  id,
  businessId: id,
  name: z.string(),
  /** What one case is called, e.g. "Shipment". */
  recordLabel: z.string().nullable(),
  /** Start of its records' codes, e.g. "SH" for SH-012. */
  codePrefix: z.string().nullable(),
  /** The active stages, in order. */
  stages: z.array(pipelineStageSchema),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Pipeline = z.infer<typeof pipelineSchema>;

const name = z.string().trim().min(1).max(80);
const recordLabel = z.string().trim().max(40).nullable().optional();
const codePrefix = z.string().trim().toUpperCase().regex(/^[A-Z]{1,4}$/, 'Use 1 to 4 letters, e.g. SH');

export const stageInputSchema = z.object({
  /** An existing stage of this pipeline; left out for a new one. */
  id: id.optional(),
  name,
  maxDays: z.number().int().min(1).max(3650).nullable().optional(),
  isOptional: z.boolean().optional(),
  isFinal: z.boolean().optional(),
  requiredDocTypes: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  appliesToSourcing: z.array(sourcingTypeSchema).optional(),
});
export type StageInput = z.infer<typeof stageInputSchema>;

/** Either a ready-made pipeline, or the owner's own with its stages. */
export const createPipelineRequestSchema = z.union([
  z.object({ id: id.optional(), readyMade: readyMadePipelineSchema }),
  z.object({
    id: id.optional(),
    name,
    recordLabel,
    codePrefix,
    stages: z.array(stageInputSchema).min(1).max(40),
  }),
]);
export type CreatePipelineRequest = z.infer<typeof createPipelineRequestSchema>;

export const updatePipelineRequestSchema = z.object({
  version: z.number().int(),
  name: name.optional(),
  recordLabel,
  codePrefix: codePrefix.optional(),
  /** true archives the pipeline (its records keep it). */
  archived: z.boolean().optional(),
});
export type UpdatePipelineRequest = z.infer<typeof updatePipelineRequestSchema>;

export const replaceStagesRequestSchema = z.object({
  /** The pipeline's version when the list was opened. */
  version: z.number().int(),
  stages: z.array(stageInputSchema).min(1).max(40),
});
export type ReplaceStagesRequest = z.infer<typeof replaceStagesRequestSchema>;

export const pipelineListQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
export type PipelineListQuery = z.input<typeof pipelineListQuerySchema>;
