-- migrate:up
-- Day 11: money log (PRD MNY-1, USR-2, CNF-6; API_Documentation.md §6 "Money entry with duplicate
-- check" and §13 "money"; Database_Design.md "Money visibility", all approved on Day 11).
--   * Recording money needs only the money create right: a staff member without money visibility
--     can record sales, and sees only the entries they recorded (and so only their totals).
--   * Editing still needs money visibility and the money edit right (unchanged).
--   * The duplicate check looks at every entry of the business, whoever may see it.
--   * Money categories are list_option rows (`money_category_in`, `money_category_out`), seeded
--     from the business's template (the Blank template's list when it has none).

-- ---------------------------------------------------------------- access

drop policy api_select on public.money_entry;
drop policy api_insert on public.money_entry;
create policy api_select on public.money_entry for select to app_api
  using (private.can_see_money(business_id)
         or (created_by = private.current_user_id() and private.is_member(business_id)));
create policy api_insert on public.money_entry for insert to app_api
  with check (created_by = private.current_user_id() and private.can(business_id, 'money', 'create'));

-- Money entry activity follows the entry, like task activity (the subquery runs under its RLS).
drop policy api_select on public.activity;
drop policy api_insert on public.activity;
create policy api_select on public.activity for select to app_api
  using (case when record_type = 'task' then exists (select 1 from public.task t where t.id = record_id)
              when record_type = 'money_entry' then exists (select 1 from public.money_entry m where m.id = record_id)
              when business_id is null then private.is_account_owner(account_id)
              else private.is_member(business_id) or private.has_grant(record_type, record_id) end);
create policy api_insert on public.activity for insert to app_api
  with check (actor_user_id is not distinct from private.current_user_id()
              and case when record_type = 'task' then exists (select 1 from public.task t where t.id = record_id)
                       when record_type = 'money_entry' then exists (select 1 from public.money_entry m where m.id = record_id)
                       when business_id is null then private.is_account_owner(account_id)
                       else private.is_member(business_id) or private.has_grant(record_type, record_id) end);

-- ---------------------------------------------------------------- duplicate check (CNF-6)

-- Ids of likely duplicates: same business, date, direction, amount and currency (and the same
-- related record when one is given). Runs past RLS so it also finds entries the caller may not
-- see; the API shows only the visible ones and counts the rest. Only for people who may record money.
create function private.money_duplicates(
  p_business_id uuid, p_entry_date date, p_direction text, p_amount numeric, p_currency text,
  p_related_type text, p_related_id uuid, p_exclude_id uuid)
returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, private as $$
  select m.id from public.money_entry m
  where (private.can_see_money(p_business_id) or private.can(p_business_id, 'money', 'create'))
    and m.business_id = p_business_id and m.archived_at is null
    and m.entry_date = p_entry_date and m.direction = p_direction
    and m.amount = p_amount and m.currency = p_currency
    and (p_related_id is null or (m.related_record_type = p_related_type and m.related_record_id = p_related_id))
    and m.id is distinct from p_exclude_id
  order by m.created_at
  limit 20
$$;
revoke execute on function private.money_duplicates(uuid, date, text, numeric, text, text, uuid, uuid) from public;
grant execute on function private.money_duplicates(uuid, date, text, numeric, text, text, uuid, uuid) to app_api, app_worker;

-- ---------------------------------------------------------------- categories

-- Each item is [value, English label, Amharic label].
update public.template set config = config || '{"moneyCategories": {
  "in":  [["sales", "Sales", "ሽያጭ"], ["dealer_payment", "Dealer payment", "የአከፋፋይ ክፍያ"],
          ["spare_parts", "Spare parts", "መለዋወጫ"], ["service", "Service", "አገልግሎት"],
          ["other_income", "Other income", "ሌላ ገቢ"]],
  "out": [["supplier_payment", "Supplier payment", "ለአቅራቢ ክፍያ"], ["freight", "Freight", "የመርከብ ጭነት"],
          ["clearing_duty", "Clearing and duty", "ቀረጥ እና የጉምሩክ ማስተላለፊያ"], ["transport", "Transport", "ትራንስፖርት"],
          ["commission", "Commission", "ኮሚሽን"], ["salaries", "Salaries", "ደመወዝ"], ["rent", "Rent", "ኪራይ"],
          ["utilities", "Utilities", "መብራት፣ ውሃ እና ስልክ"], ["other_expense", "Other expense", "ሌላ ወጪ"]]
}}'::jsonb where id = '01930000-0000-7000-8000-000000000001';

update public.template set config = config || '{"moneyCategories": {
  "in":  [["shop_sales", "Shop sales", "ለሱቆች ሽያጭ"], ["credit_collected", "Credit collected", "የተሰበሰበ ዱቤ"],
          ["empties_deposit", "Empties deposit", "የባዶ ጠርሙስ ማስያዣ"], ["other_income", "Other income", "ሌላ ገቢ"]],
  "out": [["plant_purchase", "Plant purchase", "ከፋብሪካ ግዢ"], ["transport", "Transport", "ትራንስፖርት"],
          ["loading", "Loading and unloading", "መጫን እና ማውረድ"], ["fuel", "Fuel", "ነዳጅ"],
          ["salaries", "Salaries", "ደመወዝ"], ["rent", "Rent", "ኪራይ"], ["other_expense", "Other expense", "ሌላ ወጪ"]]
}}'::jsonb where id = '01930000-0000-7000-8000-000000000002';

update public.template set config = config || '{"moneyCategories": {
  "in":  [["member_savings", "Member savings", "የአባላት ቁጠባ"], ["loan_repayment", "Loan repayment", "የብድር ተመላሽ"],
          ["fees", "Fees", "ክፍያዎች"], ["other_income", "Other income", "ሌላ ገቢ"]],
  "out": [["loan_disbursement", "Loan disbursement", "የተሰጠ ብድር"], ["salaries", "Salaries", "ደመወዝ"],
          ["rent", "Rent", "ኪራይ"], ["office", "Office supplies", "የቢሮ ዕቃዎች"], ["other_expense", "Other expense", "ሌላ ወጪ"]]
}}'::jsonb where id = '01930000-0000-7000-8000-000000000003';

update public.template set config = config || '{"moneyCategories": {
  "in":  [["sales", "Sales", "ሽያጭ"], ["other_income", "Other income", "ሌላ ገቢ"]],
  "out": [["purchases", "Purchases", "ግዢ"], ["salaries", "Salaries", "ደመወዝ"], ["rent", "Rent", "ኪራይ"],
          ["transport", "Transport", "ትራንስፖርት"], ["other_expense", "Other expense", "ሌላ ወጪ"]]
}}'::jsonb where id = '01930000-0000-7000-8000-000000000004';

-- Businesses that already exist get their template's categories too.
insert into public.list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
select b.account_id, b.id, 'money_category_' || d.dir, c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int,
       b.created_by, b.created_by
from public.business b
left join public.template t on t.id = b.template_id
cross join public.template blank
cross join (values ('in'), ('out')) d (dir)
cross join lateral jsonb_array_elements(
  coalesce(t.config -> 'moneyCategories', blank.config -> 'moneyCategories') -> d.dir) with ordinality c (item, ord)
where blank.id = '01930000-0000-7000-8000-000000000004'
on conflict do nothing;

-- migrate:down
-- Entries keep their amounts but lose the category (the categories themselves go).
update public.money_entry set category_id = null
where category_id in (select id from public.list_option where list_key in ('money_category_in', 'money_category_out'));
delete from public.list_option where list_key in ('money_category_in', 'money_category_out');
update public.template set config = config - 'moneyCategories' where account_id is null;

drop function private.money_duplicates(uuid, date, text, numeric, text, text, uuid, uuid);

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

drop policy api_select on public.money_entry;
drop policy api_insert on public.money_entry;
create policy api_select on public.money_entry for select to app_api
  using (private.can_see_money(business_id));
create policy api_insert on public.money_entry for insert to app_api
  with check (private.can_see_money(business_id) and private.can(business_id, 'money', 'create'));
