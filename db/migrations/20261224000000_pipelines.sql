-- migrate:up
-- Day 16: pipelines and stages (PRD principle 3, PIP-1; API_Documentation.md §7 "Pipelines";
-- Database_Design.md `pipeline_def`, `pipeline_stage`). Agreed on Day 16:
--   * each pipeline has its own code prefix (SH-012, LA-003);
--   * two ready-made pipelines, "Import from China" and "Local assembler" (stages from the PRD),
--     come with the "Import and sales" template and are added to existing businesses that have
--     Pipelines switched on; any business with Pipelines on can add them from settings;
--   * a stage has one name, in whatever language the owner types;
--   * stages removed from a pipeline are archived, never deleted (the tables and rules exist since Day 1).

alter table public.pipeline_def add column code_prefix text check (code_prefix ~ '^[A-Z]{1,4}$');

-- The ready-made catalogue lives on the "Import and sales" template; `pipelines` lists the ones
-- that template starts with.
update public.template
set config = config || '{
  "pipelines": ["import_from_china", "local_assembler"],
  "readyMadePipelines": {
    "import_from_china": {
      "name": "Import from China", "recordLabel": "Shipment", "codePrefix": "SH",
      "stages": ["In production", "Shipped from China", "At Djibouti", "In transit", "At Modjo",
                 "Customs declared", "Duties paid", "Released", "Delivered to warehouse"]
    },
    "local_assembler": {
      "name": "Local assembler", "recordLabel": "Order", "codePrefix": "LA",
      "stages": ["Ordered", "Ready at assembler", "Delivered"]
    }
  }
}'::jsonb
where id = '01930000-0000-7000-8000-000000000001';

-- Adds a ready-made pipeline with its stages (the last stage is final). Used here, when a business
-- is created from a template, and from settings. Runs with the caller's rights (owner only).
create function private.add_ready_made_pipeline(p_business_id uuid, p_key text, p_user_id uuid)
returns uuid
language plpgsql volatile set search_path = pg_catalog, public, private as $$
declare
  spec jsonb;
  def_id uuid := gen_random_uuid();
begin
  select config -> 'readyMadePipelines' -> p_key into spec
  from public.template where id = '01930000-0000-7000-8000-000000000001';
  if spec is null then
    return null;
  end if;
  insert into public.pipeline_def (id, business_id, name, record_label, code_prefix, created_by, updated_by)
  values (def_id, p_business_id, spec ->> 'name', spec ->> 'recordLabel', spec ->> 'codePrefix', p_user_id, p_user_id);
  insert into public.pipeline_stage (pipeline_def_id, name, sort_order, is_final, created_by, updated_by)
  select def_id, s.name, s.ord::int, s.ord = jsonb_array_length(spec -> 'stages'), p_user_id, p_user_id
  from jsonb_array_elements_text(spec -> 'stages') with ordinality s (name, ord);
  return def_id;
end
$$;
revoke execute on function private.add_ready_made_pipeline(uuid, text, uuid) from public;
grant execute on function private.add_ready_made_pipeline(uuid, text, uuid) to app_api, app_worker;

-- Existing businesses with Pipelines on and no pipelines yet (e.g. Sanpolo EV) get both.
select private.add_ready_made_pipeline(b.id, k.key, a.owner_user_id)
from public.business b
join public.account a on a.id = b.account_id
join public.business_module m on m.business_id = b.id and m.module = 'pipelines' and m.enabled
cross join (values ('import_from_china'), ('local_assembler')) k (key)
where b.archived_at is null
  and not exists (select 1 from public.pipeline_def d where d.business_id = b.id)
order by b.id, k.key;

-- migrate:down
-- Removes ready-made pipelines that no record uses yet.
delete from public.pipeline_stage s
using public.pipeline_def d
where s.pipeline_def_id = d.id and d.code_prefix in ('SH', 'LA')
  and not exists (select 1 from public.pipeline_record r where r.pipeline_def_id = d.id);
delete from public.pipeline_def d
where d.code_prefix in ('SH', 'LA')
  and not exists (select 1 from public.pipeline_record r where r.pipeline_def_id = d.id)
  and not exists (select 1 from public.pipeline_stage s where s.pipeline_def_id = d.id);

drop function private.add_ready_made_pipeline(uuid, text, uuid);

update public.template set config = config - 'pipelines' - 'readyMadePipelines'
where id = '01930000-0000-7000-8000-000000000001';

alter table public.pipeline_def drop column code_prefix;
