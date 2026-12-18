-- Archives businesses left behind by an interrupted browser test (names start with "E2E ").
update public.business set archived_at = now() where name like 'E2E %' and archived_at is null;
-- Removes the business access of people invited by a browser test (names start with "E2E ").
update public.membership set archived_at = now()
where archived_at is null and user_id in (select id from public.profile where full_name like 'E2E %');
-- Withdraws escalations left behind by an interrupted browser test (titles start with "E2E ").
update public.escalation set archived_at = now() where title like 'E2E %' and archived_at is null;
-- Archives tasks left behind by a browser test (titles start with "E2E ").
update public.task set archived_at = now() where title like 'E2E %' and archived_at is null;
-- Archives money entries left behind by a browser test (notes start with "E2E ").
update public.money_entry set archived_at = now() where description like 'E2E %' and archived_at is null;
-- Archives documents left behind by a browser test (titles start with "E2E ").
update public.document set archived_at = now() where title like 'E2E %' and archived_at is null;
-- Archives contacts left behind by a browser test (names start with "E2E ").
update public.contact set archived_at = now() where name like 'E2E %' and archived_at is null;
-- Archives quick logs left behind by a browser test (text starts with "E2E ").
update public.note set archived_at = now() where is_quick_log and body like 'E2E %' and archived_at is null;
-- Archives notes left behind by a browser test (text starts with "E2E ").
update public.note set archived_at = now() where not is_quick_log and body like 'E2E %' and archived_at is null;
-- Archives pipelines left behind by a browser test (names start with "E2E ").
update public.pipeline_def set archived_at = now() where name like 'E2E %' and archived_at is null;
