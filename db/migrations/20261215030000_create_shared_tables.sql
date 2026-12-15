-- migrate:up
-- Shared building blocks (Database_Design.md "Shared building blocks"), Week 1 MVP subset:
-- list_option, contact, escalation, task, money_entry, document, note, plus readable codes.
-- Tables that can live in the owner's General space (business_id null) also carry account_id,
-- so row-level security knows whose General space a row belongs to (Tenancy convention).
-- Columns pointing at tables built in later weeks (product, purchase_order, sale, ...) get
-- their foreign keys when those tables are created.

-- Owner-editable lists: money categories, contact types, escalation types, sizes, ...
create table public.list_option (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.account (id),
  business_id uuid references public.business (id),   -- null = General / shared across the account
  list_key text not null,                             -- e.g. money_category, contact_type
  value text not null,
  label_en text,
  label_am text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique nulls not distinct (account_id, business_id, list_key, value)
);

create table public.contact (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.account (id),
  business_id uuid references public.business (id),   -- null = General
  type text,                                          -- value from list_option (contact_type)
  name text not null,
  company text,
  phone text,
  alt_phone text,
  telegram text,
  town text,
  tin text,
  notes text,
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index contact_account_business_idx on public.contact (account_id, business_id);
create index contact_name_trgm_idx on public.contact using gin (name gin_trgm_ops);  -- fast name search

alter table public.membership
  add constraint membership_contact_id_fkey foreign key (contact_id) references public.contact (id);

create table public.escalation (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  code text,                                          -- e.g. ES-012, from private.next_code
  type text check (type in ('approval', 'problem', 'big_debtor', 'info', 'custom')),
  title text not null,
  description text,
  amount numeric(18,2) check (amount >= 0),
  currency char(3),
  priority text,
  status text not null default 'open' check (status in ('open', 'approved', 'rejected', 'converted', 'closed')),
  raised_by uuid references public.profile (id),
  decided_by uuid references public.profile (id),
  decided_at timestamptz,
  decision_note text,
  related_record_type text,
  related_record_id uuid,
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique (business_id, code)
);
create index escalation_status_idx on public.escalation (business_id, status);
create index escalation_created_idx on public.escalation (business_id, created_at desc);

create table public.task (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.account (id),
  business_id uuid references public.business (id),   -- null = General
  title text not null,
  description text,
  assignee_user_id uuid references public.profile (id),
  due_date date,
  priority text,
  status text not null default 'open',                -- values not fixed in the docs yet
  recurrence text,                                    -- RRULE text
  source_escalation_id uuid references public.escalation (id),
  related_record_type text,
  related_record_id uuid,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index task_status_idx on public.task (account_id, business_id, status);
create index task_assignee_idx on public.task (assignee_user_id, status, due_date);

create table public.money_entry (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  location_id uuid references public.location (id),
  entry_date date not null default current_date,
  direction text not null check (direction in ('in', 'out')),
  amount numeric(18,2) not null check (amount >= 0),  -- never negative; direction carries the sign
  currency char(3) not null default 'ETB',
  fx_rate numeric(18,6) check (fx_rate > 0),
  amount_etb numeric(18,2),
  channel text check (channel in ('cash', 'bank', 'telebirr', 'cbe_birr', 'other')),
  account_label text,
  category_id uuid references public.list_option (id),
  contact_id uuid references public.contact (id),
  related_record_type text,
  related_record_id uuid,
  reference_no text,
  description text,
  entered_by uuid references public.profile (id),
  source_type text check (source_type in ('owner', 'staff', 'outside_by_phone', 'outside_direct', 'system')),
  source_contact_id uuid references public.contact (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index money_entry_date_idx on public.money_entry (business_id, entry_date desc);
create index money_entry_created_idx on public.money_entry (business_id, created_at desc);
-- Duplicate check lookup (CNF-6)
create index money_entry_duplicate_idx on public.money_entry (business_id, related_record_id, amount, entry_date);

-- amount_etb = amount * fx_rate (Database_Design.md "Checks"). For ETB entries amount_etb is
-- filled from amount when missing; a mismatch of more than one cent is rejected.
create function private.check_amount_etb() returns trigger
language plpgsql as $$
begin
  if new.currency = 'ETB' and new.amount is not null then
    if new.fx_rate is not null and new.fx_rate <> 1 then
      raise exception 'fx_rate must be 1 or empty for ETB amounts' using errcode = 'check_violation';
    end if;
    new.amount_etb := coalesce(new.amount_etb, new.amount);
  end if;
  if new.amount is not null and new.fx_rate is not null and new.amount_etb is not null
     and abs(new.amount_etb - round(new.amount * new.fx_rate, 2)) > 0.01 then
    raise exception 'amount_etb (%) does not equal amount * fx_rate (%)',
      new.amount_etb, round(new.amount * new.fx_rate, 2) using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger check_amount_etb before insert or update on public.money_entry
  for each row execute function private.check_amount_etb();

create table public.document (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  record_type text,
  record_id uuid,
  doc_type text,
  title text,
  file_key text not null,                             -- R2 path {account}/{business}/{type}/{record}/{file}
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  issue_date date,
  expiry_date date,
  uploaded_by uuid references public.profile (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index document_record_idx on public.document (record_type, record_id);
create index document_expiry_idx on public.document (expiry_date) where expiry_date is not null and archived_at is null;

-- Notes, decisions and quick log entries (is_quick_log = true)
create table public.note (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.account (id),
  business_id uuid references public.business (id),   -- null = General
  record_type text,
  record_id uuid,
  contact_id uuid references public.contact (id),
  body text,
  is_decision boolean not null default false,
  decided_on date,
  is_quick_log boolean not null default false,
  amount numeric(18,2) check (amount >= 0),
  currency char(3),
  converted_record_type text,
  converted_record_id uuid,
  author_id uuid references public.profile (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index note_record_idx on public.note (record_type, record_id);
create index note_quick_log_idx on public.note (account_id, created_at desc) where is_quick_log and converted_record_id is null;

-- Readable codes such as SH-012 or ES-007 (Database_Design.md "Human codes")
create table private.sequence_counter (
  business_id uuid not null references public.business (id),
  prefix text not null,
  next_value integer not null default 1,
  primary key (business_id, prefix)
);

-- Returns the next code for a business and prefix, e.g. next_code(b, 'SH') -> 'SH-012'.
-- Locks the counter row, so two people saving at once never get the same code.
create function private.next_code(p_business_id uuid, p_prefix text) returns text
language plpgsql security definer set search_path = pg_catalog, private as $$
declare n integer;
begin
  insert into private.sequence_counter as c (business_id, prefix, next_value)
  values (p_business_id, p_prefix, 2)
  on conflict (business_id, prefix) do update set next_value = c.next_value + 1
  returning c.next_value - 1 into n;
  return p_prefix || '-' || case when n < 1000 then lpad(n::text, 3, '0') else n::text end;
end
$$;
revoke execute on function private.next_code(uuid, text) from public;
grant usage on schema private to app_api;
grant execute on function private.next_code(uuid, text) to app_api, app_worker;

do $$
declare t text;
begin
  foreach t in array array['list_option', 'contact', 'escalation', 'task', 'money_entry', 'document', 'note']
  loop
    execute format('create trigger touch_row before update on public.%I
                    for each row execute function private.touch_row()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;

-- migrate:down
revoke usage on schema private from app_api;
drop function private.next_code(uuid, text);
drop table private.sequence_counter;
drop table public.note;
drop table public.document;
drop table public.money_entry;
drop function private.check_amount_etb();
drop table public.task;
drop table public.escalation;
alter table public.membership drop constraint membership_contact_id_fkey;
drop table public.contact;
drop table public.list_option;
