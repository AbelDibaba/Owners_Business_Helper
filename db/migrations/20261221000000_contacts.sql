-- migrate:up
-- Day 13: contacts (PRD CON-1; API_Documentation.md §6 "Contacts", §1 DUPLICATE_SUSPECTED;
-- Database_Design.md `contact`, `list_option`). Agreed on Day 13:
--   * one starter list of contact types for every business (and for the owner's General space),
--     which the owner edits like money categories: list_option rows with list_key `contact_type`;
--   * contacts live in one business, or in the owner's General space (unchanged);
--   * files can be attached to a business's contacts.

-- The starter list ([value, English, Amharic]), kept on the Blank template and used for every business.
update public.template set config = config || '{"contactTypes": [
  ["supplier", "Supplier", "አቅራቢ"], ["assembler", "Assembler", "አገጣጣሚ"],
  ["clearing_agent", "Clearing agent", "የጉምሩክ አስተላላፊ"], ["transporter", "Transporter", "አጓጓዥ"],
  ["dealer", "Dealer", "አከፋፋይ"], ["shop", "Shop", "ሱቅ"], ["customer", "Customer", "ደንበኛ"],
  ["official", "Official", "የመንግሥት ኃላፊ"], ["other", "Other", "ሌላ"]
]}'::jsonb where id = '01930000-0000-7000-8000-000000000004';

-- Businesses that already exist, and each account's General space (business_id null).
insert into public.list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
select b.account_id, b.id, 'contact_type', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, b.created_by, b.created_by
from public.business b
cross join public.template blank
cross join lateral jsonb_array_elements(blank.config -> 'contactTypes') with ordinality c (item, ord)
where blank.id = '01930000-0000-7000-8000-000000000004'
on conflict do nothing;

insert into public.list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
select a.id, null, 'contact_type', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, a.owner_user_id, a.owner_user_id
from public.account a
cross join public.template blank
cross join lateral jsonb_array_elements(blank.config -> 'contactTypes') with ordinality c (item, ord)
where blank.id = '01930000-0000-7000-8000-000000000004'
on conflict do nothing;

-- The phone duplicate check looks contacts up by phone within a business or the General space.
create index contact_phone_idx on public.contact (account_id, phone) where phone is not null and archived_at is null;
create index contact_alt_phone_idx on public.contact (account_id, alt_phone) where alt_phone is not null and archived_at is null;

-- ---------------------------------------------------------------- files on contacts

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

-- migrate:down
drop policy api_insert on public.document;
create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))));

create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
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

drop index public.contact_alt_phone_idx;
drop index public.contact_phone_idx;
delete from public.list_option where list_key = 'contact_type';
update public.template set config = config - 'contactTypes' where id = '01930000-0000-7000-8000-000000000004';
