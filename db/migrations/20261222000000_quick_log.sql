-- migrate:up
-- Day 14: quick log (PRD principle 9; API_Documentation.md §6 "Quick log"; Database_Design.md
-- `note`, "Quick log"). A quick log is a `note` row with is_quick_log = true (the table and its
-- row-level rules exist since Day 1). Agreed on Day 14:
--   * writing one needs notes.create (General: the owner), as the note rules already say;
--   * its amount is shown to people with money visibility and to its author;
--   * photos are documents with record_type 'quick_log' (business quick logs only) and move to
--     the new record when the quick log is converted.

-- ---------------------------------------------------------------- amounts: money visibility or the author
create or replace view public.note_v with (security_invoker = true) as
  select id, account_id, business_id, record_type, record_id, contact_id, body, is_decision, decided_on,
         is_quick_log,
         case when business_id is null or private.can_see_money(business_id)
                   or author_id = private.current_user_id() then amount end as amount,
         case when business_id is null or private.can_see_money(business_id)
                   or author_id = private.current_user_id() then currency end as currency,
         converted_record_type, converted_record_id, author_id,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.note;

-- The list of quick logs still waiting, per business.
create index note_quick_log_business_idx on public.note (business_id, created_at desc)
  where is_quick_log and archived_at is null;

-- ---------------------------------------------------------------- photos on quick logs
create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    -- No new files once converted: its files have moved to the new record.
    when 'quick_log' then exists (select 1 from public.note n where n.id = p_record_id and n.business_id = p_business_id
                                                               and n.is_quick_log and n.converted_record_id is null)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop policy api_insert on public.document;
create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))
                   or (record_type = 'contact' and private.can(business_id, 'contacts', 'create'))
                   or (record_type = 'quick_log' and private.can(business_id, 'notes', 'create'))));

-- Moves a converted quick log's files to its new record. Security definer because the person
-- converting may not have uploaded the files (documents.edit is not needed to convert); it only
-- acts on a quick log the caller can see and that already points at its new record.
create function private.move_quick_log_files(p_note_id uuid)
returns integer
language plpgsql volatile security definer set search_path = pg_catalog, public, private as $$
declare
  n record;
  moved integer;
begin
  select business_id, converted_record_type, converted_record_id into n
  from public.note
  where id = p_note_id and is_quick_log and converted_record_id is not null;
  if not found or n.business_id is null or not private.is_member(n.business_id) then
    return 0;
  end if;
  update public.document
  set record_type = n.converted_record_type, record_id = n.converted_record_id,
      updated_by = private.current_user_id()
  where business_id = n.business_id and record_type = 'quick_log' and record_id = p_note_id;
  get diagnostics moved = row_count;
  return moved;
end
$$;
revoke execute on function private.move_quick_log_files(uuid) from public;
grant execute on function private.move_quick_log_files(uuid) to app_api;

-- migrate:down
drop function private.move_quick_log_files(uuid);

drop policy api_insert on public.document;
create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))
                   or (record_type = 'contact' and private.can(business_id, 'contacts', 'create'))));

create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop index public.note_quick_log_business_idx;

create or replace view public.note_v with (security_invoker = true) as
  select id, account_id, business_id, record_type, record_id, contact_id, body, is_decision, decided_on,
         is_quick_log,
         case when business_id is null or private.can_see_money(business_id) then amount end as amount,
         case when business_id is null or private.can_see_money(business_id) then currency end as currency,
         converted_record_type, converted_record_id, author_id,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.note;
