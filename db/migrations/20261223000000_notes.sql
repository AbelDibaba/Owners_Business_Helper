-- migrate:up
-- Day 15: notes and decisions (PRD NOT-1; API_Documentation.md §6 "Notes", §13 notes paragraph;
-- Database_Design.md `note`). Agreed on Day 15:
--   * a note follows its record: on a money entry, task, escalation or contact it is visible only
--     to people who can see that record; notes on the business itself to its members; General
--     notes to the owner (unchanged);
--   * writing needs notes.create (and the record must be visible); its author or notes.edit may
--     change or archive it.

-- Whether the caller can see the record a note is on. Security invoker on purpose: the record's
-- own row-level rules decide. (Separate from document_record_visible(), which reads `note` for
-- quick logs and so cannot be used inside the note rules.)
create function private.note_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;
revoke execute on function private.note_record_visible(uuid, text, uuid) from public;
grant execute on function private.note_record_visible(uuid, text, uuid) to app_api, app_worker;

drop policy api_select on public.note;
drop policy api_insert on public.note;
drop policy api_update on public.note;

create policy api_select on public.note for select to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.note_record_visible(business_id, record_type, record_id) end);
create policy api_insert on public.note for insert to app_api
  with check (author_id = private.current_user_id()
              and case when business_id is null then private.is_account_owner(account_id)
                       else private.note_record_visible(business_id, record_type, record_id)
                            and (private.can(business_id, 'notes', 'create') or private.has_grant(record_type, record_id)) end);
create policy api_update on public.note for update to app_api
  using (case when business_id is null then private.is_account_owner(account_id)
              else private.note_record_visible(business_id, record_type, record_id) end)
  with check (case when business_id is null then private.is_account_owner(account_id)
                   else private.can(business_id, 'notes', 'edit') or author_id = private.current_user_id() end);

-- Notes of one record, and the decision log of a business.
create index note_decision_idx on public.note (business_id, decided_on desc) where is_decision and archived_at is null;
create index note_contact_idx on public.note (contact_id) where contact_id is not null and archived_at is null;

-- migrate:down
drop index public.note_contact_idx;
drop index public.note_decision_idx;

drop policy api_select on public.note;
drop policy api_insert on public.note;
drop policy api_update on public.note;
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

drop function private.note_record_visible(uuid, text, uuid);
