-- migrate:up
-- Day 20: outside-party access to one record, e.g. the clearing agent on one shipment (PRD "Owner
-- first", EV step 3, ACT-1, ACT-3; API_Documentation.md §5 grants, §7 records/{id}/access, §13 "Outside
-- parties"; doc changes approved on Day 20). The tables and has_grant() exist since Day 1. Agreed on
-- Day 20: the owner gives access from the shipment page; the grant allows view, record_stage and
-- add_files; it lasts until the owner removes it; outside parties write no notes and read none.

-- Whether an active grant of the current user allows one action on a record.
create function private.grant_allows(p_record_type text, p_record_id uuid, p_action text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select exists (
    select 1 from public.access_grant g
    join public.membership m on m.id = g.membership_id
    where g.record_type = p_record_type and g.record_id = p_record_id and p_action = any (g.actions)
      and g.revoked_at is null and g.archived_at is null
      and m.user_id = private.current_user_id()
      and m.status = 'active' and m.archived_at is null
      and (m.valid_until is null or m.valid_until > now()))
$$;
revoke execute on function private.grant_allows(text, uuid, text) from public;
grant execute on function private.grant_allows(text, uuid, text) to app_api, app_worker;

-- One active grant per person and record.
create unique index access_grant_one_active_idx on public.access_grant (membership_id, record_type, record_id)
  where revoked_at is null and archived_at is null;

-- Notes on shipments and orders are for members only: an outside party with a grant does not read them.
create or replace function private.note_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then private.is_member(p_business_id)
                                and exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then private.is_member(p_business_id)
                               and exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    when 'unit' then exists (select 1 from public.unit u where u.id = p_record_id and u.business_id = p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

-- migrate:down
create or replace function private.note_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    when 'unit' then exists (select 1 from public.unit u where u.id = p_record_id and u.business_id = p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop index public.access_grant_one_active_idx;
drop function private.grant_allows(text, uuid, text);
