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
-- Archives shipments, purchase orders and models left behind by a browser test ("E2E " names, or an
-- order to an "E2E " supplier and the shipment it started).
update public.pipeline_record set archived_at = now() where archived_at is null
  and (title like 'E2E %' or purchase_order_id in (select o.id from public.purchase_order o
                                                   join public.contact c on c.id = o.supplier_contact_id where c.name like 'E2E %'));
update public.purchase_order set archived_at = now() where archived_at is null
  and supplier_contact_id in (select id from public.contact where name like 'E2E %');
update public.product set archived_at = now() where name like 'E2E %' and archived_at is null;
-- Archives units left behind by a browser test (chassis numbers start with "E2E", or received on an
-- order to an "E2E " supplier) and "E2E " locations (Day 19).
update public.unit set archived_at = now() where archived_at is null
  and (serial_no like 'E2E%' or purchase_order_id in (select o.id from public.purchase_order o
                                                      join public.contact c on c.id = o.supplier_contact_id where c.name like 'E2E %'));
update public.location set archived_at = now() where name like 'E2E %' and archived_at is null;
-- The app saves the language to the profile (Day 24); browser tests start in English, unlinked from Telegram.
update public.profile set language = null, telegram_chat_id = null, telegram_linked_at = null
 where phone in ('+251911000001', '+251911000002');
