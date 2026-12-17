# UI redesign: Owner Business Helper

Design proposal for the restructured interface. Phone first (360 px), then laptop. Nothing here changes the design docs in `Docs/`. Where a choice needs a decision, it is listed under [Open questions](#open-questions).

**Canvas (all screens, interactive):** https://claude.ai/artifact/GZ6wU8jrXE5YL9gXytAYAp. It is private to the owner until shared. The source of every board is in [`design/canvas/`](canvas/).

The canvas has three pages:

| Page | Boards |
| --- | --- |
| Sitemap, style and components | Sitemap · Style guide · Micro-interactions (try them) · Components · Assumptions and open questions · shared components (bottom nav, app bar + switcher, state block, laptop sidebar) |
| Phone screens (360 px) | Today · Today in Amharic (dark, offline, money hidden) · Inbox · Add sheet + Quick log + Money + duplicate · EV batch SH-012 · Simultaneous entry states · Units · Tasks |
| Laptop screens | Today · Inbox · EV batches board · Units · Tasks |

Each phone board has Tweaks for **state** (ready · loading · empty · error · offline), **dark** and, where money appears, **can see money**.

## 1. Sitemap and navigation

The five places are the same on phone and laptop:

| Place | Purpose | Contents |
| --- | --- | --- |
| **Today · ዛሬ** | "What needs me?" Owner home, default tab | Waiting for me (one-tap Approve / Reject) · Due and overdue · Money today (cash, bank, telebirr, CBE Birr) · business cards with the one fact that matters |
| **Inbox · ጉዳዮች** | Every decision and notification | Decide (urgent first) · Confirm (facts from outside parties) · Updates (followed records) |
| **Add · ጨምር** | Raised centre button that opens a sheet | Quick log · Money in/out · Task · Escalation · Stage update · Unit / stock · Document photo. It pre-selects the current business. |
| **Businesses · ንግዶች** | Each business's own home | Only switched-on modules. EV: batches (board), units, sales. Soft drinks: trips, empties, shops. SACCO: loans, board. |
| **More · ተጨማሪ** | Less frequent tools | Tasks · Calendar · Contacts · Documents · Reports and exports · Activity · Settings |

- **Business switcher.** It sits at the top of every screen and is remembered per user. **All businesses** is the default for the owner. It filters everything.
- **One record layout.** Every record (shipment, bajaj, trip, escalation, task) has the same layout: header (code, status, key facts) → primary actions → Details · Stages / Timeline · Documents · Notes · Activity. The source of each fact ("Kidus, clearing agent · by phone") is always visible.
- **Laptop.** The same places become a left sidebar, with the switcher on top. Add becomes **New**. Record pages open beside their list.

**Rationale.** The owner's day is mostly *deciding* and *checking*, so those get the two left tabs. Recording is one thumb-reach from anywhere. Everything per business sits behind one tab, so the bar never grows when a business or module is added. Tasks sits under More on the phone, because the brief fixes the bar at five. It still surfaces on Today as "Due and overdue".

## 2. Screens

| # | Screen | Phone board | Laptop board | Notes |
| --- | --- | --- | --- | --- |
| 1 | Today | Today, Today in Amharic | Today (laptop) | Decisions inline. Money hidden as `••••` without money visibility. Eye button hides amounts on screen. |
| 2 | Inbox | Inbox | Inbox (laptop) | Tap a card for details, a note, Comment, Make a task. Approve / Reject act on the first tap (Day 9 rule). |
| 3 | Add sheet, Quick log, Money, duplicate | Add | — | Tweak `view`. Money: in/out, ETB · USD · CNY, channel, category, receipt photo. Saving an entry that matches an existing one shows the duplicate warning. |
| 4 | EV batch + board of all batches | EV batch SH-012 | EV batches board | Stage timeline with done / current / skipped / pending, storage-deadline banner, landed cost in ETB from USD and CNY. Board cards can be dragged between stages. |
| 5 | Simultaneous entry | Simultaneous entry states | — | Live label · same stage recorded twice · version conflict · pending confirmation |
| 6 | Units | Units (list + record) | Units (laptop) | Search by chassis, motor or battery number; status chips |
| 7 | Tasks | Tasks | Tasks (laptop) | Mine · Overdue · Open · Done (Day 10 views), grouped Overdue / Today / This week |

Every list has **loading** (skeletons sized like the content), **empty**, **error** (with Try again; nothing saved is lost) and **offline** states.

## 3. Components

### From shadcn/ui

| shadcn/ui | Where we use it |
| --- | --- |
| Button | Every action. Primary = ink fill; secondary = outline. Destructive actions use HoldButton. |
| Drawer (vaul) | Phone bottom sheets: Add, Quick log, Money, conflict sheet, filters |
| Sheet | Laptop side panels: record preview beside a list, New … forms |
| Dialog / Alert Dialog | Laptop confirmations only |
| Tabs | Record sections; Inbox and Tasks views (gliding pill) |
| Toggle Group | Money in / out, currency, filter chips |
| Switch | Modules on/off, money visibility, follow |
| Card, Badge | Escalation, business and money cards; status and priority pills; counts |
| Table (+ TanStack Table) | Laptop lists: units, tasks, money, members |
| Command | Global search, the switcher list |
| Dropdown Menu / Popover | ⋯ menus, "Move to…" on board cards, date picker shell |
| Form, Input, Textarea, Select, Radio Group, Checkbox, Label | All entry forms |
| Skeleton | Loading states |
| Sonner (toast) | "Saved", "Saved on this phone", "Sent" |
| Alert | Offline banner, deadline banner, version conflict, duplicate warning |
| Avatar, Tooltip, Separator, Scroll Area, Sidebar | People and presence, laptop hints, layout, laptop navigation |

### Custom (built on the primitives)

| Component | What it does |
| --- | --- |
| **StageTimeline** | Vertical list of a pipeline's stages: done (solid tick), current (business colour), skipped (struck through), pending confirmation (dashed), to do (hollow). Each row shows date, who, source and its confirm actions. A horizontal mini version goes on cards. |
| **BusinessSwitcher** | Pill with the business colour dot(s) and name. It opens All businesses plus each business. Command inside a Drawer (phone) or Popover (laptop). Colours and icons come from `business.color` / `business.icon`. |
| **ConflictSheet** | Same stage recorded twice (`409 STAGE_ALREADY_RECORDED`): both entries side by side, then confirm, correct or cancel. Stale save (`409 VERSION_CONFLICT`): both versions shown, and your typing is kept. |
| **PresenceLabel** | "Hana is here" chip, plus an outline on the section being edited. People get colours from a person palette, never a business colour. |
| **PendingMark** | Dashed outline and a source line for unconfirmed facts (and, from the offline release, the offline queue) |
| **Money** | Thousands separators, tabular figures, currency, conversion at the saved rate, `••••` when money is not visible |
| **EthDate** | "ታኅሣሥ 8, 2019 · Dec 17, 2026", in short and long forms |
| **HoldButton** | Hold to confirm (1 s), for destructive actions only. Cancels on release, is announced to screen readers, and a keyboard user can hold Enter. |
| **PhoneNav + RecordHeader** | Bottom bar with a raised Add button and the Inbox badge; the shared record header |

### Micro-interactions

| Interaction | Used on | Not used on |
| --- | --- | --- |
| Toggle squash | Module, money-visibility and follow switches | — |
| Hold to confirm | Archive business, remove member, reset password, delete entry; Approve above the business's `holdToConfirmAbove` | Approve / Reject at or below that amount (one tap) |
| Magnetic button | Laptop "New" button, mouse only | Touch screens |
| Tap pill glide | Segmented tabs, Inbox / Tasks views, money in/out | — |
| Skeleton handoff | Every list and card while loading | — |
| Button to progress | Save, Send, Upload receipt | — |
| Origin-aware menu | Add sheet grows from the + button; ⋯ menus grow from where they were tapped | — |
| Search expands | Units, Contacts, laptop top bar | — |
| Velocity tilt | Dragging cards on the laptop batches board | Phone lists |

All motion stays under 250 ms. When the phone asks for reduced motion (`prefers-reduced-motion`), each one becomes an instant change.

## 4. Style guide

**Neutrals (light / dark)**

| Token | Light | Dark |
| --- | --- | --- |
| ground | `#F6F7F9` | `#0F1115` |
| surface | `#FFFFFF` | `#171A21` |
| line | `#DDE1E7` | `#2A2F3A` |
| ink / primary | `#14171C` | `#EEF0F4` |
| muted | `#555E6C` | `#A7AFBD` |
| link / focus | `#1B4D89` | `#8DB4F0` |

**Business colours** identify; they never mean good or bad. The creator picks one of eight; the sample businesses use:

| Business | Colour | Tint | Dark |
| --- | --- | --- | --- |
| Sanpolo EV | `#2457D6` | `#E8EEFD` | `#7EA2FF` |
| Soft drinks | `#B4237A` | `#FBE8F2` | `#F27BC0` |
| Hawassa SACCO | `#0B7A8A` | `#E2F3F5` | `#4FC3D1` |
| General | `#5B6472` | `#EDEFF2` | `#A7AFBD` |

**Status colours** carry meaning only, and always come with a word or an icon.

| Status | Text on fill |
| --- | --- |
| Urgent / overdue | `#B3261E` on `#FDECEC` |
| High / deadline | `#8F4A06` on `#FEF1DD` |
| Done / approved | `#146C36` on `#E4F4EA` |
| Open | `#3D4450` on `#EDEFF2` |
| Pending confirmation | dashed slate outline `#8C93A0` |

**Type.** Inter for Latin, Noto Sans Ethiopic for Amharic. Ethiopic gets about 25% more line height.

| Style | Size / line | Weight |
| --- | --- | --- |
| Figure | 28 / 34 | 700 |
| Title | 22 / 28 | 700 |
| Heading | 17 / 24 | 600 |
| Body | 16 / 24 | 400 |
| Small | 14 / 20 | 500 |
| Caption | 12 / 16 | 600 |

**Money and dates:**
- Money uses tabular figures and thousands separators, e.g. `38,000 ETB`; USD and CNY appear only on import costs, with the ETB value next to them.
- Dates read "ሐሙስ · ታኅሣሥ 8, 2019 · Dec 17, 2026".

**Layout and icons:**
- Spacing uses a 4 px grid.
- Radii are 10 for controls, 12 for cards, 20 for sheets, and full for pills.
- Touch targets are at least 44 px, and 48 px for primary actions.
- Icons are Lucide at 1.75 px stroke.

## 5. Assumptions

1. The owner works mostly from a phone; staff mainly add entries and update stages.
2. Tasks lives under More on the phone (five-item bar). On laptop it is in the sidebar's top group.
3. Business colours were picked so none looks like a status colour. Presence uses a separate person palette.
4. All names, amounts and rates are sample data (about 150 ETB per USD and 21 ETB per CNY).
5. The Ethiopian dates were computed from Dec 17, 2026 = ታኅሣሥ 8, 2019.
6. Without money visibility, every amount shows `••••` (the money views return null, per Database Design).
7. Offline entry is a later release (Roadmap R2–R4). The offline states show the target design.
8. A batch can skip a stage. Skipped stages stay visible, struck through.
9. The duplicate warning follows Database Design (CNF-6): same business, related record, amount and date. It warns, and the person can save anyway.
10. Approve and Reject stay one tap with no undo (Day 9), except above the business's hold-to-confirm amount. Hold-to-confirm is also used for destructive actions.
11. Live label, both conflict screens and pending confirmation follow Architecture "Live updates and conflicts" and are built in Week 4.

## Decisions (Dec 17, 2026)

The answers to the open questions:

1. **Hold-to-confirm on decisions:** only above a per-business amount, `settings.holdToConfirmAbove`, default 500,000 ETB. Below it, Approve and Reject stay one tap.
2. **shadcn/ui:** approved. The move happens now, on its own branch, before Day 11. Approved packages: Radix parts, vaul, sonner, cmdk, @tanstack/react-table, lucide-react, class-variance-authority, clsx, tailwind-merge, tw-animate-css.
3. **Offline until R4:** saved data is shown read-only, with "Can't save without internet".
4. **Outside-party confirmations** stay in the Inbox "Confirm" tab.
5. **Amharic wording** will be reviewed by the owner.
6. **Business colour and icon** are picked by whoever creates the business, from a fixed palette (blue, magenta, teal, violet, brown, indigo, olive, slate) and an icon list. New `business.color` and `business.icon` columns; Database Design and API docs updated with approval.
7. **Laptop keyboard shortcuts:** no.
8. **Staff home:** staff land on "My tasks and my entries today".
9. **Dark mode:** a manual switch in Settings, saved on the device. Light is the default.
