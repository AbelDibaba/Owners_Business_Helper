-- migrate:up
-- Telegram delivery and the person's notification settings (Day 24; PRD ACT-3, "Alerts";
-- Database_Design.md `profile`, `notification`, `notification_pref`; Architecture.md §7
-- `deliver-notification`, §8 "Notifications"). Agreed on Day 24:
--   * a person links Telegram with a one-time code (valid 15 minutes) through the bot;
--   * one general setting per person: Telegram on or off, and quiet hours (Addis Ababa time) during
--     which Telegram messages wait; per-business and per-event settings are P2;
--   * one notification row per channel: the in-app row is the bell; a `telegram` row records each
--     Telegram delivery (sending, sent, failed);
--   * jobs run in pg-boss (its own `pgboss` schema), inside the API on staging until the worker
--     service is added.

alter table public.profile
  add column telegram_chat_id bigint,
  add column telegram_linked_at timestamptz,
  add column telegram_link_code_hash text,
  add column telegram_link_expires_at timestamptz;
create unique index profile_telegram_code_idx on public.profile (telegram_link_code_hash)
  where telegram_link_code_hash is not null;

create table public.notification_pref (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profile (id) on delete cascade,
  business_id uuid references public.business (id) on delete cascade,  -- null: the general setting
  event_type text,                                                     -- null: every event
  channels text[] not null default '{in_app}',
  quiet_from time,                                                     -- Addis Ababa time
  quiet_to time,
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  constraint notification_pref_channels check (channels <@ array['in_app', 'email', 'telegram', 'sms', 'push']),
  constraint notification_pref_quiet check ((quiet_from is null) = (quiet_to is null) and (quiet_from is null or quiet_from <> quiet_to)),
  unique nulls not distinct (user_id, business_id, event_type)
);
create trigger touch_row before update on public.notification_pref
  for each row execute function private.touch_row();
create trigger audit_row after insert or update or delete on public.notification_pref
  for each row execute function private.audit_row();
alter table public.notification_pref enable row level security;
create policy worker_all on public.notification_pref to app_worker using (true) with check (true);
create policy api_select on public.notification_pref for select to app_api
  using (user_id = private.current_user_id());
create policy api_insert on public.notification_pref for insert to app_api
  with check (user_id = private.current_user_id());
create policy api_update on public.notification_pref for update to app_api
  using (user_id = private.current_user_id()) with check (user_id = private.current_user_id());

-- One row per person, entry and channel: the in-app notice, and one per Telegram delivery.
drop index public.notification_user_activity_idx;
create unique index notification_user_activity_idx on public.notification (user_id, activity_id)
  where activity_id is not null and channel = 'in_app';
create unique index notification_telegram_idx on public.notification (user_id, activity_id)
  where activity_id is not null and channel = 'telegram';

create or replace function private.notify_followers(p_activity_id uuid)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  with a as (
    select a.*, coalesce(b.account_id, a.account_id) as acc,
           coalesce(c.name, p.full_name, 'Someone') || ' ' || replace(a.action, '_', ' ')
             || coalesce(': ' || nullif(a.summary, ''), '') as title
    from public.activity a
    left join public.business b on b.id = a.business_id
    left join public.profile p on p.id = a.actor_user_id
    left join public.contact c on c.id = a.source_contact_id
    where a.id = p_activity_id and a.record_id is not null
  ), owner as (
    select ac.owner_user_id as user_id from public.account ac join a on ac.id = a.acc
  ), followers as (
    select f.user_id, f.level from public.record_follower f join a on f.record_type = a.record_type and f.record_id = a.record_id
    where f.archived_at is null
    union all
    select o.user_id, 'all' from owner o
    where not exists (select 1 from public.record_follower f join a on f.record_type = a.record_type and f.record_id = a.record_id
                      where f.user_id = o.user_id and f.archived_at is null)
  )
  insert into public.notification (user_id, business_id, activity_id, title)
  select fl.user_id, a.business_id, a.id, left(a.title, 300)
  from followers fl cross join a
  where fl.user_id is distinct from a.actor_user_id
    and (fl.level = 'all' or (fl.level = 'outside_only' and a.source_type in ('outside_by_phone', 'outside_direct')))
    and (a.business_id is null
         or fl.user_id = (select user_id from owner)
         or exists (select 1 from public.membership m
                    where m.business_id = a.business_id and m.user_id = fl.user_id and m.archived_at is null))
  on conflict (user_id, activity_id) where activity_id is not null and channel = 'in_app' do nothing;
$$;

create or replace function private.notify_user(p_user_id uuid, p_business_id uuid, p_activity_id uuid, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = pg_catalog, public, private as $$
begin
  if p_business_id is not null and not private.has_membership(p_business_id) then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  insert into public.notification (user_id, business_id, activity_id, title, body)
  values (p_user_id, p_business_id, p_activity_id, p_title, p_body)
  on conflict (user_id, activity_id) where activity_id is not null and channel = 'in_app'
  do update set title = excluded.title, body = excluded.body;
end;
$$;

create or replace function private.retitle_notification(p_user_id uuid, p_activity_id uuid, p_title text)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  update public.notification n set title = p_title
  where n.user_id = p_user_id and n.activity_id = p_activity_id and n.channel = 'in_app'
    and exists (select 1 from public.activity a where a.id = p_activity_id and a.actor_user_id = private.current_user_id());
$$;

-- Only the in-app notice is announced to the open app (the bell).
drop trigger announce on public.notification;
create trigger announce after insert on public.notification
  for each row when (new.channel = 'in_app') execute function private.announce_notification();

-- pg-boss keeps its queue in its own schema; the worker role (which runs the jobs) creates its tables
-- there. The schema belongs to whoever migrates (on staging that user may not act as app_worker).
create schema pgboss;
grant usage, create on schema pgboss to app_worker;

-- migrate:down
drop schema pgboss cascade;

drop trigger announce on public.notification;
create trigger announce after insert on public.notification
  for each row execute function private.announce_notification();

delete from public.notification where channel <> 'in_app';
drop index public.notification_telegram_idx;
drop index public.notification_user_activity_idx;
create unique index notification_user_activity_idx on public.notification (user_id, activity_id) where activity_id is not null;

create or replace function private.notify_followers(p_activity_id uuid)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  with a as (
    select a.*, coalesce(b.account_id, a.account_id) as acc,
           coalesce(c.name, p.full_name, 'Someone') || ' ' || replace(a.action, '_', ' ')
             || coalesce(': ' || nullif(a.summary, ''), '') as title
    from public.activity a
    left join public.business b on b.id = a.business_id
    left join public.profile p on p.id = a.actor_user_id
    left join public.contact c on c.id = a.source_contact_id
    where a.id = p_activity_id and a.record_id is not null
  ), owner as (
    select ac.owner_user_id as user_id from public.account ac join a on ac.id = a.acc
  ), followers as (
    select f.user_id, f.level from public.record_follower f join a on f.record_type = a.record_type and f.record_id = a.record_id
    where f.archived_at is null
    union all
    select o.user_id, 'all' from owner o
    where not exists (select 1 from public.record_follower f join a on f.record_type = a.record_type and f.record_id = a.record_id
                      where f.user_id = o.user_id and f.archived_at is null)
  )
  insert into public.notification (user_id, business_id, activity_id, title)
  select fl.user_id, a.business_id, a.id, left(a.title, 300)
  from followers fl cross join a
  where fl.user_id is distinct from a.actor_user_id
    and (fl.level = 'all' or (fl.level = 'outside_only' and a.source_type in ('outside_by_phone', 'outside_direct')))
    and (a.business_id is null
         or fl.user_id = (select user_id from owner)
         or exists (select 1 from public.membership m
                    where m.business_id = a.business_id and m.user_id = fl.user_id and m.archived_at is null))
  on conflict (user_id, activity_id) where activity_id is not null do nothing;
$$;

create or replace function private.notify_user(p_user_id uuid, p_business_id uuid, p_activity_id uuid, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = pg_catalog, public, private as $$
begin
  if p_business_id is not null and not private.has_membership(p_business_id) then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  insert into public.notification (user_id, business_id, activity_id, title, body)
  values (p_user_id, p_business_id, p_activity_id, p_title, p_body)
  on conflict (user_id, activity_id) where activity_id is not null
  do update set title = excluded.title, body = excluded.body;
end;
$$;

create or replace function private.retitle_notification(p_user_id uuid, p_activity_id uuid, p_title text)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  update public.notification n set title = p_title
  where n.user_id = p_user_id and n.activity_id = p_activity_id
    and exists (select 1 from public.activity a where a.id = p_activity_id and a.actor_user_id = private.current_user_id());
$$;

drop table public.notification_pref;
drop index public.profile_telegram_code_idx;
alter table public.profile
  drop column telegram_chat_id,
  drop column telegram_linked_at,
  drop column telegram_link_code_hash,
  drop column telegram_link_expires_at;
