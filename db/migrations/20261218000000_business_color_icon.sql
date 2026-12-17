-- migrate:up
-- Business colour and icon, chosen by whoever creates the business (Database_Design.md `business`,
-- approved Dec 17, 2026). The colour tells businesses apart in lists and the switcher; it never
-- shows status. The icon is a key from the app's business icon list, checked by the API so the
-- list can grow without a migration. `settings.holdToConfirmAbove` needs no column (settings JSONB).

alter table public.business
  add column color text not null default 'slate'
    constraint business_color_check
    check (color in ('blue', 'magenta', 'teal', 'violet', 'brown', 'indigo', 'olive', 'slate')),
  add column icon text not null default 'building';

-- migrate:down
alter table public.business
  drop column icon,
  drop column color;
