-- migrate:up
-- Activity feed, notifications and the audit log (Database_Design.md "Activity, conflicts and audit").

-- The user and information source the API sets at the start of each transaction:
--   select set_config('app.user_id', '<uuid>', true), set_config('app.source_type', 'staff', true);
-- RLS helpers (Day 4) build on current_user_id().
create function private.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;
grant execute on function private.current_user_id() to app_api, app_worker;

-- The feed on each record and on the owner's dashboard. Written by the API; never edited.
create table public.activity (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.account (id),
  business_id uuid references public.business (id),   -- null = General
  record_type text not null,
  record_id uuid not null,
  actor_user_id uuid references public.profile (id),
  source_type text check (source_type in ('owner', 'staff', 'outside_by_phone', 'outside_direct', 'system')),
  source_contact_id uuid references public.contact (id),
  action text not null,                               -- created, stage_recorded, confirmed, corrected, ...
  summary text,
  created_at timestamptz not null default now()
);
create index activity_record_idx on public.activity (record_type, record_id, created_at desc);
create index activity_business_idx on public.activity (business_id, created_at desc);

create table public.notification (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profile (id),
  business_id uuid references public.business (id),
  activity_id uuid references public.activity (id),
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'telegram', 'sms', 'push')),
  title text not null,
  body text,
  sent_at timestamptz,
  read_at timestamptz,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create index notification_user_idx on public.notification (user_id, read_at);

create trigger touch_row before update on public.notification
  for each row execute function private.touch_row();
alter table public.activity enable row level security;
alter table public.notification enable row level security;

-- Every insert, update, archive and delete, written by trigger. Partitioned by month.
create table private.audit_log (
  id uuid not null default gen_random_uuid(),
  table_name text not null,
  record_id uuid,
  operation text not null check (operation in ('insert', 'update', 'archive', 'delete')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  source_type text,
  changed_at timestamptz not null default now(),
  primary key (id, changed_at)
) partition by range (changed_at);
create index audit_log_record_idx on private.audit_log (table_name, record_id, changed_at desc);

-- Rows outside every monthly partition land here, so an insert never fails.
create table private.audit_log_default partition of private.audit_log default;

-- Creates the partition for the month containing p_month. A worker job will call this
-- ahead of time each month once the worker exists (Week 5).
create function private.create_audit_partition(p_month date) returns void
language plpgsql as $$
declare
  start_at date := date_trunc('month', p_month)::date;
  part text := 'audit_log_' || to_char(p_month, 'YYYY_MM');
begin
  execute format(
    'create table if not exists private.%I partition of private.audit_log for values from (%L) to (%L)',
    part, start_at, (start_at + interval '1 month')::date);
end
$$;

-- This month and the next twelve.
select private.create_audit_partition((date_trunc('month', now()) + make_interval(months => m))::date)
from generate_series(0, 12) as m;

create function private.audit_row() returns trigger
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare
  op text := lower(tg_op);
  old_j jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_j jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and old_j ->> 'archived_at' is null and new_j ->> 'archived_at' is not null then
    op := 'archive';
  end if;
  insert into private.audit_log (table_name, record_id, operation, old_data, new_data, changed_by, source_type)
  values (tg_table_name, (coalesce(new_j, old_j) ->> 'id')::uuid, op, old_j, new_j,
          private.current_user_id(), nullif(current_setting('app.source_type', true), ''));
  return null;
end
$$;
revoke execute on function private.audit_row() from public;

do $$
declare t text;
begin
  foreach t in array array[
    'profile', 'account', 'template', 'business', 'location', 'role', 'role_permission',
    'membership', 'access_grant', 'list_option', 'contact', 'escalation', 'task', 'money_entry',
    'document', 'note', 'pipeline_def', 'pipeline_stage', 'pipeline_record', 'stage_event', 'unit']
  loop
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function private.audit_row()', t);
  end loop;
end
$$;

-- migrate:down
do $$
declare t text;
begin
  foreach t in array array[
    'profile', 'account', 'template', 'business', 'location', 'role', 'role_permission',
    'membership', 'access_grant', 'list_option', 'contact', 'escalation', 'task', 'money_entry',
    'document', 'note', 'pipeline_def', 'pipeline_stage', 'pipeline_record', 'stage_event', 'unit']
  loop
    execute format('drop trigger audit_row on public.%I', t);
  end loop;
end
$$;
drop function private.audit_row();
drop function private.create_audit_partition(date);
drop table private.audit_log;
drop table public.notification;
drop table public.activity;
drop function private.current_user_id();
