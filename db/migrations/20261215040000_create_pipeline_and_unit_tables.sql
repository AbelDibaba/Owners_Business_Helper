-- migrate:up
-- Pipelines and units (Database_Design.md "Operations tables"), Week 1 MVP subset.
-- purchase_order_id, product_id and sale_id get foreign keys when those tables are built.

create table public.pipeline_def (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  name text not null,                                 -- EV shipment, dealer onboarding, new company setup
  record_label text,                                  -- what one case is called, e.g. "Shipment"
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index pipeline_def_business_idx on public.pipeline_def (business_id);

create table public.pipeline_stage (
  id uuid primary key default gen_random_uuid(),
  pipeline_def_id uuid not null references public.pipeline_def (id),
  name text not null,
  sort_order integer not null default 0,
  max_days integer check (max_days > 0),             -- alert limit (PIP-2)
  required_doc_types text[],
  is_optional boolean not null default false,
  is_final boolean not null default false,
  applies_to_sourcing text[],                         -- null = all sourcing types
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index pipeline_stage_def_idx on public.pipeline_stage (pipeline_def_id, sort_order);

create table public.pipeline_record (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  pipeline_def_id uuid not null references public.pipeline_def (id),
  code text,                                          -- e.g. SH-012
  title text,
  purchase_order_id uuid,                             -- FK added with purchase_order
  contact_id uuid references public.contact (id),     -- e.g. the clearing agent
  current_stage_id uuid references public.pipeline_stage (id),
  current_stage_since timestamptz,
  status text not null default 'active' check (status in ('active', 'done', 'cancelled')),
  custom jsonb not null default '{}',                 -- container no., bill of lading no., ...
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique (business_id, code)
);
create index pipeline_record_status_idx on public.pipeline_record (business_id, status);
create index pipeline_record_created_idx on public.pipeline_record (business_id, created_at desc);
create index pipeline_record_code_trgm_idx on public.pipeline_record using gin (code gin_trgm_ops);

-- Each stage reached; never overwritten. A correction is a new row with corrects_event_id (CNF-4).
create table public.stage_event (
  id uuid primary key default gen_random_uuid(),
  pipeline_record_id uuid not null references public.pipeline_record (id),
  stage_id uuid not null references public.pipeline_stage (id),
  occurred_on date,
  note text,
  entered_by uuid references public.profile (id),
  source_type text check (source_type in ('owner', 'staff', 'outside_by_phone', 'outside_direct', 'system')),
  source_contact_id uuid references public.contact (id),
  status text not null default 'recorded'
    check (status in ('recorded', 'pending_confirmation', 'confirmed', 'corrected', 'cancelled')),
  confirmed_by uuid references public.profile (id),
  confirmed_at timestamptz,
  corrects_event_id uuid references public.stage_event (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
-- Same stage twice (CNF-2): only one active event per record and stage.
create unique index stage_event_one_active_idx on public.stage_event (pipeline_record_id, stage_id)
  where status in ('recorded', 'pending_confirmation', 'confirmed');
create index stage_event_record_idx on public.stage_event (pipeline_record_id, created_at);

-- One tracked item, e.g. one bajaj
create table public.unit (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  product_id uuid,                                    -- FK added with product
  serial_no text,                                     -- chassis number; unique per business
  identifiers jsonb not null default '{}',            -- motor no., battery no., ...
  location_id uuid references public.location (id),
  holder_contact_id uuid references public.contact (id),  -- dealer holding it
  status text not null default 'ordered'
    check (status in ('ordered', 'in_transit', 'in_stock', 'at_dealer', 'sold', 'returned', 'written_off')),
  pipeline_record_id uuid references public.pipeline_record (id),
  landed_cost_etb numeric(18,2) check (landed_cost_etb >= 0),
  sale_id uuid,                                       -- FK added with sale
  warranty_until date,
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique (business_id, serial_no)
);
create index unit_status_idx on public.unit (business_id, status);
create index unit_serial_trgm_idx on public.unit using gin (serial_no gin_trgm_ops);

do $$
declare t text;
begin
  foreach t in array array['pipeline_def', 'pipeline_stage', 'pipeline_record', 'stage_event', 'unit']
  loop
    execute format('create trigger touch_row before update on public.%I
                    for each row execute function private.touch_row()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;

-- migrate:down
drop table public.unit;
drop table public.stage_event;
drop table public.pipeline_record;
drop table public.pipeline_stage;
drop table public.pipeline_def;
