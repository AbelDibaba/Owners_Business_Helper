-- migrate:up
-- Database roles from Architecture.md §4 and Database_Design.md "Indexes, constraints and data rules".
-- These are NOLOGIN group roles. Each environment creates its own login users and grants them
-- one of these roles, so no password ever lives in a migration.
--   app_api    : the Node API. Row-level security applies. No DELETE (nothing is hard-deleted).
--   app_worker : the background worker and a few admin operations. Full DML.
--                (Bypassing RLS is set up with the RLS policies on Day 4.)
--   app_auth   : Better Auth. Only the auth schema.
-- Tables are owned by the user that runs migrations (the docs' app_owner).
do $$
begin
  if not exists (select from pg_roles where rolname = 'app_api') then create role app_api nologin; end if;
  if not exists (select from pg_roles where rolname = 'app_worker') then create role app_worker nologin; end if;
  if not exists (select from pg_roles where rolname = 'app_auth') then create role app_auth nologin; end if;
end
$$;

grant usage on schema public to app_api, app_worker;
grant usage on schema private to app_worker;
grant usage on schema auth to app_auth;

-- Privileges for every table created from now on by the migration user.
alter default privileges in schema public grant select, insert, update on tables to app_api;
alter default privileges in schema public grant select, insert, update, delete on tables to app_worker;
alter default privileges in schema public grant usage, select on sequences to app_api, app_worker;
alter default privileges in schema private grant select, insert, update, delete on tables to app_worker;
alter default privileges in schema auth grant select, insert, update, delete on tables to app_auth;

-- migrate:down
alter default privileges in schema auth revoke select, insert, update, delete on tables from app_auth;
alter default privileges in schema private revoke select, insert, update, delete on tables from app_worker;
alter default privileges in schema public revoke usage, select on sequences from app_api, app_worker;
alter default privileges in schema public revoke select, insert, update, delete on tables from app_worker;
alter default privileges in schema public revoke select, insert, update on tables from app_api;
revoke usage on schema auth from app_auth;
revoke usage on schema private from app_worker;
revoke usage on schema public from app_api, app_worker;
drop role if exists app_auth;
drop role if exists app_worker;
drop role if exists app_api;
