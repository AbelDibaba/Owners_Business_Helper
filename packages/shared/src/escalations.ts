import { z } from 'zod';

// Escalations, decisions and the activity feed (API_Documentation.md §6, §10; PRD ESC-1, ESC-2, ACT-1).

export const ESCALATION_TYPES = ['approval', 'problem', 'big_debtor', 'info'] as const;
export const escalationTypeSchema = z.enum(ESCALATION_TYPES);
export const ESCALATION_STATUSES = ['open', 'approved', 'rejected', 'converted', 'closed'] as const;
export const escalationStatusSchema = z.enum(ESCALATION_STATUSES);
/** Shared by escalations and tasks (agreed on Day 8). */
export const PRIORITIES = ['normal', 'high', 'urgent'] as const;
export const prioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof prioritySchema>;
export const DECISIONS = ['approve', 'reject', 'comment', 'convert_to_task'] as const;
export const decisionSchema = z.enum(DECISIONS);

const id = z.uuid();
/** Money as a string to avoid rounding (API_Documentation.md §1 "Money"). */
export const amountString = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, 'Use a number like 125000 or 125000.50');
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code, e.g. ETB');
export const moneySchema = z.object({ amount: z.string(), currency: z.string() });
const person = z.object({ id, name: z.string().nullable() });

export const escalationSchema = z.object({
  id,
  businessId: id,
  code: z.string().nullable(),
  type: escalationTypeSchema.nullable(),
  title: z.string(),
  description: z.string().nullable(),
  /** null when there is no amount, or when the user may not see money. */
  amount: moneySchema.nullable(),
  priority: prioritySchema,
  status: escalationStatusSchema,
  raisedBy: person.nullable(),
  decidedBy: person.nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Escalation = z.infer<typeof escalationSchema>;

export const createEscalationRequestSchema = z.object({
  id: id.optional(),
  type: escalationTypeSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  amount: amountString.nullable().optional(),
  currency: currencySchema.optional(),
  priority: prioritySchema.optional(),
});
export type CreateEscalationRequest = z.infer<typeof createEscalationRequestSchema>;

export const updateEscalationRequestSchema = z.object({
  version: z.number().int(),
  type: escalationTypeSchema.optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  amount: amountString.nullable().optional(),
  currency: currencySchema.optional(),
  priority: prioritySchema.optional(),
});
export type UpdateEscalationRequest = z.infer<typeof updateEscalationRequestSchema>;

export const escalationListQuerySchema = z.object({
  status: escalationStatusSchema.optional(),
  type: escalationTypeSchema.optional(),
  priority: prioritySchema.optional(),
  raisedBy: z.literal('me').optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type EscalationListQuery = z.infer<typeof escalationListQuerySchema>;

export const createTaskFromEscalationSchema = z.object({
  title: z.string().trim().min(1).max(200),
  assigneeUserId: id.nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  priority: prioritySchema.optional(),
});

export const decisionRequestSchema = z.object({
  version: z.number().int(),
  decision: decisionSchema,
  note: z.string().trim().max(4000).nullable().optional(),
  createTask: createTaskFromEscalationSchema.optional(),
});
export type DecisionRequest = z.infer<typeof decisionRequestSchema>;

/** The task made by a decision; tasks get their full shape on Day 9. */
export const createdTaskSchema = z.object({
  id,
  title: z.string(),
  assigneeUserId: id.nullable(),
  dueDate: z.string().nullable(),
  priority: z.string().nullable(),
  status: z.string(),
});
export type CreatedTask = z.infer<typeof createdTaskSchema>;

export const decisionResponseSchema = z.object({ escalation: escalationSchema, task: createdTaskSchema.nullable() });
export type DecisionResponse = z.infer<typeof decisionResponseSchema>;

export const activitySchema = z.object({
  id,
  recordType: z.string(),
  recordId: id,
  action: z.string(),
  summary: z.string().nullable(),
  actor: person.nullable(),
  /** How the news came (PRD ACT-1, Day 20): the owner, staff, an outside party by phone or directly. */
  source: z.object({
    type: z.enum(['owner', 'staff', 'outside_by_phone', 'outside_direct', 'system']).nullable(),
    contact: person.nullable(),
  }),
  createdAt: z.string(),
});
export type Activity = z.infer<typeof activitySchema>;

export const activityListQuerySchema = z.object({
  recordType: z.string().max(40).optional(),
  recordId: id.optional(),
  /** `outside`: only entries by or from outside parties. */
  actorType: z.enum(['outside']).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
