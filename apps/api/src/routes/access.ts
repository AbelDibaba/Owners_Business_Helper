// Outside-party access to one record, e.g. the clearing agent on one shipment (PRD "Owner first",
// EV step 3; API_Documentation.md §7 records/{id}/access, §5 grants, §13 "Outside parties";
// Database_Design.md `membership.contact_id`, `access_grant`). Agreed on Day 20:
//   * the owner gives access from the shipment page by picking the contact (it needs a phone): the
//     contact's phone becomes an outside-party membership (built-in "Outside party" role, no module
//     rights) and a grant on that record allowing view, record_stage and add_files;
//   * a new login gets a temporary password, returned once for the owner to hand over;
//   * someone already a full member of the business is refused (they see everything already);
//   * access lasts until the owner removes it; removing keeps it in history.
// Finding a login by phone looks past this owner's businesses, so it uses the worker pool (as invites do).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  GRANT_ACTIONS,
  giveAccessRequestSchema,
  giveAccessResponseSchema,
  listOf,
  normalizeEthiopianPhone,
  recordAccessSchema,
  type RecordAccess,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import type { Auth } from '../auth.ts';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import { createUserWithProfile, generateTemporaryPassword } from '../users.ts';
import { UUID, checkAccess, common, iso, json, type Db } from './common.ts';
import { OUTSIDE_PARTY_ROLE, ensureStandardRoles } from './members.ts';
import type { LiveHub } from '../live.ts';

const fieldError = (path: string, message: string) =>
  new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', { fields: [{ path, message }] });

const ACCESS_SELECT = `
  select g.id, g.actions, g.created_at, m.contact_id, c.name as contact_name, m.user_id, p.full_name, p.phone,
         g.granted_by, gp.full_name as granted_by_name
  from access_grant g
  join membership m on m.id = g.membership_id
  left join contact c on c.id = m.contact_id
  left join profile p on p.id = m.user_id
  left join profile gp on gp.id = g.granted_by`;

const toAccess = (r: any): RecordAccess => ({
  grantId: r.id,
  contact: { id: r.contact_id, name: r.contact_name },
  person: { id: r.user_id, name: r.full_name, phone: r.phone },
  actions: (r.actions as string[]).filter((a): a is RecordAccess['actions'][number] => (GRANT_ACTIONS as readonly string[]).includes(a)),
  grantedBy: r.granted_by ? { id: r.granted_by, name: r.granted_by_name } : null,
  grantedAt: iso(r.created_at)!,
});

const ACTIVE = `g.revoked_at is null and g.archived_at is null and m.archived_at is null`;

async function listAccess(db: Db, recordId: string) {
  const { rows } = await db.query(
    `${ACCESS_SELECT} where g.record_type = 'pipeline_record' and g.record_id = $1 and ${ACTIVE} order by g.created_at`, [recordId]);
  return rows.map(toAccess);
}

/** 404 unless the record is a visible, not archived pipeline record of the business. */
async function checkRecord(db: Db, businessId: string, recordId: string) {
  if (!UUID.test(recordId)) throw notFound('Record');
  const { rows } = await db.query(
    `select code from pipeline_record where id = $1 and business_id = $2 and archived_at is null`, [recordId, businessId]);
  if (!rows[0]) throw notFound('Record');
  return rows[0].code as string | null;
}

export function accessRoutes(
  v1: FastifyInstance,
  opts: {
    apiPool: pg.Pool; workerPool: pg.Pool; auth: Auth; hub?: LiveHub;
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  },
) {
  const { apiPool, workerPool, auth, hub, requireUser } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Pipeline records'];
  const params = {
    type: 'object',
    properties: { businessId: { type: 'string', format: 'uuid' }, recordId: { type: 'string', format: 'uuid' } },
  };
  type Params = { businessId: string; recordId: string };

  v1.get('/businesses/:businessId/records/:recordId/access', {
    ...pre,
    schema: {
      tags, summary: 'Outside parties who can reach this record (owner only)',
      params, response: { 200: json(listOf(recordAccessSchema)), ...common },
    },
  }, async (req) => {
    const { businessId, recordId } = req.params as Params;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      await checkRecord(db, businessId, recordId);
      return { data: await listAccess(db, recordId), nextCursor: null };
    });
  });

  v1.post('/businesses/:businessId/records/:recordId/access', {
    ...pre,
    schema: {
      tags, summary: 'Give an outside party access to this record (owner only)',
      description: 'The contact\'s phone becomes an outside-party login if it is new (its `temporaryPassword` is returned once) and ' +
        'gets a grant allowing `view`, `record_stage` and `add_files` on this record. Giving it again returns the same access (200). ' +
        'Refused (409 ALREADY_MEMBER) for someone who is already a full member of the business.',
      params, body: json(giveAccessRequestSchema),
      response: {
        200: json(giveAccessResponseSchema), 201: json(giveAccessResponseSchema), ...common,
        409: errorReply('ALREADY_MEMBER: already a full member of this business'),
      },
    },
  }, async (req, reply) => {
    const body = parse(giveAccessRequestSchema, req.body);
    const { businessId, recordId } = req.params as Params;
    const ownerId = req.userId!;

    // 1. Checks, as the owner: the record, the contact and its phone, the outside-party role.
    const prep = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      const code = await checkRecord(db, businessId, recordId);
      const { rows: [c] } = await db.query(
        `select name, phone from contact where id = $1 and business_id = $2 and archived_at is null`, [body.contactId, businessId]);
      if (!c) throw fieldError('contactId', 'Contact not found');
      const phone = c.phone ? normalizeEthiopianPhone(c.phone) : null;
      if (!phone) throw fieldError('contactId', 'This contact needs an Ethiopian mobile number first');
      const { rows: [b] } = await db.query(`select account_id from business where id = $1`, [businessId]);
      await ensureStandardRoles(db, b.account_id, ownerId);
      const { rows: [role] } = await db.query(
        `select id from role where account_id = $1 and name = $2 and archived_at is null`, [b.account_id, OUTSIDE_PARTY_ROLE]);
      return { code, name: c.name as string, phone, roleId: role.id as string, accountId: b.account_id as string };
    });

    // 2. Find or create the login (as invites do).
    const found = await workerPool.query(`select id from profile where phone = $1`, [prep.phone]);
    let userId: string | undefined = found.rows[0]?.id;
    let temporaryPassword: string | null = null;
    if (userId) {
      const { rows: [m] } = await workerPool.query(
        `select m.contact_id, m.archived_at, a.owner_user_id = $1 as owns
         from business b join account a on a.id = b.account_id
         left join membership m on m.business_id = b.id and m.user_id = $1
         where b.id = $2`, [userId, businessId]);
      if (m?.owns || (m && m.archived_at === null && m.contact_id === null)) {
        throw new HttpError(409, 'ALREADY_MEMBER', 'This person is already a member of this business and can see this record.');
      }
    } else {
      temporaryPassword = generateTemporaryPassword();
      userId = await createUserWithProfile(auth, workerPool, {
        fullName: prep.name, phone: prep.phone, password: temporaryPassword, mustChangePassword: true, createdBy: ownerId,
      });
    }

    // 3. The membership and the grant, as the owner (row-level security checks both again).
    const result = await run(req, async (db) => {
      const { rows: [existing] } = await db.query(
        `select id, archived_at, contact_id from membership where user_id = $1 and business_id = $2`, [userId, businessId]);
      let membershipId: string;
      if (!existing) {
        membershipId = uuidv7();
        await db.query(
          `insert into membership (id, user_id, business_id, role_id, can_see_money, contact_id, created_by, updated_by)
           values ($1, $2, $3, $4, false, $5, $6, $6)`, [membershipId, userId, businessId, prep.roleId, body.contactId, ownerId]);
      } else {
        membershipId = existing.id;
        if (existing.archived_at || existing.contact_id !== body.contactId) {
          // Back as an outside party for this contact (a removed membership, or another contact's phone).
          await db.query(
            `update membership set archived_at = null, status = 'active', role_id = $2, can_see_money = false, location_ids = null,
                    contact_id = $3, updated_by = $4
             where id = $1`, [membershipId, prep.roleId, body.contactId, ownerId]);
        }
      }
      const { rows: [had] } = await db.query(
        `select g.id from access_grant g join membership m on m.id = g.membership_id
         where g.membership_id = $1 and g.record_type = 'pipeline_record' and g.record_id = $2 and ${ACTIVE}`, [membershipId, recordId]);
      let status = 200;
      let grantId: string = had?.id;
      if (!grantId) {
        grantId = uuidv7();
        await db.query(
          `insert into access_grant (id, membership_id, record_type, record_id, actions, granted_by, created_by, updated_by)
           values ($1, $2, 'pipeline_record', $3, $4, $5, $5, $5)`, [grantId, membershipId, recordId, [...GRANT_ACTIONS], ownerId]);
        await recordActivity(db, {
          businessId, recordType: 'pipeline_record', recordId, actorId: ownerId, action: 'access_given', summary: prep.name,
        });
        status = 201;
      }
      const { rows: [g] } = await db.query(`${ACCESS_SELECT} where g.id = $1`, [grantId]);
      return { status, access: toAccess(g) };
    });
    if (result.status === 201) hub?.changed(`pipeline_record:${recordId}`, { userId: ownerId });
    return reply.code(result.status).send({ access: result.access, temporaryPassword: result.status === 201 ? temporaryPassword : null });
  });

  v1.delete('/businesses/:businessId/records/:recordId/access/:grantId', {
    ...pre,
    schema: {
      tags, summary: 'Remove an outside party\'s access to this record (owner only; kept in history)',
      params: {
        type: 'object',
        properties: {
          businessId: { type: 'string', format: 'uuid' }, recordId: { type: 'string', format: 'uuid' }, grantId: { type: 'string', format: 'uuid' },
        },
      },
      response: { 200: json(listOf(recordAccessSchema)), ...common },
    },
  }, async (req) => {
    const { businessId, recordId, grantId } = req.params as Params & { grantId: string };
    const ownerId = req.userId!;
    const list = await run(req, async (db) => {
      await checkAccess(db, businessId, 'owner');
      await checkRecord(db, businessId, recordId);
      if (!UUID.test(grantId)) throw notFound('Access');
      const { rows: [g] } = await db.query(
        `${ACCESS_SELECT} where g.id = $1 and g.record_type = 'pipeline_record' and g.record_id = $2 and ${ACTIVE}`, [grantId, recordId]);
      if (!g) throw notFound('Access');
      await db.query(`update access_grant set revoked_at = now(), updated_by = $2 where id = $1`, [grantId, ownerId]);
      await recordActivity(db, {
        businessId, recordType: 'pipeline_record', recordId, actorId: ownerId, action: 'access_removed', summary: g.contact_name,
      });
      return listAccess(db, recordId);
    });
    hub?.changed(`pipeline_record:${recordId}`, { userId: ownerId });
    return { data: list, nextCursor: null };
  });
}
