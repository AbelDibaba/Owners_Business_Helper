import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { GENERAL, type MeResponse } from '@obh/shared';
import { listTasks } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { PriorityBadge } from '../escalations/common.tsx';
import { isOwner } from '../businesses/common.ts';
import { DueDate, TaskStatusBadge, canCreateTasks, compareTasks, spaceName } from './common.tsx';

const FILTERS = { open: 'open,in_progress', done: 'done' } as const;

// Tasks across the user's businesses (and the owner's General space), or the business chosen in
// the switcher (API GET /businesses/{id}/tasks; PRD TSK-1). "My tasks" and "overdue" views come on Day 10.
export function TasksPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const [filter, setFilter] = useState<keyof typeof FILTERS>('open');
  const spaces = [
    ...me.memberships.filter((m) => !selected || m.businessId === selected).map((m) => m.businessId),
    ...(!selected && isOwner(me) ? [GENERAL] : []),
  ];
  const results = useQueries({
    queries: spaces.map((space) => ({
      queryKey: ['tasks', space, filter],
      queryFn: () => listTasks(space, { status: FILTERS[filter], limit: 100 }),
    })),
  });
  const items = results
    .flatMap((r, i) => (r.data?.data ?? []).map((task) => ({ task, space: spaces[i]! })))
    .sort((a, b) => compareTasks(a.task, b.task));
  const loading = results.some((r) => r.isPending);
  const canCreate = spaces.some((s) => canCreateTasks(me, s));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('tasks.title')}</h1>
        {canCreate && (
          <Link to="/tasks/new" className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">
            {t('tasks.new')}
          </Link>
        )}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('tasks.filter')}>
        {(Object.keys(FILTERS) as Array<keyof typeof FILTERS>).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm ${filter === f ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
          >
            {t(`tasks.filters.${f}`)}
          </button>
        ))}
      </div>
      {loading && <p className="text-slate-600">{t('loading')}</p>}
      {!loading && items.length === 0 && <p className="text-slate-600">{t('tasks.none')}</p>}
      <ul className="flex flex-col gap-2" aria-label={t('tasks.list')}>
        {items.map(({ task, space }) => (
          <li key={task.id}>
            <Link to={`/businesses/${space}/tasks/${task.id}`} className="block">
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <TaskStatusBadge status={task.status} />
                  <PriorityBadge priority={task.priority} />
                  <span className="text-xs text-slate-500">{spaceName(me, task.businessId, t)}</span>
                </div>
                <p className="mt-1 font-medium">{task.title}</p>
                <p className="text-sm text-slate-600">
                  {task.assignee?.name ?? t('tasks.unassigned')}
                  {task.dueDate && <> · <DueDate task={task} /></>}
                </p>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
