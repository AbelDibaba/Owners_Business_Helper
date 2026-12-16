-- migrate:up
-- Day 9: task status values and role scope (Database_Design.md `task`; API_Documentation.md §13,
-- both approved on Day 9).
--   * status is one of open, in_progress, done, cancelled.
--   * A role permission's scope decides which tasks it covers: `all` every task of the business,
--     `own` tasks the user created or is assigned to, `assigned` only tasks assigned to them.
--     Whatever their role, the assignee always sees their task and may update it (the API lets
--     the assignee change only the status).
--   * Task activity follows the task: only people who can see a task see (or add) its activity.
--     This also lets the assignee of a General task record activity on it.

alter table public.task
  add constraint task_status_check check (status in ('open', 'in_progress', 'done', 'cancelled'));

-- Like private.can(), but honours the permission's scope for one record (its creator and assignee).
-- With both left null it is true only for scope `all`.
create function private.can_scoped(p_business_id uuid, p_module text, p_action text, p_created_by uuid, p_assignee uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select private.is_business_owner(p_business_id) or exists (
    select 1 from public.membership m
    join public.role_permission rp on rp.role_id = m.role_id
    where m.business_id = p_business_id and m.user_id = private.current_user_id()
      and m.contact_id is null and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now())
      and rp.module = p_module and rp.action = p_action and rp.archived_at is null
      and (rp.scope = 'all'
           or (rp.scope = 'own' and (p_created_by = private.current_user_id() or p_assignee = private.current_user_id()))
           or (rp.scope = 'assigned' and p_assignee = private.current_user_id())))
$$;
revoke execute on function private.can_scoped(uuid, text, text, uuid, uuid) from public;
grant execute on function private.can_scoped(uuid, text, text, uuid, uuid) to app_api, app_worker;

drop policy api_select on public.task;
drop policy api_update on public.task;
create policy api_select on public.task for select to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.can_scoped(business_id, 'tasks', 'view', created_by, assignee_user_id) end);
create policy api_update on public.task for update to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.can_scoped(business_id, 'tasks', 'edit', created_by, assignee_user_id) end)
  with check (assignee_user_id = private.current_user_id()
              or case when business_id is null then private.is_account_owner(account_id)
                      else private.can_scoped(business_id, 'tasks', 'edit', created_by, assignee_user_id) end);

-- Task activity: visible to whoever can see the task (the subquery runs under the task's own RLS).
drop policy api_select on public.activity;
drop policy api_insert on public.activity;
create policy api_select on public.activity for select to app_api
  using (case when record_type = 'task' then exists (select 1 from public.task t where t.id = record_id)
              when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);
create policy api_insert on public.activity for insert to app_api
  with check (actor_user_id is not distinct from private.current_user_id()
              and case when record_type = 'task' then exists (select 1 from public.task t where t.id = record_id)
                       when business_id is null then private.is_account_owner(account_id)
                       else private.is_member(business_id) or private.has_grant(record_type, record_id) end);

-- migrate:down
drop policy api_select on public.activity;
drop policy api_insert on public.activity;
create policy api_select on public.activity for select to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);
create policy api_insert on public.activity for insert to app_api
  with check (actor_user_id is not distinct from private.current_user_id()
              and case when business_id is null then private.is_account_owner(account_id)
                       else private.is_member(business_id) or private.has_grant(record_type, record_id) end);

drop policy api_select on public.task;
drop policy api_update on public.task;
create policy api_select on public.task for select to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.is_member(business_id) end);
create policy api_update on public.task for update to app_api
  using (assignee_user_id = private.current_user_id()
         or case when business_id is null then private.is_account_owner(account_id)
                 else private.is_member(business_id) end)
  with check (assignee_user_id = private.current_user_id()
              or case when business_id is null then private.is_account_owner(account_id)
                      else private.can(business_id, 'tasks', 'edit') end);

drop function private.can_scoped(uuid, text, text, uuid, uuid);
alter table public.task drop constraint task_status_check;
