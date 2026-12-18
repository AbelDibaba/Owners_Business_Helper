// Owner dashboard (API_Documentation.md §3 `/dashboard/today`, `/dashboard/money`; PRD "Owner
// dashboard": Today screen). Agreed on Day 21:
// - Waiting for me: open escalations in businesses where the person decides (owner or escalations.approve).
// - Due and overdue: tasks due today or earlier (the owner sees every business's tasks, others the tasks
//   assigned to them), shipments past or within 2 days of their stage's `maxDays`, documents expiring
//   within 30 days (expired ones included).
// - Money today: ETB totals (`amount_etb`) per business and channel. Without money visibility the
//   database returns only the person's own entries, so the totals are theirs (`ownEntriesOnly`).
// - "Where I am": a location narrows the lists to its business, and money to that location.
// Business cards (Day 22, `/dashboard/businesses`): per business, open escalations, overdue tasks, money
// this week (Monday to today), setup checklist progress, documents expiring; with pipelines on, active
// shipments per current stage and the open orders' totals per currency (money-seers only); with units
// on, units per status.
// Everything is read under the person's own database rules (RLS), like every other read.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  MONEY_CHANNELS, UNIT_STATUSES, businessCardsQuerySchema, businessCardsResponseSchema, dashboardQuerySchema, etDate, moneyTodayQuerySchema, moneyTodayResponseSchema, todayResponseSchema,
  type BusinessCard, type DueItem, type MoneyBusinessTotal, type UnitStatus, type WaitingItem,
} from '@obh/shared';
import { withUser } from '../db.ts';
import { notFound, parse } from '../http.ts';
import { common, json, type Db } from './common.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;
const STAGE_WARN_DAYS = 2;
const EXPIRY_DAYS = 30;

/** The businesses the person works in (outside parties left out), narrowed by business or location. */
async function scope(db: Db, q: { businessId?: string; locationId?: string }) {
  let businessId = q.businessId ?? null;
  if (q.locationId) {
    const { rows } = await db.query(`select business_id from location where id = $1 and archived_at is null`, [q.locationId]);
    if (!rows[0]) throw notFound('Location');
    if (businessId && businessId !== rows[0].business_id) return [];
    businessId = rows[0].business_id;
  }
  const { rows } = await db.query(
    `select b.id, b.name from business b
     where b.archived_at is null and (private.is_business_owner(b.id) or private.is_member(b.id))
       and ($1::uuid is null or b.id = $1)
     order by b.created_at`, [businessId]);
  return rows as { id: string; name: string }[];
}

export function dashboardRoutes(
  v1: FastifyInstance,
  opts: { apiPool: pg.Pool; requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> },
) {
  const { apiPool, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const tags = ['Dashboard'];

  v1.get('/dashboard/today', {
    preHandler: requireUser,
    schema: {
      tags, summary: 'Everything needing the user today: waiting for me, due and overdue',
      description: '`?businessId=` and `?locationId=` filter it (a location narrows it to that location\'s business).',
      querystring: json(dashboardQuerySchema, 'input'), response: { 200: json(todayResponseSchema), ...common },
    },
  }, async (req) => {
    const q = parse(dashboardQuerySchema, req.query);
    const me = req.userId!;
    return run(req, async (db) => {
      const businesses = await scope(db, q);
      const ids = businesses.map((b) => b.id);
      const { rows: [{ today }] } = await db.query(`select ${TODAY}::text as today`);
      // General tasks (no business) belong on the unfiltered screen only.
      const withGeneral = !q.businessId && !q.locationId;

      const waiting = await db.query(
        `select e.id, e.business_id, b.name as business_name, e.code, e.title, e.priority, e.amount::text as amount,
                e.currency, e.raised_by, p.full_name as raised_by_name, e.created_at
         from escalation_v e
         join business b on b.id = e.business_id
         left join profile p on p.id = e.raised_by
         where e.business_id = any($1::uuid[]) and e.status = 'open' and e.archived_at is null
           and (private.is_business_owner(e.business_id) or private.can(e.business_id, 'escalations', 'approve'))
         order by case e.priority when 'urgent' then 0 when 'high' then 1 else 2 end, e.created_at desc
         limit 50`, [ids]);

      const tasks = await db.query(
        `select t.id, t.business_id, b.name as business_name, t.title, t.due_date::text as due_date, t.priority,
                t.assignee_user_id, ap.full_name as assignee_name, t.due_date < ${TODAY} as overdue
         from task t
         left join business b on b.id = t.business_id
         left join profile ap on ap.id = t.assignee_user_id
         where t.archived_at is null and t.status in ('open', 'in_progress') and t.due_date <= ${TODAY}
           and (t.business_id = any($1::uuid[]) or ($2 and t.business_id is null))
           and (t.assignee_user_id = $3 or private.is_account_owner(t.account_id))
         order by t.due_date, t.created_at
         limit 100`, [ids, withGeneral, me]);

      const stages = await db.query(
        `select r.id, r.business_id, b.name as business_name, r.code, coalesce(r.title, r.code) as title, s.name as stage,
                ((r.current_stage_since at time zone 'Africa/Addis_Ababa')::date + s.max_days)::text as limit_date,
                (r.current_stage_since at time zone 'Africa/Addis_Ababa')::date + s.max_days < ${TODAY} as overdue
         from pipeline_record r
         join pipeline_stage s on s.id = r.current_stage_id
         join business b on b.id = r.business_id
         where r.business_id = any($1::uuid[]) and private.is_member(r.business_id)
           and r.status = 'active' and r.archived_at is null and s.max_days is not null and r.current_stage_since is not null
           and (r.current_stage_since at time zone 'Africa/Addis_Ababa')::date + s.max_days <= ${TODAY} + ${STAGE_WARN_DAYS}
         order by limit_date
         limit 100`, [ids]);

      const documents = await db.query(
        `select d.id, d.business_id, b.name as business_name, d.title, d.expiry_date::text as expiry_date,
                d.record_type, d.record_id, d.expiry_date < ${TODAY} as overdue
         from document d
         join business b on b.id = d.business_id
         where d.business_id = any($1::uuid[]) and d.archived_at is null
           and d.expiry_date is not null and d.expiry_date <= ${TODAY} + ${EXPIRY_DAYS}
         order by d.expiry_date
         limit 100`, [ids]);

      const waitingForMe: WaitingItem[] = waiting.rows.map((r) => ({
        type: 'escalation', id: r.id, businessId: r.business_id, businessName: r.business_name, code: r.code,
        title: r.title, priority: r.priority,
        amount: r.amount ? { amount: r.amount, currency: (r.currency ?? 'ETB').trim() } : null,
        raisedBy: r.raised_by ? { id: r.raised_by, name: r.raised_by_name } : null,
        createdAt: r.created_at.toISOString(),
      }));
      const due: (DueItem & { at: string })[] = [
        ...tasks.rows.map((r) => ({
          type: 'task' as const, id: r.id, businessId: r.business_id, businessName: r.business_name, title: r.title,
          overdue: r.overdue, dueDate: r.due_date, priority: r.priority,
          assignee: r.assignee_user_id ? { id: r.assignee_user_id, name: r.assignee_name } : null, at: r.due_date,
        })),
        ...stages.rows.map((r) => ({
          type: 'stage_limit' as const, id: r.id, businessId: r.business_id, businessName: r.business_name, title: r.title,
          overdue: r.overdue, code: r.code, stage: r.stage, limitDate: r.limit_date, at: r.limit_date,
        })),
        ...documents.rows.map((r) => ({
          type: 'document' as const, id: r.id, businessId: r.business_id, businessName: r.business_name, title: r.title,
          overdue: r.overdue, expiryDate: r.expiry_date, recordType: r.record_type, recordId: r.record_id, at: r.expiry_date,
        })),
      ];
      // Overdue first, then soonest; same day: tasks, then shipments, then documents (stable sort).
      due.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.at.localeCompare(b.at));
      return { date: today, etDate: etDate(today), waitingForMe, dueAndOverdue: due.map(({ at: _at, ...item }) => item) };
    });
  });

  v1.get('/dashboard/money', {
    preHandler: requireUser,
    schema: {
      tags, summary: 'Money in, out and balance per business and channel for a day, in ETB',
      description: '`?locationId=` narrows it to one location. People without money visibility get the totals of the entries they recorded themselves.',
      querystring: json(moneyTodayQuerySchema, 'input'), response: { 200: json(moneyTodayResponseSchema), ...common },
    },
  }, async (req) => {
    const q = parse(moneyTodayQuerySchema, req.query);
    return run(req, async (db) => {
      const { rows: [{ day }] } = await db.query(`select coalesce($1::date, ${TODAY})::text as day`, [q.date ?? null]);
      // Businesses with the money module on where the person records or sees money.
      const { rows: businesses } = await db.query(
        `select b.id, b.name, private.can_see_money(b.id) or private.is_business_owner(b.id) as sees
         from business b
         left join business_module bm on bm.business_id = b.id and bm.module = 'money'
         where b.id = any($1::uuid[]) and coalesce(bm.enabled, true)
           and (private.is_business_owner(b.id) or private.can_see_money(b.id) or private.can(b.id, 'money', 'create'))`,
        [(await scope(db, q)).map((b) => b.id)]);
      const { rows } = await db.query(
        `select m.business_id, coalesce(m.channel, 'other') as channel, m.direction,
                sum(coalesce(m.amount_etb, m.amount))::text as total
         from money_entry m
         where m.business_id = any($1::uuid[]) and m.entry_date = $2::date and m.archived_at is null
           and ($3::uuid is null or m.location_id = $3)
         group by 1, 2, 3`, [businesses.map((b) => b.id), day, q.locationId ?? null]);

      const cents = (s: string) => Math.round(Number(s) * 100);
      const money = (c: number) => (c / 100).toFixed(2);
      const result: MoneyBusinessTotal[] = businesses.map((b) => {
        const mine = rows.filter((r) => r.business_id === b.id);
        const sum = (dir: string, ch?: string) =>
          mine.filter((r) => r.direction === dir && (!ch || r.channel === ch)).reduce((t, r) => t + cents(r.total), 0);
        const inT = sum('in');
        const outT = sum('out');
        return {
          businessId: b.id, businessName: b.name, ownEntriesOnly: !b.sees,
          in: money(inT), out: money(outT), balance: money(inT - outT),
          channels: MONEY_CHANNELS.filter((ch) => mine.some((r) => r.channel === ch))
            .map((ch) => ({ channel: ch, in: money(sum('in', ch)), out: money(sum('out', ch)) })),
        };
      });
      return { date: day, currency: 'ETB' as const, businesses: result };
    });
  });

  v1.get('/dashboard/businesses', {
    preHandler: requireUser,
    schema: {
      tags, summary: 'One summary card per business (figures depend on the modules switched on)',
      description: '`?businessId=` and `?locationId=` filter it as on `/dashboard/today`; a location also narrows money and units to that location.',
      querystring: json(businessCardsQuerySchema, 'input'), response: { 200: json(businessCardsResponseSchema), ...common },
    },
  }, async (req) => {
    const q = parse(businessCardsQuerySchema, req.query);
    const me = req.userId!;
    return run(req, async (db) => {
      const businesses = await scope(db, q);
      const ids = businesses.map((b) => b.id);
      const loc = q.locationId ?? null;
      const { rows: [{ today, monday }] } = await db.query(
        `select ${TODAY}::text as today, date_trunc('week', ${TODAY})::date::text as monday`);
      const byBusiness = async (sql: string, params: unknown[] = []) => {
        const { rows } = await db.query(sql, [ids, ...params]);
        return rows;
      };
      const [flags, escalations, tasks, money, checklist, documents, stages, tiedUp, units] = await Promise.all([
        byBusiness(
          `select b.id,
                  ${['escalations', 'tasks', 'money', 'pipelines', 'units'].map((m) =>
                    `coalesce((select enabled from business_module where business_id = b.id and module = '${m}'), true) as ${m}_on`).join(', ')},
                  private.is_business_owner(b.id) or private.can_see_money(b.id) as sees_money,
                  private.is_business_owner(b.id) or private.can_see_money(b.id) or private.can(b.id, 'money', 'create') as money_user
           from business b where b.id = any($1::uuid[])`),
        byBusiness(`select business_id, count(*)::int as n from escalation
                    where business_id = any($1::uuid[]) and status = 'open' and archived_at is null group by 1`),
        byBusiness(`select business_id, count(*)::int as n from task
                    where business_id = any($1::uuid[]) and archived_at is null and status in ('open', 'in_progress')
                      and due_date < ${TODAY} and (assignee_user_id = $2 or private.is_account_owner(account_id))
                    group by 1`, [me]),
        byBusiness(`select business_id, direction, sum(coalesce(amount_etb, amount))::text as total from money_entry
                    where business_id = any($1::uuid[]) and archived_at is null and entry_date between $2::date and ${TODAY}
                      and ($3::uuid is null or location_id = $3)
                    group by 1, 2`, [monday, loc]),
        byBusiness(`select business_id, count(*) filter (where done_at is not null)::int as done, count(*)::int as total
                    from setup_checklist_item where business_id = any($1::uuid[]) and archived_at is null group by 1`),
        byBusiness(`select business_id, count(*)::int as n from document
                    where business_id = any($1::uuid[]) and archived_at is null
                      and expiry_date is not null and expiry_date <= ${TODAY} + ${EXPIRY_DAYS}
                    group by 1`),
        byBusiness(`select r.business_id, d.name as pipeline_name, s.name as stage, count(*)::int as n
                    from pipeline_record r
                    join pipeline_def d on d.id = r.pipeline_def_id
                    left join pipeline_stage s on s.id = r.current_stage_id
                    where r.business_id = any($1::uuid[]) and private.is_member(r.business_id)
                      and r.status = 'active' and r.archived_at is null
                    group by r.business_id, d.name, d.created_at, s.name, s.sort_order
                    order by d.created_at, s.sort_order nulls first`),
        byBusiness(`select o.business_id, o.currency, sum(o.total)::text as total
                    from purchase_order o
                    join pipeline_record r on r.id = o.pipeline_record_id
                    where o.business_id = any($1::uuid[]) and private.is_member(o.business_id)
                      and o.status = 'open' and o.archived_at is null and r.status = 'active' and r.archived_at is null
                    group by 1, 2 order by 2`),
        byBusiness(`select business_id, status, count(*)::int as n from unit
                    where business_id = any($1::uuid[]) and archived_at is null and ($2::uuid is null or location_id = $2)
                    group by 1, 2`, [loc]),
      ]);

      const count = (rows: any[], biz: string) => rows.find((r) => r.business_id === biz)?.n ?? 0;
      const cents = (s: string | undefined) => Math.round(Number(s ?? 0) * 100);
      const amount = (c: number) => (c / 100).toFixed(2);
      const cards: BusinessCard[] = businesses.map((b) => {
        const f = flags.find((r) => r.id === b.id)!;
        const ins = cents(money.find((r) => r.business_id === b.id && r.direction === 'in')?.total);
        const outs = cents(money.find((r) => r.business_id === b.id && r.direction === 'out')?.total);
        const cl = checklist.find((r) => r.business_id === b.id);
        const st = stages.filter((r) => r.business_id === b.id);
        const counts = Object.fromEntries(UNIT_STATUSES.map((s) => [s, 0])) as Record<UnitStatus, number>;
        for (const r of units.filter((u) => u.business_id === b.id)) counts[r.status as UnitStatus] = r.n;
        return {
          businessId: b.id,
          businessName: b.name,
          openEscalations: f.escalations_on ? count(escalations, b.id) : null,
          overdueTasks: f.tasks_on ? count(tasks, b.id) : null,
          moneyThisWeek: f.money_on && f.money_user
            ? { from: monday, in: amount(ins), out: amount(outs), balance: amount(ins - outs), ownEntriesOnly: !f.sees_money }
            : null,
          checklist: { done: cl?.done ?? 0, total: cl?.total ?? 0 },
          documentsExpiring: count(documents, b.id),
          shipments: f.pipelines_on
            ? {
                active: st.reduce((t, r) => t + r.n, 0),
                byStage: st.map((r) => ({ pipelineName: r.pipeline_name, stage: r.stage, count: r.n })),
                tiedUp: f.sees_money
                  ? tiedUp.filter((r) => r.business_id === b.id).map((r) => ({ amount: r.total, currency: r.currency.trim() }))
                  : null,
              }
            : null,
          units: f.units_on ? counts : null,
        };
      });
      return { date: today, etDate: etDate(today), businesses: cards };
    });
  });
}
