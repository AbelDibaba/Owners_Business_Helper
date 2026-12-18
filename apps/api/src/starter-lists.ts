// Starter lists every business (or General space) begins with; the owner edits them afterwards.
import { CONTACT_TYPE_LIST, SOURCING_TYPE_LIST } from '@obh/shared';
import type { Db } from './routes/common.ts';

const BLANK_TEMPLATE = '01930000-0000-7000-8000-000000000004';

/** Adds the starter contact types to a business, or to an account's General space (businessId null). */
export async function seedContactTypes(db: Db, accountId: string, businessId: string | null, userId: string) {
  await db.query(
    `insert into list_option (id, account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
     select gen_random_uuid(), $1, $2, '${CONTACT_TYPE_LIST}', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, $3, $3
     from template blank
     cross join lateral jsonb_array_elements(blank.config -> 'contactTypes') with ordinality c (item, ord)
     where blank.id = '${BLANK_TEMPLATE}'
     on conflict do nothing`,
    [accountId, businessId, userId]);
}


/** Adds the starter sourcing types (import, local purchase, other) to a business (Day 17). */
export async function seedSourcingTypes(db: Db, accountId: string, businessId: string, userId: string) {
  await db.query(
    `insert into list_option (id, account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
     select gen_random_uuid(), $1, $2, '${SOURCING_TYPE_LIST}', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, $3, $3
     from template blank
     cross join lateral jsonb_array_elements(blank.config -> 'sourcingTypes') with ordinality c (item, ord)
     where blank.id = '${BLANK_TEMPLATE}'
     on conflict do nothing`,
    [accountId, businessId, userId]);
}
