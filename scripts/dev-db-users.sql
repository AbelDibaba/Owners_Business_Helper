-- Local development and CI only: login users for each app role.
-- Staging and production create their own users with strong passwords (never in the repository).
-- Safe to run again; pnpm db:check runs it after rebuilding the roles.
do $$
begin
  if not exists (select from pg_roles where rolname = 'obh_api') then
    create role obh_api login password 'obh_api_dev';
  end if;
  if not exists (select from pg_roles where rolname = 'obh_auth') then
    create role obh_auth login password 'obh_auth_dev';
  end if;
  if not exists (select from pg_roles where rolname = 'obh_worker') then
    create role obh_worker login password 'obh_worker_dev';
  end if;
end
$$;
-- Granted every time: rolling back the roles migration drops these memberships.
grant app_api to obh_api;
grant app_auth to obh_auth;
grant app_worker to obh_worker;
-- Better Auth's connection looks in the auth schema first.
alter role obh_auth set search_path = auth;
