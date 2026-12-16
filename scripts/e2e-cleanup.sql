-- Archives businesses left behind by an interrupted browser test (names start with "E2E ").
update public.business set archived_at = now() where name like 'E2E %' and archived_at is null;
