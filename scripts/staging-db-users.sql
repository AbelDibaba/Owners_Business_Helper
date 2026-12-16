-- Staging and production: login users for each app role, with passwords passed in by
-- scripts/setup-staging-db.sh (psql variables api_pw, auth_pw, worker_pw). Nothing secret is
-- stored here. Running it again sets new passwords (rotation): update Render's settings after.
select format('create role obh_api login password %L', :'api_pw')
  where not exists (select from pg_roles where rolname = 'obh_api') \gexec
select format('create role obh_auth login password %L', :'auth_pw')
  where not exists (select from pg_roles where rolname = 'obh_auth') \gexec
select format('create role obh_worker login password %L', :'worker_pw')
  where not exists (select from pg_roles where rolname = 'obh_worker') \gexec
select format('alter role obh_api login password %L', :'api_pw') \gexec
select format('alter role obh_auth login password %L', :'auth_pw') \gexec
select format('alter role obh_worker login password %L', :'worker_pw') \gexec
grant app_api to obh_api;
grant app_auth to obh_auth;
grant app_worker to obh_worker;
-- Better Auth's connection looks in the auth schema first.
alter role obh_auth set search_path = auth;
