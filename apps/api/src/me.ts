import type pg from 'pg';
import type { MeResponse } from '@obh/shared';

/** GET /api/v1/me (API_Documentation.md §2). Runs as the user, so RLS limits what is returned. */
export async function loadMe(db: pg.PoolClient, userId: string): Promise<MeResponse | null> {
  const profile = await db.query(
    `select id, full_name, phone, language, must_change_password from profile where id = $1`,
    [userId],
  );
  const p = profile.rows[0];
  if (!p) return null;

  const account = await db.query(
    `select a.id, a.name, a.owner_user_id = $1 as is_owner from account a
     order by (a.owner_user_id = $1) desc, a.created_at
     limit 1`,
    [userId],
  );

  const memberships = await db.query(
    `select b.id as business_id, b.name as business_name,
            private.is_business_owner(b.id) as is_owner,
            coalesce(r.name, 'Owner') as role,
            coalesce(m.can_see_money, false) as can_see_money, m.contact_id,
            coalesce(array(select rp.module || '.' || rp.action from role_permission rp
                           where rp.role_id = m.role_id and rp.archived_at is null
                           order by 1), '{}') as permissions
     from business b
     left join membership m on m.business_id = b.id and m.user_id = $1
          and m.status = 'active' and m.archived_at is null
          and (m.valid_until is null or m.valid_until > now())
     left join role r on r.id = m.role_id
     where b.archived_at is null and (m.id is not null or private.is_business_owner(b.id))
     order by b.name`,
    [userId],
  );

  return {
    id: p.id,
    fullName: p.full_name,
    phone: p.phone,
    language: p.language,
    mustChangePassword: p.must_change_password,
    account: account.rows[0] ? { id: account.rows[0].id, name: account.rows[0].name, isOwner: account.rows[0].is_owner } : null,
    memberships: memberships.rows.map((m) => ({
      businessId: m.business_id,
      businessName: m.business_name,
      role: m.is_owner ? 'Owner' : m.role,
      canSeeMoney: m.is_owner || m.can_see_money,
      permissions: m.is_owner ? ['*'] : m.permissions,
      contactId: m.is_owner ? null : m.contact_id,
    })),
  };
}
