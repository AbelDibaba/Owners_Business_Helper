import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { DueDate, spaceName, taskSpaces, useTaskList } from '../tasks/common.tsx';

// Placeholder Today screen: my tasks due today and overdue (Day 10), then the businesses this user
// can see. The full Today screen (API GET /dashboard/today: escalations, money, ...) comes in Week 5.
export function TodayPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const shown = me.memberships.filter((m) => !selected || m.businessId === selected);

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{t('today.title')}</h1>
        <p className="text-slate-600">{t('today.greeting', { name: me.fullName ?? me.phone })}</p>
      </div>
      <MyTasksCard me={me} selected={selected} />
      {me.memberships.length === 0 && <Card>{t('today.noBusinesses')}</Card>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('today.yourBusinesses')}>
        {shown.map((m) => (
          <li key={m.businessId}>
            <Card>
              <h2 className="font-medium">
                <Link to={`/businesses/${m.businessId}`} className="hover:text-emerald-800">{m.businessName}</Link>
              </h2>
              <p className="text-sm text-slate-600">{t('today.role', { role: m.role })}</p>
              <p className="text-sm text-slate-600">{m.canSeeMoney ? t('today.moneyVisible') : t('today.moneyHidden')}</p>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-sm text-slate-500">{t('today.comingSoon')}</p>
    </section>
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
        <Link to="/tasks?view=mine" className="text-sm text-emerald-800">{t('today.allMyTasks')}</Link>
      </div>
      {overdue.loading || today.loading ? (
        <p className="text-sm text-slate-600">{t('loading')}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-600">{t('today.nothingDue')}</p>
      ) : (
        <>
          <p className="text-sm">
            {overdue.items.length > 0 && <span className="font-medium text-red-700">{t('today.overdueCount', { count: overdue.items.length })} · </span>}
            {t('today.dueTodayCount', { count: today.items.length })}
          </p>
          <ul className="mt-2 flex flex-col divide-y divide-slate-100" aria-label={t('today.myTasks')}>
            {shown.map(({ task, space }) => (
              <li key={task.id} className="py-2">
                <Link to={`/businesses/${space}/tasks/${task.id}`} className="block">
                  <span className="font-medium">{task.title}</span>
                  <span className="block text-sm text-slate-600">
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
