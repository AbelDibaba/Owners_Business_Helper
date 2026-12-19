// In-app notifications and following records (API_Documentation.md §10 `/notifications`,
// `/followers`; PRD ACT-3 and the per-record part of ACT-4). Agreed on Day 23: a bell with the unread
// count and a Notifications page; the owner follows every record by default, the creator and a task's
// assignee automatically; new notifications are pushed live over the WebSocket.
import { z } from 'zod';
import { activitySchema } from './escalations.ts';

const id = z.uuid();

export const notificationSchema = z.object({
  id,
  businessId: id.nullable(),
  businessName: z.string().nullable(),
  /** Plain-English text (also used by Telegram and email); the app shows `activity` in its language. */
  title: z.string(),
  body: z.string().nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
  /** The entry it is about; null if it is gone or the person can no longer see it. */
  activity: activitySchema.nullable(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationListQuerySchema = z.object({
  unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().max(20).optional(),
});
export type NotificationListQuery = z.input<typeof notificationListQuerySchema>;

export const notificationListSchema = z.object({
  data: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
  unreadCount: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const readAllResponseSchema = z.object({ updated: z.number().int(), unreadCount: z.literal(0) });

export const FOLLOW_LEVELS = ['all', 'outside_only', 'none'] as const;
export const followLevelSchema = z.enum(FOLLOW_LEVELS);
export type FollowLevel = z.infer<typeof followLevelSchema>;

/** Records that can be followed (the ones with a history). */
export const FOLLOWABLE = ['task', 'escalation', 'money_entry', 'contact', 'pipeline_record', 'purchase_order', 'unit'] as const;

export const followStatusSchema = z.object({
  recordType: z.enum(FOLLOWABLE),
  recordId: id,
  level: followLevelSchema,
  /** True while followed as the owner, the creator or a task's assignee without having chosen. */
  automatic: z.boolean(),
});
export type FollowStatus = z.infer<typeof followStatusSchema>;

export const setFollowRequestSchema = z.object({ level: followLevelSchema });
export type SetFollowRequest = z.infer<typeof setFollowRequestSchema>;
