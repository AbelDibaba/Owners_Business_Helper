-- migrate:up
-- Better Auth's tables in the auth schema (Database_Design.md "Core and access tables": auth.user,
-- auth.session, auth.account, auth.verification). Matches better-auth 1.7.30's core schema plus the
-- phone-number and admin plugins, with columns renamed to snake_case through Better Auth's
-- field mapping (apps/api/src/auth.ts). Ids are UUID v7 made by the API.
-- Only the app_auth role uses these tables (default privileges from the roles migration).

create table auth."user" (
  id uuid primary key,
  name text not null,
  email text not null unique,                         -- placeholder address for phone-only users
  email_verified boolean not null default false,
  image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- phone-number plugin
  phone_number text unique,
  phone_number_verified boolean,
  -- admin plugin
  role text,
  banned boolean,
  ban_reason text,
  ban_expires timestamptz
);

create table auth.session (
  id uuid primary key,
  expires_at timestamptz not null,
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ip_address text,
  user_agent text,
  user_id uuid not null references auth."user" (id) on delete cascade,
  impersonated_by uuid                                -- admin plugin
);
create index session_user_idx on auth.session (user_id);

create table auth.account (
  id uuid primary key,
  account_id text not null,
  provider_id text not null,                          -- "credential" for phone/email + password
  user_id uuid not null references auth."user" (id) on delete cascade,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,                                      -- password hash (never the password itself)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index account_user_idx on auth.account (user_id);

create table auth.verification (
  id uuid primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index verification_identifier_idx on auth.verification (identifier);

-- profile.id = auth.user.id (Database_Design.md "profile")
alter table public.profile
  add constraint profile_id_auth_user_fkey foreign key (id) references auth."user" (id);

-- migrate:down
alter table public.profile drop constraint profile_id_auth_user_fkey;
drop table auth.verification;
drop table auth.account;
drop table auth.session;
drop table auth."user";
