-- migrate:up
-- Day 12: documents and attachments (PRD DOC-1, ESC-1; API_Documentation.md §6 "Documents (file
-- upload)" and §13 "Attachments"; Database_Design.md "document", all approved on Day 12).
--   * A document follows its record: on a money entry or a task it is visible only to users who
--     can see that record (the subqueries run under the caller's own row-level security).
--   * Attaching needs the documents create right, or the create right of the record's module.
--     Documents on the business itself need the documents create right.
--   * The uploader, or a user with the documents edit right, may change or archive a document.

drop policy api_select on public.document;
drop policy api_insert on public.document;
drop policy api_update on public.document;

-- True when the caller may see the record a document belongs to.
create function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;
-- Security invoker on purpose: the record checks above must see only what the caller may see.
revoke execute on function private.document_record_visible(uuid, text, uuid) from public;
grant execute on function private.document_record_visible(uuid, text, uuid) to app_api, app_worker;

create policy api_select on public.document for select to app_api
  using (case when record_type in ('money_entry', 'task')
                then private.document_record_visible(business_id, record_type, record_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);

create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))));

create policy api_update on public.document for update to app_api
  using (case when record_type in ('money_entry', 'task')
                then private.document_record_visible(business_id, record_type, record_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end)
  with check (private.can(business_id, 'documents', 'edit') or uploaded_by = private.current_user_id());

-- Lists of a record's documents and the expiry list.
create index document_business_idx on public.document (business_id, created_at desc) where archived_at is null;

-- migrate:down
drop index public.document_business_idx;
drop policy api_select on public.document;
drop policy api_insert on public.document;
drop policy api_update on public.document;
drop function private.document_record_visible(uuid, text, uuid);

create policy api_select on public.document for select to app_api
  using (private.is_member(business_id) or private.has_grant(record_type, record_id));
create policy api_insert on public.document for insert to app_api
  with check (private.can(business_id, 'documents', 'create') or private.has_grant(record_type, record_id));
create policy api_update on public.document for update to app_api
  using (private.is_member(business_id) or uploaded_by = private.current_user_id())
  with check (private.can(business_id, 'documents', 'edit') or uploaded_by = private.current_user_id());
