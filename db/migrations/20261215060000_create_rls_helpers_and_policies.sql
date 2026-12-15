-- migrate:up
-- Row-level security (Database_Design.md "Row-level security", "Money visibility";
-- API_Documentation.md §13 "Permissions summary"; PRD USR-1, USR-2).
--
-- Rules, enforced for the app_api role (the Node API):
--   * Full members of a business see its rows. Outside parties (membership.contact_id set, e.g.
--     the clearing agent) see only records listed in their access grants.
--   * Adding or changing ordinary records needs the matching role permission (private.can), or a
--     grant on that record for outside parties.
--   * Money entries are visible only with can_see_money; other money columns are nulled in *_v views.
--   * Settings tables (business, location, membership, role, role_permission, access_grant,
--     list_option, template) are changed by the owner only.
--   * The owner's General space (business_id null) is visible to the owner only; a General task is
--     also visible to its assignee.
--   * Nothing is deleted except role_permission rows (owner only).
-- The worker role (app_worker) gets an allow-all policy on every table. This avoids BYPASSRLS,
-- which needs a superuser that managed hosts such as Render may not provide.
-- The API must set app.user_id at the start of every transaction; with no user set, nothing is visible.

-- ---------------------------------------------------------------- helper functions
-- security definer: they read membership and account directly, so policies never recurse.

create function private.is_account_owner(p_account_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select exists (
    select 1 from public.account a
    where a.id = p_account_id and a.archived_at is null
      and a.owner_user_id = private.current_user_id())
$$;

create function private.is_business_owner(p_business_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select exists (
    select 1 from public.business b
    join public.account a on a.id = b.account_id
    where b.id = p_business_id and a.archived_at is null
      and a.owner_user_id = private.current_user_id())
$$;

-- Full member: an active membership that is not an outside party's (contact_id is null).
create function private.is_member(p_business_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_business_owner(p_business_id) or exists (
    select 1 from public.membership m
    where m.business_id = p_business_id and m.user_id = private.current_user_id()
      and m.contact_id is null and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;

-- Any active membership, including an outside party's.
create function private.has_membership(p_business_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_business_owner(p_business_id) or exists (
    select 1 from public.membership m
    where m.business_id = p_business_id and m.user_id = private.current_user_id()
      and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;

create function private.is_account_member(p_account_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_account_owner(p_account_id) or exists (
    select 1 from public.membership m
    join public.business b on b.id = m.business_id
    where b.account_id = p_account_id and m.user_id = private.current_user_id()
      and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;

-- An active, unrevoked grant on one record for the current user.
create function private.has_grant(p_record_type text, p_record_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select exists (
    select 1 from public.access_grant g
    join public.membership m on m.id = g.membership_id
    where g.record_type = p_record_type and g.record_id = p_record_id
      and g.revoked_at is null and g.archived_at is null
      and m.user_id = private.current_user_id()
      and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;

-- Role permission check. The owner holds every permission. Scope (own, assigned) is checked by the API.
create function private.can(p_business_id uuid, p_module text, p_action text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_business_owner(p_business_id) or exists (
    select 1 from public.membership m
    join public.role_permission rp on rp.role_id = m.role_id
    where m.business_id = p_business_id and m.user_id = private.current_user_id()
      and m.contact_id is null and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now())
      and rp.module = p_module and rp.action = p_action and rp.archived_at is null)
$$;

create function private.can_see_money(p_business_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_business_owner(p_business_id) or exists (
    select 1 from public.membership m
    where m.business_id = p_business_id and m.user_id = private.current_user_id()
      and m.contact_id is null and m.can_see_money
      and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;

-- Whether the current user may see another user's profile: themselves, anyone in a business
-- they belong to, and the owner of an account they belong to.
create function private.shares_business_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select p_user_id = private.current_user_id()
    or exists (
      select 1 from public.membership m
      where m.user_id = p_user_id and m.archived_at is null and private.has_membership(m.business_id))
    or exists (
      select 1 from public.account a
      where a.owner_user_id = p_user_id and private.is_account_member(a.id))
$$;

create function private.membership_business(p_membership_id uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select business_id from public.membership where id = p_membership_id
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'is_account_owner(uuid)', 'is_business_owner(uuid)', 'is_member(uuid)', 'has_membership(uuid)',
    'is_account_member(uuid)', 'has_grant(text, uuid)', 'can(uuid, text, text)', 'can_see_money(uuid)',
    'shares_business_with(uuid)', 'membership_business(uuid)']
  loop
    execute format('revoke execute on function private.%s from public', f);
    execute format('grant execute on function private.%s to app_api, app_worker', f);
  end loop;
end
$$;

-- ---------------------------------------------------------------- worker: allow all
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity
  loop
    execute format('create policy worker_all on public.%I to app_worker using (true) with check (true)', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------- access and settings tables
create policy api_select on public.profile for select to app_api
  using (private.shares_business_with(id));
create policy api_update on public.profile for update to app_api
  using (id = private.current_user_id()) with check (id = private.current_user_id());
-- New profiles are created by admin operations (inviting users), not by app_api.

create policy api_select on public.account for select to app_api
  using (private.is_account_member(id));
create policy api_update on public.account for update to app_api
  using (private.is_account_owner(id)) with check (private.is_account_owner(id));

create policy api_select on public.template for select to app_api
  using (account_id is null or private.is_account_member(account_id));
create policy api_insert on public.template for insert to app_api
  with check (private.is_account_owner(account_id));
create policy api_update on public.template for update to app_api
  using (private.is_account_owner(account_id)) with check (private.is_account_owner(account_id));

create policy api_select on public.business for select to app_api
  using (private.has_membership(id));
create policy api_insert on public.business for insert to app_api
  with check (private.is_account_owner(account_id));
create policy api_update on public.business for update to app_api
  using (private.is_business_owner(id)) with check (private.is_account_owner(account_id));

create policy api_select on public.location for select to app_api
  using (private.has_membership(business_id));
create policy api_insert on public.location for insert to app_api
  with check (private.is_business_owner(business_id));
create policy api_update on public.location for update to app_api
  using (private.is_business_owner(business_id)) with check (private.is_business_owner(business_id));

create policy api_select on public.role for select to app_api
  using (account_id is null or private.is_account_member(account_id));
create policy api_insert on public.role for insert to app_api
  with check (private.is_account_owner(account_id));
create policy api_update on public.role for update to app_api
  using (private.is_account_owner(account_id)) with check (private.is_account_owner(account_id));

create policy api_select on public.role_permission for select to app_api
  using (exists (select 1 from public.role r where r.id = role_id));     -- visible role (RLS applies)
create policy api_insert on public.role_permission for insert to app_api
  with check (exists (select 1 from public.role r where r.id = role_id and private.is_account_owner(r.account_id)));
create policy api_update on public.role_permission for update to app_api
  using (exists (select 1 from public.role r where r.id = role_id and private.is_account_owner(r.account_id)))
  with check (exists (select 1 from public.role r where r.id = role_id and private.is_account_owner(r.account_id)));
create policy api_delete on public.role_permission for delete to app_api
  using (exists (select 1 from public.role r where r.id = role_id and private.is_account_owner(r.account_id)));

create policy api_select on public.membership for select to app_api
  using (user_id = private.current_user_id() or private.is_member(business_id));
create policy api_insert on public.membership for insert to app_api
  with check (private.is_business_owner(business_id));
create policy api_update on public.membership for update to app_api
  using (private.is_business_owner(business_id)) with check (private.is_business_owner(business_id));

create policy api_select on public.access_grant for select to app_api
  using (exists (select 1 from public.membership m where m.id = membership_id
                 and (m.user_id = private.current_user_id() or private.is_business_owner(m.business_id))));
create policy api_insert on public.access_grant for insert to app_api
  with check (private.is_business_owner(private.membership_business(membership_id)));
create policy api_update on public.access_grant for update to app_api
  using (private.is_business_owner(private.membership_business(membership_id)))
  with check (private.is_business_owner(private.membership_business(membership_id)));

create policy api_select on public.list_option for select to app_api
  using (case when business_id is null then private.is_account_member(account_id)
              else private.has_membership(business_id) end);
create policy api_insert on public.list_option for insert to app_api
  with check (private.is_account_owner(account_id));
create policy api_update on public.list_option for update to app_api
  using (private.is_account_owner(account_id)) with check (private.is_account_owner(account_id));

-- ---------------------------------------------------------------- shared records
-- contact (General space allowed)
create policy api_select on public.contact for select to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant('contact', id) end);
create policy api_insert on public.contact for insert to app_api
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'contacts', 'create') end);
create policy api_update on public.contact for update to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) end)
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'contacts', 'edit') end);

-- task (General space allowed; the assignee always sees their task)
create policy api_select on public.task for select to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.is_member(business_id) end);
create policy api_insert on public.task for insert to app_api
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'tasks', 'create') end);
create policy api_update on public.task for update to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.is_member(business_id) end)
  with check (assignee_user_id = private.current_user_id()
              or case when business_id is null then private.is_account_owner(account_id)
                      else private.can(business_id, 'tasks', 'edit') end);

-- note (General space allowed; outside parties may note on granted records)
create policy api_select on public.note for select to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);
create policy api_insert on public.note for insert to app_api
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'notes', 'create') or private.has_grant(record_type, record_id) end);
create policy api_update on public.note for update to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or author_id = private.current_user_id() end)
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'notes', 'edit') or author_id = private.current_user_id() end);

-- escalation
create policy api_select on public.escalation for select to app_api
  using (private.is_member(business_id) or private.has_grant('escalation', id));
create policy api_insert on public.escalation for insert to app_api
  with check (private.can(business_id, 'escalations', 'create'));
create policy api_update on public.escalation for update to app_api
  using (private.is_member(business_id))
  with check (private.can(business_id, 'escalations', 'edit') or private.can(business_id, 'escalations', 'approve'));

-- money_entry: only with money visibility (USR-2; API §13 "money")
create policy api_select on public.money_entry for select to app_api
  using (private.can_see_money(business_id));
create policy api_insert on public.money_entry for insert to app_api
  with check (private.can_see_money(business_id) and private.can(business_id, 'money', 'create'));
create policy api_update on public.money_entry for update to app_api
  using (private.can_see_money(business_id))
  with check (private.can_see_money(business_id) and private.can(business_id, 'money', 'edit'));

-- document (outside parties may attach to granted records)
create policy api_select on public.document for select to app_api
  using (private.is_member(business_id) or private.has_grant(record_type, record_id));
create policy api_insert on public.document for insert to app_api
  with check (private.can(business_id, 'documents', 'create') or private.has_grant(record_type, record_id));
create policy api_update on public.document for update to app_api
  using (private.is_member(business_id) or uploaded_by = private.current_user_id())
  with check (private.can(business_id, 'documents', 'edit') or uploaded_by = private.current_user_id());

-- ---------------------------------------------------------------- pipelines and units
create policy api_select on public.pipeline_def for select to app_api
  using (private.has_membership(business_id));
create policy api_insert on public.pipeline_def for insert to app_api
  with check (private.is_business_owner(business_id));
create policy api_update on public.pipeline_def for update to app_api
  using (private.is_business_owner(business_id)) with check (private.is_business_owner(business_id));

create policy api_select on public.pipeline_stage for select to app_api
  using (exists (select 1 from public.pipeline_def d where d.id = pipeline_def_id));   -- visible definition
create policy api_insert on public.pipeline_stage for insert to app_api
  with check (exists (select 1 from public.pipeline_def d where d.id = pipeline_def_id and private.is_business_owner(d.business_id)));
create policy api_update on public.pipeline_stage for update to app_api
  using (exists (select 1 from public.pipeline_def d where d.id = pipeline_def_id and private.is_business_owner(d.business_id)))
  with check (exists (select 1 from public.pipeline_def d where d.id = pipeline_def_id and private.is_business_owner(d.business_id)));

create policy api_select on public.pipeline_record for select to app_api
  using (private.is_member(business_id) or private.has_grant('pipeline_record', id));
create policy api_insert on public.pipeline_record for insert to app_api
  with check (private.can(business_id, 'pipelines', 'create'));
create policy api_update on public.pipeline_record for update to app_api
  using (private.is_member(business_id) or private.has_grant('pipeline_record', id))
  with check (private.can(business_id, 'pipelines', 'edit') or private.has_grant('pipeline_record', id));

create policy api_select on public.stage_event for select to app_api
  using (exists (select 1 from public.pipeline_record r where r.id = pipeline_record_id));  -- visible record
create policy api_insert on public.stage_event for insert to app_api
  with check (exists (select 1 from public.pipeline_record r where r.id = pipeline_record_id
                      and (private.can(r.business_id, 'pipelines', 'edit') or private.has_grant('pipeline_record', r.id))));
create policy api_update on public.stage_event for update to app_api
  using (exists (select 1 from public.pipeline_record r where r.id = pipeline_record_id))
  with check (exists (select 1 from public.pipeline_record r where r.id = pipeline_record_id
                      and (private.can(r.business_id, 'pipelines', 'edit') or private.has_grant('pipeline_record', r.id))));

create policy api_select on public.unit for select to app_api
  using (private.is_member(business_id) or private.has_grant('unit', id));
create policy api_insert on public.unit for insert to app_api
  with check (private.can(business_id, 'units', 'create'));
create policy api_update on public.unit for update to app_api
  using (private.is_member(business_id) or private.has_grant('unit', id))
  with check (private.can(business_id, 'units', 'edit') or private.has_grant('unit', id));

-- ---------------------------------------------------------------- activity and notifications
create policy api_select on public.activity for select to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);
create policy api_insert on public.activity for insert to app_api
  with check (actor_user_id is not distinct from private.current_user_id()
              and case when business_id is null then private.is_account_owner(account_id)
                       else private.is_member(business_id) or private.has_grant(record_type, record_id) end);

create policy api_select on public.notification for select to app_api
  using (user_id = private.current_user_id());
create policy api_insert on public.notification for insert to app_api
  with check (business_id is null or private.has_membership(business_id));
create policy api_update on public.notification for update to app_api
  using (user_id = private.current_user_id()) with check (user_id = private.current_user_id());

-- ---------------------------------------------------------------- money-hiding views
-- The app reads these views instead of the base tables. security_invoker keeps RLS in force;
-- money columns are null without money visibility. Rebuild a view when its table gains columns.
create view public.escalation_v with (security_invoker = true) as
  select id, business_id, code, type, title, description,
         case when private.can_see_money(business_id) then amount end as amount,
         case when private.can_see_money(business_id) then currency end as currency,
         priority, status, raised_by, decided_by, decided_at, decision_note,
         related_record_type, related_record_id, custom,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.escalation;

create view public.note_v with (security_invoker = true) as
  select id, account_id, business_id, record_type, record_id, contact_id, body, is_decision, decided_on,
         is_quick_log,
         case when business_id is null or private.can_see_money(business_id) then amount end as amount,
         case when business_id is null or private.can_see_money(business_id) then currency end as currency,
         converted_record_type, converted_record_id, author_id,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.note;

create view public.unit_v with (security_invoker = true) as
  select id, business_id, product_id, serial_no, identifiers, location_id, holder_contact_id, status,
         pipeline_record_id,
         case when private.can_see_money(business_id) then landed_cost_etb end as landed_cost_etb,
         sale_id, warranty_until, custom,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.unit;

grant select on public.escalation_v, public.note_v, public.unit_v to app_api, app_worker;

-- migrate:down
drop view public.unit_v;
drop view public.note_v;
drop view public.escalation_v;
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end
$$;
drop function private.membership_business(uuid);
drop function private.shares_business_with(uuid);
drop function private.can_see_money(uuid);
drop function private.can(uuid, text, text);
drop function private.has_grant(text, uuid);
drop function private.is_account_member(uuid);
drop function private.has_membership(uuid);
drop function private.is_member(uuid);
drop function private.is_business_owner(uuid);
drop function private.is_account_owner(uuid);
