-- migrate:up
-- In-app notifications and following records (Day 23; PRD ACT-3, the per-record part of ACT-4;
-- Database_Design.md `record_follower`, `notification`; Architecture.md §6 "Live activity feed and
-- notification badge", §8 "Notifications"). Agreed on Day 23:
--   * the owner follows every record of their businesses without a row; a row records a person's
--     choice (all, outside_only, none) or the creator / a task's assignee following automatically;
--   * when someone enters something on a record, its followers (not the person who did it) get one
--     notification each; "outside_only" followers only for entries by outside parties;
--   * a new notification sends a PostgreSQL NOTIFY so the API can push it over the WebSocket.

create table public.record_follower (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.business (id) on delete cascade,   -- null: the General space
  record_type text not null,
  record_id uuid not null,
  user_id uuid not null references public.profile (id) on delete cascade,
  level text not null check (level in ('all', 'outside_only', 'none')),
  automatic boolean not null default false,            -- true: followed as creator or assignee, not chosen
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique (record_type, record_id, user_id)
);
create index record_follower_user_idx on public.record_follower (user_id);

create trigger touch_row before update on public.record_follower
  for each row execute function private.touch_row();
create trigger audit_row after insert or update or delete on public.record_follower
  for each row execute function private.audit_row();
alter table public.record_follower enable row level security;
create policy worker_all on public.record_follower to app_worker using (true) with check (true);
-- A person reads and sets only their own following; the API checks they can see the record.
create policy api_select on public.record_follower for select to app_api
  using (user_id = private.current_user_id());
create policy api_insert on public.record_follower for insert to app_api
  with check (user_id = private.current_user_id());
create policy api_update on public.record_follower for update to app_api
  using (user_id = private.current_user_id()) with check (user_id = private.current_user_id());

-- One notification per person per entry (a specific message replaces the general one).
delete from public.notification n using public.notification d
 where n.activity_id is not null and n.activity_id = d.activity_id and n.user_id = d.user_id
   and (n.created_at, n.id::text) > (d.created_at, d.id::text);
create unique index notification_user_activity_idx on public.notification (user_id, activity_id) where activity_id is not null;
create index notification_user_created_idx on public.notification (user_id, created_at desc);

-- Creator or assignee following automatically; never overrides a row that is already there.
create function private.follow_auto(p_business_id uuid, p_record_type text, p_record_id uuid, p_user_id uuid)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  insert into public.record_follower (business_id, record_type, record_id, user_id, level, automatic, created_by, updated_by)
  select p_business_id, p_record_type, p_record_id, p_user_id, 'all', true, private.current_user_id(), private.current_user_id()
  where p_user_id is not null
  on conflict (record_type, record_id, user_id) do nothing;
$$;

-- One notification per follower of the entry's record, except whoever made the entry. The owner of
-- the account follows unless they chose otherwise; others need a row and must still belong to the
-- business. The title is a plain-English fallback (Telegram, email); the app shows the entry itself.
create function private.notify_followers(p_activity_id uuid)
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

-- A notification for one person about an entry (task assigned, decision made, ...). It replaces the
-- general follower notice for the same entry. Same rule as inserting directly: the business must be
-- one the person acting belongs to.
create function private.notify_user(p_user_id uuid, p_business_id uuid, p_activity_id uuid, p_title text, p_body text)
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

-- Gives a clearer title to a follower notice someone already got (e.g. "Kidus recorded At Modjo on
-- SH-012"), without notifying anyone who chose not to follow. Only the person who made the entry.
create function private.retitle_notification(p_user_id uuid, p_activity_id uuid, p_title text)
returns void
language sql security definer set search_path = pg_catalog, public, private as $$
  update public.notification n set title = p_title
  where n.user_id = p_user_id and n.activity_id = p_activity_id
    and exists (select 1 from public.activity a where a.id = p_activity_id and a.actor_user_id = private.current_user_id());
$$;

revoke execute on function private.follow_auto(uuid, text, uuid, uuid), private.notify_followers(uuid),
  private.notify_user(uuid, uuid, uuid, text, text), private.retitle_notification(uuid, uuid, text) from public;
grant execute on function private.follow_auto(uuid, text, uuid, uuid), private.notify_followers(uuid),
  private.notify_user(uuid, uuid, uuid, text, text), private.retitle_notification(uuid, uuid, text) to app_api, app_worker;

-- The API listens on this channel and pushes `{ type: "notification", id }` to the person's open app.
create function private.announce_notification()
returns trigger
language plpgsql set search_path = pg_catalog, public, private as $$
begin
  perform pg_notify('obh_notification', json_build_object('id', new.id, 'user_id', new.user_id)::text);
  return new;
end;
$$;
create trigger announce after insert on public.notification
  for each row execute function private.announce_notification();

-- migrate:down
drop trigger announce on public.notification;
drop function private.announce_notification();
drop function private.retitle_notification(uuid, uuid, text);
drop function private.notify_user(uuid, uuid, uuid, text, text);
drop function private.notify_followers(uuid);
drop function private.follow_auto(uuid, text, uuid, uuid);
drop index public.notification_user_created_idx;
drop index public.notification_user_activity_idx;
drop table public.record_follower;
