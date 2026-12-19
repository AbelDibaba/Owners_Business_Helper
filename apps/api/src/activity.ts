// The activity feed and notifications (Database_Design.md "activity", "notification";
// PRD ACT-1, ACT-3, ESC-2). Day 23: each entry notifies the record's followers (the owner by
// default, the creator and a task's assignee automatically, anyone who tapped Follow), shown in the
// app's bell and pushed live (migration 20261228000000).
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
  const id = rows[0].id as string;
  // Whoever creates a record follows it; then everyone following hears about this entry.
  if (a.action === 'created' || a.action === 'raised') await followAuto(db, { businessId: a.businessId, recordType: a.recordType, recordId: a.recordId, userId: a.actorId });
  await db.query(`select private.notify_followers($1)`, [id]);
  return id;
}

/** Someone follows a record automatically (creator, a task's assignee); a choice they made stays. */
export async function followAuto(
  db: Db,
  f: { businessId: string | null; recordType: string; recordId: string; userId: string | null | undefined },
) {
  if (!f.userId) return;
  await db.query(`select private.follow_auto($1, $2, $3, $4)`, [f.businessId, f.recordType, f.recordId, f.userId]);
}

/**
 * Stores an in-app notification for someone else (never for the person who acted). If the person
 * already got the general follower notice for this entry, this more specific message replaces it.
 */
export async function notify(
  db: Db,
  n: { userId: string | null | undefined; actorId: string; businessId: string | null; activityId: string; title: string; body?: string | null },
) {
  if (!n.userId || n.userId === n.actorId) return;
  await db.query(
    `select private.notify_user($1, $2, $3, $4, $5)`,
    [n.userId, n.businessId, n.activityId, n.title, n.body ?? null]);
}
