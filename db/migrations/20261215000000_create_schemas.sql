-- migrate:up
-- Schemas from Database_Design.md "Approach and conventions":
--   public  = app tables (RLS on every table)
--   private = internal tables and functions (audit_log, sequence_counter, RLS helpers)
--   auth    = Better Auth's tables (user, session, account, verification)
create schema if not exists private;
create schema if not exists auth;

-- Fast search on contact names, codes and serial numbers (Database_Design.md, Platform services)
create extension if not exists pg_trgm;

-- migrate:down
drop extension if exists pg_trgm;
drop schema if exists auth;
drop schema if exists private;
