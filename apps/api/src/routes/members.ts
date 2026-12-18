// Roles, members, invites and temporary-password resets (API_Documentation.md §5; PRD USR-1, USR-2).
// Queries run as the signed-in user (row-level security applies). Two lookups need to see past
// one owner's businesses and use the worker pool: finding an existing login by phone, and checking
// that a person belongs only to this owner before resetting their password.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  createRoleRequestSchema,
  inviteMemberRequestSchema,
  inviteMemberResponseSchema,
  listOf,
  memberSchema,
  normalizeEthiopianPhone,
  resetPasswordResponseSchema,
  roleSchema,
  updateMemberRequestSchema,
  updateRoleRequestSchema,
  type Member,
  type Permission,
  type Role,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import type { Auth } from '../auth.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { createUserWithProfile, generateTemporaryPassword, resetToTemporaryPassword } from '../users.ts';
import {
  UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, ownedAccountId, pick, updateVersioned,
  type Db,
} from './common.ts';

// ---------------------------------------------------------------- standard roles

/** Roles every account starts with (agreed on Day 7; PRD "Users and roles"). The owner can change them. */
const p = (modules: string[], actions: string[], scope: Permission['scope'] = 'all') =>
  modules.flatMap((module) => actions.map((action) => ({ module, action, scope }) as Permission));
/** The built-in role of outside parties: no module rights, only record grants (Day 20). */
export const OUTSIDE_PARTY_ROLE = 'Outside party';
export const STANDARD_ROLES: Array<{ name: string; permissions: Permission[] }> = [
  {
    name: 'Manager',
    permissions: [
      ...p(['escalations', 'tasks', 'contacts', 'notes', 'documents', 'calendar', 'reports', 'pipelines', 'units'],
        ['view', 'create', 'edit']),
      ...p(['money'], ['view', 'create']),
    ],
  },
  {
    name: 'Staff',
    permissions: [
      ...p(['tasks'], ['view', 'edit'], 'assigned'),
      ...p(['escalations', 'money', 'units', 'notes'], ['view', 'create']),
    ],
  },
  { name: 'Board member', permissions: p(['reports', 'notes', 'calendar', 'documents'], ['view']) },
  { name: 'Assistant', permissions: p(['calendar', 'contacts', 'documents', 'notes', 'tasks'], ['view', 'create', 'edit']) },
  { name: 'Accountant', permissions: [...p(['money'], ['view', 'create', 'edit']), ...p(['reports', 'documents'], ['view'])] },
  // Day 20: outside parties (e.g. the clearing agent) reach only the records granted to them.
  { name: OUTSIDE_PARTY_ROLE, permissions: [] },
];

/** Adds any missing standard role to the owner's account (by name; existing roles are left alone). */
export async function ensureStandardRoles(db: Db, accountId: string, userId: string) {
  const { rows } = await db.query(`select name from role where account_id = $1`, [accountId]);
  const have = new Set(rows.map((r) => r.name as string));
  for (const role of STANDARD_ROLES.filter((r) => !have.has(r.name))) {
    const roleId = uuidv7();
    await db.query(
      `insert into role (id, account_id, name, is_system, created_by, updated_by) values ($1, $2, $3, true, $4, $4)`,
      [roleId, accountId, role.name, userId]);
    await insertPermissions(db, roleId, role.permissions, userId);
  }
}

async function insertPermissions(db: Db, roleId: string, permissions: Permission[], userId: string) {
  const unique = new Map(permissions.map((x) => [`${x.module}.${x.action}`, x]));
  for (const x of unique.values()) {
    await db.query(
      `insert into role_permission (role_id, module, action, scope, created_by, updated_by) values ($1, $2, $3, $4, $5, $5)`,
      [roleId, x.module, x.action, x.scope, userId]);
  }
}

// ---------------------------------------------------------------- loaders

async function loadRole(db: Db, roleId: string): Promise<Role | null> {
  const { rows } = await db.query(
    `select r.id, r.name, r.is_system, r.version,
            coalesce((select json_agg(json_build_object('module', rp.module, 'action', rp.action, 'scope', rp.scope)
                                      order by rp.module, rp.action)
                      from role_permission rp where rp.role_id = r.id and rp.archived_at is null), '[]') as permissions
     from role r where r.id = $1 and r.archived_at is null`, [roleId]);
  const r = rows[0];
  return r ? { id: r.id, name: r.name, isSystem: r.is_system, version: r.version, permissions: r.permissions } : null;
}

const MEMBER_SELECT = `
  select m.id, m.user_id, p.full_name, p.phone, p.must_change_password, m.role_id, r.name as role_name,
         (a.owner_user_id = m.user_id) as is_owner, m.can_see_money, m.location_ids, m.valid_until, m.status,
         m.version, m.archived_at
  from membership m
  join profile p on p.id = m.user_id
  join role r on r.id = m.role_id
  join business b on b.id = m.business_id
  join account a on a.id = b.account_id`;
const toMember = (r: any): Member => ({
  membershipId: r.id,
  userId: r.user_id,
  fullName: r.full_name,
  phone: r.phone,
  roleId: r.role_id,
  roleName: r.is_owner ? 'Owner' : r.role_name,
  isOwner: r.is_owner,
  canSeeMoney: r.is_owner || r.can_see_money,
  locationIds: r.location_ids,
  validUntil: iso(r.valid_until),
  status: r.archived_at ? 'removed' : r.status,
  mustChangePassword: r.must_change_password,
  version: r.version,
});
async function loadMember(db: Db, businessId: string, membershipId: string) {
  const { rows } = await db.query(`${MEMBER_SELECT} where m.id = $1 and m.business_id = $2`, [membershipId, businessId]);
  return rows[0] ? toMember(rows[0]) : null;
}

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

/** The role must be one of this business's account roles, and not Owner. */
async function checkRole(db: Db, businessId: string, roleId: string) {
  const { rows } = await db.query(
    `select r.name, r.is_system from role r join business b on b.account_id = r.account_id
     where r.id = $1 and b.id = $2 and r.archived_at is null`, [roleId, businessId]);
  if (!rows[0]) throw fieldError('roleId', 'Role not found');
  if (rows[0].name === 'Owner' && rows[0].is_system) throw fieldError('roleId', 'The Owner role cannot be given to members');
}

async function checkLocations(db: Db, businessId: string, locationIds: string[] | null | undefined) {
  if (!locationIds?.length) return;
  const { rows } = await db.query(
    `select count(*)::int as n from location where business_id = $1 and id = any($2) and archived_at is null`,
    [businessId, locationIds]);
  if (rows[0].n !== new Set(locationIds).size) throw fieldError('locationIds', 'Unknown location');
}

// ---------------------------------------------------------------- routes

export function memberRoutes(
  v1: FastifyInstance,
  opts: {
    apiPool: pg.Pool;
    workerPool: pg.Pool;
    auth: Auth;
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  },
) {
  const { apiPool, workerPool, auth, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const roleTags = ['Roles'];
  const tags = ['Members'];
  const roleParams = { type: 'object', properties: { roleId: { type: 'string', format: 'uuid' } } };

  // ---------------------------------------------------------------- roles

  v1.get('/roles', {
    ...pre,
    schema: {
      tags: roleTags, summary: 'Roles of the account and their permissions',
      description: 'For the owner, the five standard roles are added first if missing. The Owner role is not listed.',
      response: { 200: json(listOf(roleSchema)), 401: common[401] },
    },
  }, async (req) => run(req, async (db) => {
    const owned = await db.query(`select id from account where owner_user_id = $1 and archived_at is null`, [req.userId]);
    for (const a of owned.rows) await ensureStandardRoles(db, a.id, req.userId!);
    const { rows } = await db.query(
      `select id from role where archived_at is null and not (name = 'Owner' and is_system)
       order by is_system desc, name`);
    const roles = await Promise.all(rows.map((r) => loadRole(db, r.id)));
    return { data: roles.filter(Boolean), nextCursor: null };
  }));

  v1.post('/roles', {
    ...pre,
    schema: {
      tags: roleTags, summary: 'Create a custom role', body: json(createRoleRequestSchema),
      response: { 201: json(roleSchema), ...common, 409: errorReply('A role with this name exists (ALREADY_EXISTS)') },
    },
  }, async (req, reply) => {
    const body = parse(createRoleRequestSchema, req.body);
    const role = await run(req, async (db) => {
      const accountId = await ownedAccountId(db, req.userId!);
      const exists = await db.query(`select 1 from role where account_id = $1 and lower(name) = lower($2)`, [accountId, body.name]);
      if (exists.rowCount) throw new HttpError(409, 'ALREADY_EXISTS', 'A role with this name already exists.');
      const roleId = uuidv7();
      await db.query(
        `insert into role (id, account_id, name, is_system, created_by, updated_by) values ($1, $2, $3, false, $4, $4)`,
        [roleId, accountId, body.name, req.userId]);
      await insertPermissions(db, roleId, body.permissions, req.userId!);
      return (await loadRole(db, roleId))!;
    });
    return reply.code(201).send(role);
  });

  v1.patch('/roles/:roleId', {
    ...pre,
    schema: {
      tags: roleTags, summary: "Rename a custom role or change a role's permissions",
      description: '`permissions` replaces the whole list. Standard roles keep their names; the Owner role cannot be changed.',
      params: roleParams, body: json(updateRoleRequestSchema), response: { 200: json(roleSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateRoleRequestSchema, req.body);
    const { roleId } = req.params as { roleId: string };
    return run(req, async (db) => {
      const accountId = await ownedAccountId(db, req.userId!);
      if (!UUID.test(roleId)) throw notFound('Role');
      const { rows } = await db.query(`select name, is_system from role where id = $1 and account_id = $2`, [roleId, accountId]);
      if (!rows[0]) throw notFound('Role');
      if (rows[0].name === 'Owner' && rows[0].is_system) throw forbidden('The Owner role always has every permission.');
      if (body.name !== undefined && rows[0].is_system && body.name !== rows[0].name) {
        throw fieldError('name', 'Standard roles keep their names');
      }
      const role = await updateVersioned(db, {
        table: 'role', where: { id: roleId }, version: body.version, userId: req.userId!, what: 'Role',
        sets: pick(body, { name: 'name' }), load: () => loadRole(db, roleId),
      });
      if (!body.permissions) return role;
      await db.query(`delete from role_permission where role_id = $1`, [roleId]);
      await insertPermissions(db, roleId, body.permissions, req.userId!);
      return (await loadRole(db, roleId))!;
    });
  });

  // ---------------------------------------------------------------- members

  const memberParams = childParams('membershipId');
  const userParams = childParams('userId');

  v1.get('/businesses/:businessId/members', {
    ...pre,
    schema: { tags, summary: 'Members of a business', params: businessParams, response: { 200: json(listOf(memberSchema)), 401: common[401], 404: common[404] } },
  }, async (req) => run(req, async (db) => {
    const { businessId } = req.params as { businessId: string };
    await checkAccess(db, businessId, 'member');
    const { rows } = await db.query(
      `${MEMBER_SELECT} where m.business_id = $1 and m.archived_at is null order by is_owner desc, p.full_name`, [businessId]);
    return { data: rows.map(toMember), nextCursor: null };
  }));

  v1.post('/businesses/:businessId/members', {
    ...pre,
    schema: {
      tags, summary: 'Invite a person by phone',
      description:
        'Owner only. Creates the login if the phone is new and returns a `temporaryPassword` once, for the owner to ' +
        'pass on by hand; it must be changed at first sign-in. For a person who already has a login, ' +
        '`temporaryPassword` is null. A removed member is added back.',
      params: businessParams, body: json(inviteMemberRequestSchema),
      response: { 201: json(inviteMemberResponseSchema), ...common, 409: errorReply('Already a member of this business (ALREADY_EXISTS)') },
    },
  }, async (req, reply) => {
    const body = parse(inviteMemberRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const ownerId = req.userId!;
    const phone = normalizeEthiopianPhone(body.phone);
    if (!phone) throw fieldError('phone', 'Enter an Ethiopian phone number, e.g. 0911 234 567');

    // 1. Checks, as the owner.
    await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      await checkRole(db, businessId, body.roleId);
      await checkLocations(db, businessId, body.locationIds);
      if (body.contactId) {
        const c = await db.query(`select 1 from contact where id = $1 and business_id = $2`, [body.contactId, businessId]);
        if (!c.rowCount) throw fieldError('contactId', 'Contact not found');
      }
    });

    // 2. Find or create the login (admin operation: a phone may belong to someone outside this account).
    const found = await workerPool.query(`select id from profile where phone = $1`, [phone]);
    let userId: string | undefined = found.rows[0]?.id;
    let temporaryPassword: string | null = null;
    if (userId) {
      const existing = await workerPool.query(
        `select archived_at from membership where user_id = $1 and business_id = $2`, [userId, businessId]);
      if (existing.rows[0] && !existing.rows[0].archived_at) {
        throw new HttpError(409, 'ALREADY_EXISTS', 'This person is already a member of this business.');
      }
    } else {
      temporaryPassword = generateTemporaryPassword();
      userId = await createUserWithProfile(auth, workerPool, {
        fullName: body.fullName, phone, password: temporaryPassword, mustChangePassword: true, createdBy: ownerId,
      });
    }

    // 3. The membership, as the owner (row-level security checks it again).
    const member = await run(req, async (db) => {
      const values = [userId, businessId, body.roleId, body.canSeeMoney ?? false, body.locationIds ?? null,
        body.validUntil ?? null, body.contactId ?? null, ownerId];
      const removed = await db.query(
        `update membership set role_id = $3, can_see_money = $4, location_ids = $5, valid_until = $6, contact_id = $7,
                status = 'active', archived_at = null, updated_by = $8
         where user_id = $1 and business_id = $2 and archived_at is not null returning id`, values);
      let membershipId: string = removed.rows[0]?.id;
      if (!membershipId) {
        membershipId = uuidv7();
        await db.query(
          `insert into membership (id, user_id, business_id, role_id, can_see_money, location_ids, valid_until, contact_id,
                                   created_by, updated_by)
           values ($9, $1, $2, $3, $4, $5, $6, $7, $8, $8)`, [...values, membershipId]);
      }
      return (await loadMember(db, businessId, membershipId))!;
    });
    return reply.code(201).send({ member, temporaryPassword });
  });

  v1.patch('/businesses/:businessId/members/:membershipId', {
    ...pre,
    schema: {
      tags, summary: 'Change role, money visibility, locations or expiry', params: memberParams,
      body: json(updateMemberRequestSchema), response: { 200: json(memberSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateMemberRequestSchema, req.body);
    const { businessId, membershipId } = req.params as { businessId: string; membershipId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const current = UUID.test(membershipId) ? await loadMember(db, businessId, membershipId) : null;
      if (!current || current.status === 'removed') throw notFound('Member');
      if (current.isOwner) throw forbidden("The owner's own membership cannot be changed.");
      if (body.roleId) await checkRole(db, businessId, body.roleId);
      await checkLocations(db, businessId, body.locationIds);
      return updateVersioned(db, {
        table: 'membership', where: { id: membershipId, business_id: businessId }, version: body.version,
        userId: req.userId!, what: 'Member',
        sets: pick(body, { roleId: 'role_id', canSeeMoney: 'can_see_money', locationIds: 'location_ids', validUntil: 'valid_until' }),
        load: () => loadMember(db, businessId, membershipId),
      });
    });
  });

  v1.delete('/businesses/:businessId/members/:membershipId', {
    ...pre,
    schema: { tags, summary: 'Remove access (archived; history kept)', params: memberParams, response: { 200: json(memberSchema), ...common } },
  }, async (req) => {
    const { businessId, membershipId } = req.params as { businessId: string; membershipId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const current = UUID.test(membershipId) ? await loadMember(db, businessId, membershipId) : null;
      if (!current) throw notFound('Member');
      if (current.isOwner) throw forbidden('The owner cannot be removed.');
      const res = await db.query(
        `update membership set archived_at = now(), updated_by = $3 where id = $1 and business_id = $2 and archived_at is null
         returning version`,
        [membershipId, businessId, req.userId]);
      // Read before removing: afterwards the person's profile may no longer be visible to the owner.
      return { ...current, status: 'removed', version: res.rows[0]?.version ?? current.version };
    });
  });

  v1.post('/businesses/:businessId/members/:userId/reset-password', {
    ...pre,
    schema: {
      tags, summary: 'Give a member a new temporary password',
      description:
        'Owner only. Returns the new `temporaryPassword` once and signs the person out everywhere. Refused (403) ' +
        "for the owner and for anyone who also belongs to another owner's business.",
      params: userParams, response: { 200: json(resetPasswordResponseSchema), ...common },
    },
  }, async (req) => {
    const { businessId, userId } = req.params as { businessId: string; userId: string };
    const accountId = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      if (!UUID.test(userId)) throw notFound('Member');
      const { rows } = await db.query(
        `select b.account_id from membership m join business b on b.id = m.business_id
         where m.user_id = $1 and m.business_id = $2 and m.archived_at is null`, [userId, businessId]);
      if (!rows[0]) throw notFound('Member');
      return rows[0].account_id as string;
    });
    if (userId === req.userId) throw forbidden('Change your own password from your profile.');

    // "Only people fully inside his account" (Day 7 decision): checked across all accounts.
    const outside = await workerPool.query(
      `select exists (select 1 from account where owner_user_id = $1 and archived_at is null) as owns_account,
              exists (select 1 from membership m join business b on b.id = m.business_id
                      where m.user_id = $1 and m.archived_at is null and b.account_id <> $2) as elsewhere`,
      [userId, accountId]);
    if (outside.rows[0].owns_account || outside.rows[0].elsewhere) {
      throw forbidden("This person also uses the app for another owner, so only they can change their password.");
    }
    return { temporaryPassword: await resetToTemporaryPassword(auth, workerPool, userId, req.userId!) };
  });
}
