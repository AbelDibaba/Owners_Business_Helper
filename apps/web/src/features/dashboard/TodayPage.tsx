import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { BusinessIconTile, bizStyle } from '../../components/BusinessMark.tsx';
import { useBusinessLooks } from '../../lib/businesses.ts';
import { DueDate, spaceName, taskSpaces, useTaskList } from '../tasks/common.tsx';
import { PriorityBadge, formatMoney, useWaitingForMe } from '../escalations/common.tsx';
import { useQuickLogs } from '../quick-log/common.tsx';
import { useQueries } from '@tanstack/react-query';
import { getUnitCounts } from '../../lib/api.ts';
import { useUnitBusinesses } from '../units/common.tsx';
import { isOutsideOnly } from '../businesses/common.ts';
import { SharedShipments } from '../shipments/SharedShipments.tsx';

// Today: for people who decide (the owner), "Waiting for me" comes first; everyone else lands on
// their own tasks (decided Dec 17, 2026). Then the businesses this user can see. Money for today
// and entries arrive with the full Today screen (API GET /dashboard/today, Week 5).
export function TodayPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const looks = useBusinessLooks();
  const shown = me.memberships.filter((m) => !selected || m.businessId === selected);
  const decides = me.memberships.some((m) => m.permissions.includes('*') || m.permissions.includes('escalations.approve'));
  // An outside party (e.g. the clearing agent) lands on the shipments shared with them (Day 20).
  if (isOutsideOnly(me)) return <SharedShipments me={me} />;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h1 className="text-[22px] leading-7 font-bold">{t('today.title')}</h1>
        <p className="text-muted-foreground">{t('today.greeting', { name: me.fullName ?? me.phone })}</p>
      </div>
      {decides && <WaitingCard me={me} selected={selected} />}
      <MyTasksCard me={me} selected={selected} />
      <QuickLogsWaiting selected={selected} />
      <UnitsCard me={me} selected={selected} />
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
      <p className="text-sm text-muted-foreground">{t('today.comingSoon')}</p>
    </section>
  );
}

/** Open escalations waiting for my decision, urgent first (design: Today → "Waiting for me"). */
function WaitingCard({ me, selected }: { me: MeResponse; selected: string | null }) {
  const { t } = useTranslation();
  const looks = useBusinessLooks();
  const waiting = useWaitingForMe(me, selected);
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {t('today.waiting')} {waiting.items.length > 0 && <span className="font-medium text-muted-foreground">· {waiting.items.length}</span>}
        </h2>
        <Link to="/escalations" className="text-sm font-semibold text-link">{t('today.openInbox')}</Link>
      </div>
      {waiting.loading ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : waiting.error ? (
        <p className="text-sm text-urgent">{t('loadFailed')}</p>
      ) : waiting.items.length === 0 ? (
        <p className="text-sm"><span className="font-semibold text-done">{t('today.allClear')}</span> {t('today.nothingWaiting')}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2" aria-label={t('today.waiting')}>
          {waiting.items.slice(0, 3).map(({ e, businessName }) => (
            <li key={e.id}>
              <Link
                to={`/businesses/${e.businessId}/escalations/${e.id}`}
                style={bizStyle(looks.get(e.businessId)?.color)}
                className="block rounded-[10px] border border-l-4 border-l-[var(--biz)] px-3 py-2 hover:bg-accent"
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <span className="text-[var(--biz)]">{businessName}</span>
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

/** Tasks assigned to me that are overdue or due today (Addis Ababa date), overdue first. */
function MyTasksCard({ me, selected }: { me: MeResponse; selected: string | null }) {
  const { t } = useTranslation();
  const spaces = taskSpaces(me, selected, true);
  const overdue = useTaskList(spaces, { assignee: 'me', due: 'overdue' });
  const today = useTaskList(spaces, { assignee: 'me', due: 'today' });
  const items = [...overdue.items, ...today.items];
  const shown = items.slice(0, 5);

  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('today.myTasks')}</h2>
        <Link to="/tasks?view=mine" className="text-sm text-link">{t('today.allMyTasks')}</Link>
      </div>
      {overdue.loading || today.loading ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('today.nothingDue')}</p>
      ) : (
        <>
          <p className="text-sm">
            {overdue.items.length > 0 && <span className="font-medium text-urgent">{t('today.overdueCount', { count: overdue.items.length })} · </span>}
            {t('today.dueTodayCount', { count: today.items.length })}
          </p>
          <ul className="mt-2 flex flex-col divide-y divide-border" aria-label={t('today.myTasks')}>
            {shown.map(({ task, space }) => (
              <li key={task.id} className="py-2">
                <Link to={`/businesses/${space}/tasks/${task.id}`} className="block">
                  <span className="font-medium">{task.title}</span>
                  <span className="block text-sm text-muted-foreground">
                    {spaceName(me, task.businessId, t)} · <DueDate task={task} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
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
function UnitsCard({ me, selected }: { me: MeResponse; selected: string | null }) {
  const { t } = useTranslation();
  const businesses = useUnitBusinesses(me).options.filter((b) => !selected || b.value === selected);
  const counts = useQueries({
    queries: businesses.map((b) => ({ queryKey: ['unit-counts', b.value], queryFn: () => getUnitCounts(b.value) })),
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
