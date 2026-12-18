import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { DueItem, MeResponse, MoneyBusinessTotal, TodayResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { useWhereIAm } from '../../lib/where-i-am.ts';
import { Card, SelectField } from '../../components/ui.tsx';
import { BusinessIconTile, bizStyle } from '../../components/BusinessMark.tsx';
import { useBusinessLooks } from '../../lib/businesses.ts';
import { PriorityBadge, formatMoney } from '../escalations/common.tsx';
import { useQuickLogs } from '../quick-log/common.tsx';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getMoneyToday, getToday, getUnitCounts, listLocations } from '../../lib/api.ts';
import { useUnitBusinesses } from '../units/common.tsx';
import { isOutsideOnly } from '../businesses/common.ts';
import { SharedShipments } from '../shipments/SharedShipments.tsx';
import { dayLabel } from '../notes/common.tsx';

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
      <UnitsCard me={me} selected={where.location?.businessId ?? selected} locationId={query.locationId} />
      {me.memberships.length === 0 && <Card>{t('today.noBusinesses')}</Card>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('today.yourBusinesses')}>
        {shown.map((m) => {
          const b = looks.get(m.businessId);
          return (
            <li key={m.businessId}>
              <Card className="flex items-center gap-3">
                <BusinessIconTile color={b?.color} icon={b?.icon} />
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    <Link to={`/businesses/${m.businessId}`} className="hover:text-link">{m.businessName}</Link>
                  </h2>
                  <p className="text-sm text-muted-foreground">{t('today.role', { role: m.role })}</p>
                  <p className="text-sm text-muted-foreground">{m.canSeeMoney ? t('today.moneyVisible') : t('today.moneyHidden')}</p>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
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
  const items = today?.dueAndOverdue ?? [];
  const overdue = items.filter((i) => i.overdue).length;
  const detail = (i: DueItem) => {
    if (i.type === 'task') {
      const when = i.overdue ? t('today.overdueSince', { date: dayLabel(i.dueDate) }) : t('today.dueToday');
      return [i.businessName ?? t('tasks.general'), i.assignee?.name, when];
    }
    if (i.type === 'stage_limit') {
      const when = i.overdue ? t('today.limitPassed', { date: dayLabel(i.limitDate) }) : t('today.limitEnds', { date: dayLabel(i.limitDate) });
      return [i.businessName, `${i.code} · ${i.stage}`, when];
    }
    return [i.businessName, i.overdue ? t('today.expired', { date: dayLabel(i.expiryDate) }) : t('today.expires', { date: dayLabel(i.expiryDate) })];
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
 * Bajajs per business: in stock, at dealers and sold (agreed on Day 19, ahead of the full Today screen
 * in Week 5; API GET /businesses/{id}/units/summary). Only businesses with the Units module on.
 */
function UnitsCard({ me, selected, locationId }: { me: MeResponse; selected: string | null; locationId: string | null }) {
  const { t } = useTranslation();
  const businesses = useUnitBusinesses(me).options.filter((b) => !selected || b.value === selected);
  const counts = useQueries({
    queries: businesses.map((b) => ({ queryKey: ['unit-counts', b.value, locationId], queryFn: () => getUnitCounts(b.value, locationId) })),
  });
  const shown = businesses.map((b, i) => ({ ...b, counts: counts[i]?.data })).filter((b) => b.counts && b.counts.total > 0);
  if (shown.length === 0) return null;
  const figures = ['in_stock', 'at_dealer', 'sold'] as const;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('today.units')}</h2>
      <ul className="flex flex-col gap-3" aria-label={t('today.units')}>
        {shown.map((b) => (
          <li key={b.value}>
            {shown.length > 1 && <p className="text-sm font-medium">{b.label}</p>}
            <div className="grid grid-cols-3 gap-2">
              {figures.map((s) => (
                <Link key={s} to={`/units?business=${b.value}&status=${s}`} className="rounded-lg border px-3 py-2 hover:bg-accent">
                  <span className="block text-xl font-bold tabular-nums">{b.counts!.counts[s]}</span>
                  <span className="text-sm text-muted-foreground">{t(`units.status.${s}`)}</span>
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
