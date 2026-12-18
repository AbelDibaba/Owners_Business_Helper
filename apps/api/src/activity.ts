// The activity feed and notifications (Database_Design.md "activity", "notification";
// PRD ACT-1, ESC-2). Notifications are only stored for now; Week 5 shows and sends them.
import type pg from 'pg';

type Db = pg.PoolClient;

/**
 * SQL for the contact an outside party stands for in a business (their membership's `contact_id`),
 * or null for owners and staff. Their own entries are marked "outside party, directly" (Day 20).
 */
export const OUTSIDE_CONTACT = (businessSql: string, userSql: string) =>
  `(select m.contact_id from membership m where m.business_id = ${businessSql} and m.user_id = ${userSql}
      and m.contact_id is not null and m.archived_at is null limit 1)`;

/**
 * Records one step on a record (raised, commented, approved, ...). Returns the activity id.
 * For the owner's General space pass `businessId: null` and the `accountId`.
 */
export async function recordActivity(
  db: Db,
  a: {
    businessId: string | null;
    accountId?: string;
    recordType: string;
    recordId: string;
    actorId: string;
    action: string;
    summary?: string | null;
    /** The outside party who gave the news by phone (e.g. the clearing agent), if any. */
    sourceContactId?: string | null;
  },
): Promise<string> {
  const { rows } = await db.query(
    // clock_timestamp(): several steps in one request keep their order (now() is fixed per transaction).
    `insert into activity (account_id, business_id, record_type, record_id, actor_user_id, source_type, source_contact_id, action,
                           summary, created_at)
     values (coalesce($7::uuid, (select b.account_id from business b where b.id = $1::uuid)), $1::uuid, $2, $3, $4,
             case when $8::uuid is not null then 'outside_by_phone'
                  when ($1::uuid is not null and private.is_business_owner($1::uuid))
                    or ($1::uuid is null and private.is_account_owner($7::uuid)) then 'owner'
                  when ${OUTSIDE_CONTACT('$1::uuid', '$4')} is not null then 'outside_direct' else 'staff' end,
             coalesce($8::uuid, ${OUTSIDE_CONTACT('$1::uuid', '$4')}), $5, $6, clock_timestamp())
     returning id`,
    [a.businessId, a.recordType, a.recordId, a.actorId, a.action, a.summary ?? null, a.accountId ?? null, a.sourceContactId ?? null]);
  return rows[0].id;
}

/** Stores an in-app notification for someone else (never for the person who acted). */
export async function notify(
  db: Db,
  n: { userId: string | null | undefined; actorId: string; businessId: string | null; activityId: string; title: string; body?: string | null },
) {
  if (!n.userId || n.userId === n.actorId) return;
  await db.query(
    `insert into notification (user_id, business_id, activity_id, title, body) values ($1, $2, $3, $4, $5)`,
    [n.userId, n.businessId, n.activityId, n.title, n.body ?? null]);
}
