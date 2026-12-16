// The activity feed and notifications (Database_Design.md "activity", "notification";
// PRD ACT-1, ESC-2). Notifications are only stored for now; Week 5 shows and sends them.
import type pg from 'pg';

type Db = pg.PoolClient;

/** Records one step on a record (raised, commented, approved, ...). Returns the activity id. */
export async function recordActivity(
  db: Db,
  a: { businessId: string; recordType: string; recordId: string; actorId: string; action: string; summary?: string | null },
): Promise<string> {
  const { rows } = await db.query(
    // clock_timestamp(): several steps in one request keep their order (now() is fixed per transaction).
    `insert into activity (account_id, business_id, record_type, record_id, actor_user_id, source_type, action, summary, created_at)
     select b.account_id, b.id, $2, $3, $4,
            case when private.is_business_owner(b.id) then 'owner' else 'staff' end, $5, $6, clock_timestamp()
     from business b where b.id = $1
     returning id`,
    [a.businessId, a.recordType, a.recordId, a.actorId, a.action, a.summary ?? null]);
  return rows[0].id;
}

/** Stores an in-app notification for someone else (never for the person who acted). */
export async function notify(
  db: Db,
  n: { userId: string | null | undefined; actorId: string; businessId: string; activityId: string; title: string; body?: string | null },
) {
  if (!n.userId || n.userId === n.actorId) return;
  await db.query(
    `insert into notification (user_id, business_id, activity_id, title, body) values ($1, $2, $3, $4, $5)`,
    [n.userId, n.businessId, n.activityId, n.title, n.body ?? null]);
}
