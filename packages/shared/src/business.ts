import { z } from 'zod';

// Businesses, templates, modules, locations and the setup checklist
// (API_Documentation.md §4; PRD BUS-1, BUS-2, BUS-3, CHK-1).

/** MVP modules a business can switch on or off (Database_Design.md `business_module`). */
export const MODULES = [
  'escalations',
  'tasks',
  'money',
  'contacts',
  'documents',
  'notes',
  'calendar',
  'reports',
  'pipelines',
  'units',
] as const;
export const moduleSchema = z.enum(MODULES);
export type Module = z.infer<typeof moduleSchema>;

export const BUSINESS_STATUSES = ['registering', 'active', 'paused', 'closed'] as const;
export const businessStatusSchema = z.enum(BUSINESS_STATUSES);
export const RUN_MODES = ['managed', 'owner_run'] as const;
export const runModeSchema = z.enum(RUN_MODES);

/**
 * Business colours (Database_Design.md `business.color`). They tell businesses apart and never
 * show status, so none of them is red, amber or green.
 */
export const BUSINESS_COLORS = ['blue', 'magenta', 'teal', 'violet', 'brown', 'indigo', 'olive', 'slate'] as const;
export const businessColorSchema = z.enum(BUSINESS_COLORS);
export type BusinessColor = z.infer<typeof businessColorSchema>;

/** The app's business icon list (`business.icon`); the web app draws each key. */
export const BUSINESS_ICONS = ['building', 'bajaj', 'bottle', 'bank', 'store', 'truck', 'factory', 'briefcase'] as const;
export const businessIconSchema = z.enum(BUSINESS_ICONS);
export type BusinessIcon = z.infer<typeof businessIconSchema>;

/** Above this amount (ETB), approving needs hold-to-confirm unless the business sets its own. */
export const DEFAULT_HOLD_TO_CONFIRM_ABOVE = 500_000;

/** Suggested location types; any short text is accepted. */
export const LOCATION_TYPES = ['showroom', 'warehouse', 'store', 'office'] as const;

const id = z.uuid();
const isoDate = z.iso.date(); // YYYY-MM-DD
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const fiscalYearStart = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/, 'Use MM-DD, e.g. 07-08');

// ---------------------------------------------------------------- responses

export const templateSchema = z.object({
  id,
  name: z.string(),
  description: z.string().nullable(),
  sector: z.string().nullable(),
  builtIn: z.boolean(),
  modules: z.array(moduleSchema),
  checklist: z.array(z.string()),
});
export type Template = z.infer<typeof templateSchema>;

export const businessSchema = z.object({
  id,
  name: z.string(),
  sector: z.string().nullable(),
  templateId: id.nullable(),
  runMode: runModeSchema.nullable(),
  status: businessStatusSchema,
  tin: z.string().nullable(),
  licenseNo: z.string().nullable(),
  fiscalYearStart: z.string().nullable(),
  color: businessColorSchema,
  icon: businessIconSchema,
  settings: z.object({
    /** Approving an item above this amount (ETB) needs hold-to-confirm. */
    holdToConfirmAbove: z.number().nonnegative(),
  }),
  version: z.number().int(),
  createdAt: z.string(),
  archivedAt: z.string().nullable(),
});
export type Business = z.infer<typeof businessSchema>;

export const businessModuleSchema = z.object({ module: moduleSchema, enabled: z.boolean() });
export type BusinessModule = z.infer<typeof businessModuleSchema>;

export const locationSchema = z.object({
  id,
  name: z.string(),
  type: z.string().nullable(),
  town: z.string().nullable(),
  address: z.string().nullable(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type Location = z.infer<typeof locationSchema>;

export const checklistItemSchema = z.object({
  id,
  title: z.string(),
  dueDate: z.string().nullable(),
  doneAt: z.string().nullable(),
  doneBy: id.nullable(),
  version: z.number().int(),
});
export type ChecklistItem = z.infer<typeof checklistItemSchema>;

/** List responses: `{ data, nextCursor }` (API_Documentation.md §1 "Lists"). */
export const listOf = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), nextCursor: z.string().nullable() });

// ---------------------------------------------------------------- requests

export const createLocationRequestSchema = z.object({
  id: id.optional(),
  name: text(120),
  type: optionalText(40),
  town: optionalText(80),
  address: optionalText(200),
});
export type CreateLocationRequest = z.infer<typeof createLocationRequestSchema>;

export const updateLocationRequestSchema = z.object({
  version: z.number().int(),
  name: text(120).optional(),
  type: optionalText(40),
  town: optionalText(80),
  address: optionalText(200),
  isActive: z.boolean().optional(),
});
export type UpdateLocationRequest = z.infer<typeof updateLocationRequestSchema>;

export const createBusinessRequestSchema = z.object({
  id: id.optional(),
  name: text(120),
  sector: optionalText(80),
  templateId: id.optional(),
  /** Already trading: start as active instead of registering. */
  alreadyOperating: z.boolean().optional(),
  runMode: runModeSchema.optional(),
  tin: optionalText(40),
  licenseNo: optionalText(60),
  fiscalYearStart: fiscalYearStart.optional(),
  color: businessColorSchema.optional(),
  icon: businessIconSchema.optional(),
  locations: z.array(createLocationRequestSchema.omit({ id: true })).max(20).optional(),
});
export type CreateBusinessRequest = z.infer<typeof createBusinessRequestSchema>;

export const updateBusinessRequestSchema = z.object({
  version: z.number().int(),
  name: text(120).optional(),
  sector: optionalText(80),
  runMode: runModeSchema.nullable().optional(),
  status: businessStatusSchema.optional(),
  tin: optionalText(40),
  licenseNo: optionalText(60),
  fiscalYearStart: fiscalYearStart.nullable().optional(),
  color: businessColorSchema.optional(),
  icon: businessIconSchema.optional(),
  /** Merged into the stored settings; keys left out keep their value. */
  settings: z.object({ holdToConfirmAbove: z.number().nonnegative().max(1e12).optional() }).optional(),
});
export type UpdateBusinessRequest = z.infer<typeof updateBusinessRequestSchema>;

export const updateModulesRequestSchema = z.object({
  modules: z.array(businessModuleSchema).min(1),
});
export type UpdateModulesRequest = z.infer<typeof updateModulesRequestSchema>;

export const createChecklistItemRequestSchema = z.object({
  id: id.optional(),
  title: text(200),
  dueDate: isoDate.nullable().optional(),
});
export type CreateChecklistItemRequest = z.infer<typeof createChecklistItemRequestSchema>;

export const updateChecklistItemRequestSchema = z.object({
  version: z.number().int(),
  done: z.boolean().optional(),
  title: text(200).optional(),
  dueDate: isoDate.nullable().optional(),
});
export type UpdateChecklistItemRequest = z.infer<typeof updateChecklistItemRequestSchema>;
