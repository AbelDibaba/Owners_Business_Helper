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

/** The web app page of a record, for the bell and the Telegram "Open" button; null for other kinds. */
export function recordPath(businessId: string | null, recordType: string, recordId: string): string | null {
  const space = businessId ?? 'general';
  switch (recordType) {
    case 'task': return `/businesses/${space}/tasks/${recordId}`;
    case 'escalation': return `/businesses/${space}/escalations/${recordId}`;
    case 'money_entry': return `/businesses/${space}/money/${recordId}`;
    case 'contact': return `/contacts/${space}/${recordId}`;
    case 'pipeline_record': return `/businesses/${space}/shipments/${recordId}`;
    case 'purchase_order': return `/businesses/${space}/purchase-orders/${recordId}`;
    case 'unit': return `/businesses/${space}/units/${recordId}`;
    default: return null;
  }
}

// ----------------------------------------------------------------- Telegram and settings (Day 24)
// API_Documentation.md §2 `/me/telegram-link`, §10 `/notification-preferences`. Agreed on Day 24: one
// general setting per person (Telegram on or off, quiet hours in Addis Ababa time); linking Telegram
// turns it on; per-business and per-event settings are P2.

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour).');

export const quietHoursSchema = z
  .object({ from: clock, to: clock })
  .refine((q) => q.from !== q.to, { message: 'Quiet hours must start and end at different times.', path: ['to'] });
export type QuietHours = z.infer<typeof quietHoursSchema>;

export const notificationPrefsSchema = z.object({
  telegram: z.object({
    linked: z.boolean(),
    enabled: z.boolean(),
    /** The bot's username; null when the server has no bot set up. */
    bot: z.string().nullable(),
  }),
  quietHours: quietHoursSchema.nullable(),
});
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

export const updateNotificationPrefsSchema = z.object({
  telegramEnabled: z.boolean(),
  quietHours: quietHoursSchema.nullable(),
});
export type UpdateNotificationPrefs = z.infer<typeof updateNotificationPrefsSchema>;

export const telegramLinkSchema = z.object({
  code: z.string(),
  url: z.string(),
  expiresAt: z.string(),
});
export type TelegramLink = z.infer<typeof telegramLinkSchema>;
