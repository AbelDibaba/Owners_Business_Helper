// Owner dashboard (API_Documentation.md §3 `/dashboard/today`, `/dashboard/money`; PRD "Today screen").
// Agreed on Day 21: Waiting for me, Due and overdue (tasks due today or earlier, shipments past or
// within 2 days of a stage's day limit, documents expiring within 30 days), Money today in ETB per
// business and channel, and a "Where I am" location that narrows it.
import { z } from 'zod';
import { prioritySchema } from './escalations.ts';
import { MONEY_CHANNELS } from './money.ts';
import { UNIT_STATUSES } from './units.ts';

const id = z.uuid();
const name = z.object({ id, name: z.string().nullable() });

export const dashboardQuerySchema = z.object({
  businessId: id.optional(),
  /** "Where I am": narrows the lists to that location's business (and money and units to the location). */
  locationId: id.optional(),
});
export type DashboardQuery = z.input<typeof dashboardQuerySchema>;

export const waitingItemSchema = z.object({
  type: z.literal('escalation'),
  id,
  businessId: id,
  businessName: z.string(),
  code: z.string().nullable(),
  title: z.string(),
  priority: prioritySchema,
  /** Shown only to people who can see money in that business. */
  amount: z.object({ amount: z.string(), currency: z.string() }).nullable(),
  raisedBy: name.nullable(),
  createdAt: z.string(),
});
export type WaitingItem = z.infer<typeof waitingItemSchema>;

const dueBase = {
  id,
  /** Null for a General task. */
  businessId: id.nullable(),
  businessName: z.string().nullable(),
  title: z.string(),
  /** True when the date has passed (Addis Ababa date). */
  overdue: z.boolean(),
};
export const dueItemSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('task'), ...dueBase, dueDate: z.iso.date(), priority: prioritySchema, assignee: name.nullable() }),
  z.object({
    type: z.literal('stage_limit'), ...dueBase, code: z.string(), stage: z.string(),
    /** The day the stage's limit (`maxDays`) runs out. */
    limitDate: z.iso.date(),
  }),
  z.object({
    type: z.literal('document'), ...dueBase, expiryDate: z.iso.date(),
    recordType: z.string().nullable(), recordId: id.nullable(),
  }),
]);
export type DueItem = z.infer<typeof dueItemSchema>;

export const todayResponseSchema = z.object({
  /** Today in Addis Ababa. */
  date: z.iso.date(),
  /** Today in the Ethiopian calendar, `yyyy-mm-dd` (API §1 "Dates"). */
  etDate: z.string(),
  waitingForMe: z.array(waitingItemSchema),
  dueAndOverdue: z.array(dueItemSchema),
});
export type TodayResponse = z.infer<typeof todayResponseSchema>;

export const moneyTodayQuerySchema = z.object({
  /** Defaults to today (Addis Ababa). */
  date: z.iso.date().optional(),
  businessId: id.optional(),
  locationId: id.optional(),
});
export type MoneyTodayQuery = z.input<typeof moneyTodayQuerySchema>;

const etb = z.string(); // decimal string, ETB
export const moneyChannelTotalSchema = z.object({ channel: z.enum(MONEY_CHANNELS), in: etb, out: etb });
export const moneyBusinessTotalSchema = z.object({
  businessId: id,
  businessName: z.string(),
  /** True when the person can't see money here: the totals are of the entries they recorded. */
  ownEntriesOnly: z.boolean(),
  in: etb,
  out: etb,
  balance: etb,
  /** Channels with any money that day. */
  channels: z.array(moneyChannelTotalSchema),
});
export const moneyTodayResponseSchema = z.object({
  date: z.iso.date(),
  currency: z.literal('ETB'),
  businesses: z.array(moneyBusinessTotalSchema),
});
export type MoneyTodayResponse = z.infer<typeof moneyTodayResponseSchema>;
export type MoneyBusinessTotal = z.infer<typeof moneyBusinessTotalSchema>;

// ---------------------------------------------------------------- business cards (Day 22)
export const businessCardsQuerySchema = dashboardQuerySchema;

export const businessCardSchema = z.object({
  businessId: id,
  businessName: z.string(),
  /** Null when the module is off. */
  openEscalations: z.number().int().nullable(),
  /** Tasks due before today: the owner counts every task, others their own. Null when tasks are off. */
  overdueTasks: z.number().int().nullable(),
  /** Monday to today, in ETB. Null when money is off or the person neither records nor sees money here. */
  moneyThisWeek: z.object({ from: z.iso.date(), in: etb, out: etb, balance: etb, ownEntriesOnly: z.boolean() }).nullable(),
  /** Setup checklist items done and in all (0 of 0 when there is none). */
  checklist: z.object({ done: z.number().int(), total: z.number().int() }),
  /** Documents expiring within 30 days, expired ones included. */
  documentsExpiring: z.number().int(),
  /** Null when pipelines are off. */
  shipments: z.object({
    active: z.number().int(),
    /** Active shipments per current stage, in stage order (no stage yet: stage null). */
    byStage: z.array(z.object({ pipelineName: z.string(), stage: z.string().nullable(), count: z.number().int() })),
    /** Totals of their open purchase orders per currency; null for people who can't see money. */
    tiedUp: z.array(z.object({ amount: z.string(), currency: z.string() })).nullable(),
  }).nullable(),
  /** Units per status (archived left out). Null when units are off. */
  units: z.record(z.enum(UNIT_STATUSES), z.number().int()).nullable(),
});
export type BusinessCard = z.infer<typeof businessCardSchema>;

export const businessCardsResponseSchema = z.object({
  date: z.iso.date(),
  etDate: z.string(),
  businesses: z.array(businessCardSchema),
});
export type BusinessCardsResponse = z.infer<typeof businessCardsResponseSchema>;
