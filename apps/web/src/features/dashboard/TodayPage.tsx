import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { BusinessCard, DueItem, MeResponse, MoneyBusinessTotal, TodayResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { useWhereIAm } from '../../lib/where-i-am.ts';
import { Card, SelectField } from '../../components/ui.tsx';
import { BusinessIconTile, bizStyle } from '../../components/BusinessMark.tsx';
import { useBusinessLooks } from '../../lib/businesses.ts';
import { PriorityBadge, formatMoney } from '../escalations/common.tsx';
import { useQuickLogs } from '../quick-log/common.tsx';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getBusinessCards, getMoneyToday, getToday, listLocations } from '../../lib/api.ts';
import { isOutsideOnly } from '../businesses/common.ts';
import { SharedShipments } from '../shipments/SharedShipments.tsx';
import { useBothDays } from '../../lib/dates.ts';

// Today (PRD "Today screen"; API GET /dashboard/today and /dashboard/money, Day 21): Waiting for me
// (people who decide), Due and overdue, Money today, quick logs waiting, Bajajs, then the businesses.
// "Where I am" (a location, remembered on this phone) narrows the lists to its business and money and
// bajajs to the location.
export function TodayPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const looks = useBusinessLooks();
  const shown = me.memberships.filter((m) => !selected || m.businessId === selected);
  const decides = me.memberships.some((m) => m.permissions.includes('*') || m.permissions.includes('escalations.approve'));
  const where = useLocation(me, selected);
  const both = useBothDays();
  const query = { businessId: selected, locationId: where.location?.id ?? null };
  const today = useQuery({
    queryKey: ['dashboard', 'today', query.businessId, query.locationId],
    queryFn: () => getToday(query),
    enabled: where.ready,
  });
  // An outside party (e.g. the clearing agent) lands on the shipments shared with them (Day 20).
  if (isOutsideOnly(me)) return <SharedShipments me={me} />;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] leading-7 font-bold">{t('today.title')}</h1>
          <p className="text-muted-foreground">{t('today.greeting', { name: me.fullName ?? me.phone })}</p>
          {today.data && <p className="text-sm text-muted-foreground">{both(today.data.date, { weekday: true })}</p>}
        </div>
        {where.options.length > 1 && (
          <SelectField id="where-i-am" label={t('today.whereIAm')} value={where.location?.id ?? ''}
            onChange={(e) => where.set(e.target.value || null)} options={where.options} />
        )}
      </div>
      {decides && <WaitingCard today={today.data} loading={today.isPending} error={today.isError} />}
      <DueCard today={today.data} loading={today.isPending} error={today.isError} />
      <MoneyCard businessId={selected} locationId={query.locationId} ready={where.ready} />
      <QuickLogsWaiting selected={selected} />
      {me.memberships.length === 0 && <Card>{t('today.noBusinesses')}</Card>}
      <BusinessCards me={me} businessId={selected} locationBusinessId={where.location?.businessId ?? null}
        locationId={query.locationId} ready={where.ready} />
    </section>
  );
}

/** "Where I am": the locations of the businesses in view; a remembered one that is gone counts as none. */
function useLocation(me: MeResponse, selected: string | null) {
  const { t } = useTranslation();
  const [stored, set] = useWhereIAm();
  const businesses = me.memberships.filter((m) => !m.contactId && (!selected || m.businessId === selected));
  const lists = useQueries({
    queries: businesses.map((m) => ({ queryKey: ['locations', m.businessId], queryFn: () => listLocations(m.businessId) })),
  });
  const all = businesses.flatMap((m, i) => (lists[i]?.data ?? [])
    .filter((l) => l.isActive !== false)
    .map((l) => ({ id: l.id, businessId: m.businessId, label: businesses.length > 1 ? `${m.businessName} · ${l.name}` : l.name })));
  const ready = !stored || lists.every((q) => !q.isPending);
  const location = all.find((l) => l.id === stored) ?? null;
  const options = [{ value: '', label: t('today.allLocations') }, ...all.map((l) => ({ value: l.id, label: l.label }))];
  return { location, options, set, ready };
}

type CardProps = { today: TodayResponse | undefined; loading: boolean; error: boolean };

/** Open escalations waiting for my decision, urgent first (design: Today → "Waiting for me"). */
function WaitingCard({ today, loading, error }: CardProps) {
  const { t } = useTranslation();
  const looks = useBusinessLooks();
  const items = today?.waitingForMe ?? [];
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {t('today.waiting')} {items.length > 0 && <span className="font-medium text-muted-foreground">· {items.length}</span>}
        </h2>
        <Link to="/escalations" className="text-sm font-semibold text-link">{t('today.openInbox')}</Link>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : error ? (
        <p className="text-sm text-urgent">{t('loadFailed')}</p>
      ) : items.length === 0 ? (
        <p className="text-sm"><span className="font-semibold text-done">{t('today.allClear')}</span> {t('today.nothingWaiting')}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2" aria-label={t('today.waiting')}>
          {items.slice(0, 3).map((e) => (
            <li key={e.id}>
              <Link
                to={`/businesses/${e.businessId}/escalations/${e.id}`}
                style={bizStyle(looks.get(e.businessId)?.color)}
                className="block rounded-[10px] border border-l-4 border-l-[var(--biz)] px-3 py-2 hover:bg-accent"
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <span className="text-[var(--biz)]">{e.businessName}</span>
                  <span className="text-muted-foreground">{e.code}</span>
                  <span className="ml-auto"><PriorityBadge priority={e.priority} /></span>
                </span>
                <span className="block font-semibold">{e.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {[e.raisedBy?.name, e.amount && formatMoney(e.amount)].filter(Boolean).join(' · ')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const dueLink = (i: DueItem) =>
  i.type === 'task' ? `/businesses/${i.businessId ?? 'general'}/tasks/${i.id}`
    : i.type === 'stage_limit' ? `/businesses/${i.businessId}/shipments/${i.id}`
      : '/documents';

/** Tasks, shipments past a stage's day limit and documents about to expire, overdue first. */
function DueCard({ today, loading, error }: CardProps) {
  const { t } = useTranslation();
  const both = useBothDays();
  const items = today?.dueAndOverdue ?? [];
  const overdue = items.filter((i) => i.overdue).length;
  const detail = (i: DueItem) => {
    if (i.type === 'task') {
      const when = i.overdue ? t('today.overdueSince', { date: both(i.dueDate) }) : t('today.dueToday');
      return [i.businessName ?? t('tasks.general'), i.assignee?.name, when];
    }
    if (i.type === 'stage_limit') {
      const when = i.overdue ? t('today.limitPassed', { date: both(i.limitDate) }) : t('today.limitEnds', { date: both(i.limitDate) });
      return [i.businessName, `${i.code} · ${i.stage}`, when];
    }
    return [i.businessName, i.overdue ? t('today.expired', { date: both(i.expiryDate) }) : t('today.expires', { date: both(i.expiryDate) })];
  };
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('today.due')}</h2>
        <Link to="/tasks?view=mine" className="text-sm text-link">{t('today.allMyTasks')}</Link>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : error ? (
        <p className="text-sm text-urgent">{t('loadFailed')}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('today.nothingDue')}</p>
      ) : (
        <>
          <p className="text-sm">
            {overdue > 0 && <span className="font-medium text-urgent">{t('today.overdueCount', { count: overdue })} · </span>}
            {t('today.comingUpCount', { count: items.length - overdue })}
          </p>
          <ul className="mt-2 flex flex-col divide-y divide-border" aria-label={t('today.due')}>
            {items.slice(0, 8).map((i) => (
              <li key={`${i.type}:${i.id}`} className="py-2">
                <Link to={dueLink(i)} className="block">
                  <span className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground uppercase">{t(`today.kind.${i.type}`)}</span>
                    <span className="font-medium">{i.title}</span>
                  </span>
                  <span className={`block text-sm ${i.overdue ? 'text-urgent' : 'text-muted-foreground'}`}>
                    {detail(i).filter(Boolean).join(' · ')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {items.length > 8 && <p className="mt-1 text-sm text-muted-foreground">{t('today.andMore', { count: items.length - 8 })}</p>}
        </>
      )}
    </Card>
  );
}

const birr = (amount: string) => formatMoney({ amount, currency: 'ETB' });

/** Money in, out and balance per business today in birr, with the channel split (Day 21). */
function MoneyCard({ businessId, locationId, ready }: { businessId: string | null; locationId: string | null; ready: boolean }) {
  const { t } = useTranslation();
  const money = useQuery({
    queryKey: ['dashboard', 'money', businessId, locationId],
    queryFn: () => getMoneyToday({ businessId, locationId }),
    enabled: ready,
  });
  const rows = money.data?.businesses ?? [];
  if (money.isSuccess && rows.length === 0) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('today.money')}</h2>
      {money.isPending ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : money.isError ? (
        <p className="text-sm text-urgent">{t('loadFailed')}</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t('today.money')}>
          {rows.map((b) => <MoneyRow key={b.businessId} b={b} />)}
        </ul>
      )}
    </Card>
  );
}

function MoneyRow({ b }: { b: MoneyBusinessTotal }) {
  const { t } = useTranslation();
  const looks = useBusinessLooks();
  return (
    <li style={bizStyle(looks.get(b.businessId)?.color)} className="rounded-[10px] border border-l-4 border-l-[var(--biz)] px-3 py-2">
      <p className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{b.businessName}</span>
        {b.ownEntriesOnly && <span className="text-xs text-muted-foreground">{t('today.ownEntriesOnly')}</span>}
      </p>
      <dl className="mt-1 grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-muted-foreground">{t('money.in')}</dt><dd className="font-semibold tabular-nums text-done">{birr(b.in)}</dd></div>
        <div><dt className="text-muted-foreground">{t('money.out')}</dt><dd className="font-semibold tabular-nums">{birr(b.out)}</dd></div>
        <div><dt className="text-muted-foreground">{t('today.balance')}</dt><dd className="font-semibold tabular-nums">{birr(b.balance)}</dd></div>
      </dl>
      {b.channels.length > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {b.channels.map((c) => t('today.channelLine', { channel: t(`money.channels.${c.channel}`), in: birr(c.in), out: birr(c.out) })).join(' · ')}
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">{t('today.noMoneyYet')}</p>
      )}
    </li>
  );
}

/** "3 quick logs waiting" (agreed on Day 14): a nudge to turn them into proper records. */
function QuickLogsWaiting({ selected }: { selected: string | null }) {
  const { t } = useTranslation();
  const logs = useQuickLogs(true);
  const count = (logs.data?.data ?? []).filter((l) => !selected || !l.businessId || l.businessId === selected).length;
  if (count === 0) return null;
  return (
    <Link to="/quick-log" className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 font-medium hover:bg-accent">
      <span>{t('quickLog.waitingCount', { count })}</span>
      <span aria-hidden className="text-link">→</span>
    </Link>
  );
}

/**
 * One card per business (PRD "Business cards"; API GET /dashboard/businesses, Day 22): open escalations,
 * overdue tasks, documents expiring, setup progress and money this week; with pipelines on, shipments per
 * stage and money in open orders; with units on, the bajajs (in stock, at dealers, sold).
 */
function BusinessCards({ me, businessId, locationBusinessId, locationId, ready }: {
  me: MeResponse; businessId: string | null; locationBusinessId: string | null; locationId: string | null; ready: boolean;
}) {
  const { t } = useTranslation();
  const looks = useBusinessLooks();
  const cards = useQuery({
    queryKey: ['dashboard', 'businesses', businessId, locationId],
    queryFn: () => getBusinessCards({ businessId, locationId }),
    enabled: ready,
  });
  const shown = me.memberships.filter((m) => (!businessId || m.businessId === businessId) && (!locationBusinessId || m.businessId === locationBusinessId));
  if (shown.length === 0) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('today.yourBusinesses')}>
      {shown.map((m) => {
        const b = looks.get(m.businessId);
        const card = cards.data?.businesses.find((c) => c.businessId === m.businessId);
        return (
          <li key={m.businessId}>
            <Card className="flex h-full flex-col gap-2">
              <div className="flex items-center gap-3">
                <BusinessIconTile color={b?.color} icon={b?.icon} />
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    <Link to={`/businesses/${m.businessId}`} className="hover:text-link">{m.businessName}</Link>
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t('today.role', { role: m.role })} · {m.canSeeMoney ? t('today.moneyVisible') : t('today.moneyHidden')}
                  </p>
                </div>
              </div>
              {card && <CardFigures card={card} />}
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

function CardFigures({ card }: { card: BusinessCard }) {
  const { t } = useTranslation();
  const chips = [
    card.openEscalations !== null && { to: '/escalations', text: t('today.card.openEscalations', { count: card.openEscalations }), alert: card.openEscalations > 0 },
    card.overdueTasks !== null && { to: '/tasks?view=overdue', text: t('today.card.overdueTasks', { count: card.overdueTasks }), alert: card.overdueTasks > 0 },
    card.documentsExpiring > 0 && { to: '/documents', text: t('today.card.documentsExpiring', { count: card.documentsExpiring }), alert: true },
    card.checklist.total > 0 && card.checklist.done < card.checklist.total &&
      { to: `/businesses/${card.businessId}`, text: t('today.card.setup', { done: card.checklist.done, total: card.checklist.total }), alert: false },
  ].filter((c): c is { to: string; text: string; alert: boolean } => !!c);
  const week = card.moneyThisWeek;
  const figures = ['in_stock', 'at_dealer', 'sold'] as const;
  return (
    <>
      <ul className="flex flex-wrap gap-2 text-sm" aria-label={t('today.card.figures', { name: card.businessName })}>
        {chips.map((c) => (
          <li key={c.text}>
            <Link to={c.to} className={`inline-block rounded-full border px-2.5 py-0.5 hover:bg-accent ${c.alert ? 'border-urgent/40 text-urgent' : 'text-muted-foreground'}`}>{c.text}</Link>
          </li>
        ))}
      </ul>
      {week && (
        <p className="text-sm">
          <span className="font-medium">{t('today.card.thisWeek')}</span>{' '}
          {t('today.card.week', { in: birr(week.in), out: birr(week.out), balance: birr(week.balance) })}
          {week.ownEntriesOnly && <span className="block text-xs text-muted-foreground">{t('today.ownEntriesOnly')}</span>}
        </p>
      )}
      {card.shipments && card.shipments.active > 0 && (
        <div className="text-sm">
          <Link to="/shipments" className="font-medium hover:text-link">{t('today.card.shipments', { count: card.shipments.active })}</Link>
          <ul className="text-muted-foreground" aria-label={t('today.card.byStage')}>
            {card.shipments.byStage.map((s) => (
              <li key={`${s.pipelineName}:${s.stage}`}>{`${s.stage ?? t('shipments.noStageYet')}: ${s.count}`}</li>
            ))}
          </ul>
          {card.shipments.tiedUp && card.shipments.tiedUp.length > 0 && (
            <p>{t('today.card.tiedUp', { amounts: card.shipments.tiedUp.map((a) => formatMoney(a)).join(' · ') })}</p>
          )}
        </div>
      )}
      {card.units && Object.values(card.units).some((n) => n > 0) && (
        <ul className="grid grid-cols-3 gap-2" aria-label={t('today.units')}>
          {figures.map((s) => (
            <li key={s}>
              <Link to={`/units?business=${card.businessId}&status=${s}`} className="block rounded-lg border px-3 py-2 hover:bg-accent">
                <span className="block text-xl font-bold tabular-nums">{card.units![s]}</span>
                <span className="text-sm text-muted-foreground">{t(`units.status.${s}`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
