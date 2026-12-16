import { z } from 'zod';
import { prioritySchema } from './escalations.ts';

// Tasks (API_Documentation.md §6 "Tasks"; Database_Design.md `task`; PRD TSK-1, ESC-2).
// Status values and role scope were agreed on Day 9.

export const TASK_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;
/** Statuses that still need work ("my tasks", overdue). */
export const UNFINISHED_TASK_STATUSES = ['open', 'in_progress'] as const;
export const TASK_DUE_FILTERS = ['today', 'overdue', 'week'] as const;
/** The path segment for the owner's General space (tasks not tied to a business). */
export const GENERAL = 'general';

const id = z.uuid();
const person = z.object({ id, name: z.string().nullable() });

export const taskSchema = z.object({
  id,
  /** null = the owner's General space. */
  businessId: id.nullable(),
  title: z.string(),
  description: z.string().nullable(),
  assignee: person.nullable(),
  dueDate: z.string().nullable(),
  priority: prioritySchema,
  status: taskStatusSchema,
  /** Due date has passed (Addis Ababa date) and the task is not finished. */
  overdue: z.boolean(),
  sourceEscalation: z.object({ id, code: z.string().nullable() }).nullable(),
  completedAt: z.string().nullable(),
  createdBy: person.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Task = z.infer<typeof taskSchema>;

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(4000).nullable().optional();

export const createTaskRequestSchema = z.object({
  id: id.optional(),
  title,
  description,
  assigneeUserId: id.nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  priority: prioritySchema.optional(),
});
export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const updateTaskRequestSchema = z.object({
  version: z.number().int(),
  title: title.optional(),
  description,
  assigneeUserId: id.nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  priority: prioritySchema.optional(),
  status: taskStatusSchema.optional(),
});
export type UpdateTaskRequest = z.infer<typeof updateTaskRequestSchema>;

export const completeTaskRequestSchema = z.object({
  version: z.number().int(),
  note: z.string().trim().max(4000).nullable().optional(),
});
export type CompleteTaskRequest = z.infer<typeof completeTaskRequestSchema>;

export const taskListQuerySchema = z.object({
  /** `me` or a user id. */
  assignee: z.union([z.literal('me'), id]).optional(),
  /** One status or a comma list, e.g. `open,in_progress`. */
  status: z
    .string()
    .max(60)
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(taskStatusSchema).min(1))
    .optional(),
  /** Unfinished tasks due today, overdue, or due within the next 7 days. */
  due: z.enum(TASK_DUE_FILTERS).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
/** What a client sends (status as a comma list). */
export type TaskListQuery = {
  assignee?: string;
  status?: string;
  due?: (typeof TASK_DUE_FILTERS)[number];
  limit?: number;
  cursor?: string;
};
