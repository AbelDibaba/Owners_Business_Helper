import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import type { MeResponse, TaskListQuery } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { PriorityBadge } from '../escalations/common.tsx';
import { isOwner } from '../businesses/common.ts';
import { DueDate, TaskStatusBadge, canCreateTasks, spaceName, taskSpaces, useTaskList } from './common.tsx';

/** The four views agreed on Day 10 (Roadmap Week 2 "my tasks" and "overdue"). */
const VIEWS: Record<string, TaskListQuery> = {
  mine: { assignee: 'me', status: 'open,in_progress' },
  overdue: { due: 'overdue' },
  open: { status: 'open,in_progress' },
  done: { status: 'done' },
};
type View = keyof typeof VIEWS;

// Tasks across the user's businesses and General, or the business chosen in the switcher
// (API GET /businesses/{id}/tasks; PRD TSK-1). Staff start on "Mine", the owner on "To do".
// The view is in the address (?view=overdue) so the Today card can link to it.
export function TasksPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('view');
  const view: View = asked && asked in VIEWS ? (asked as View) : isOwner(me) ? 'open' : 'mine';
  const list = useTaskList(taskSpaces(me, selected, view === 'mine'), VIEWS[view]!);
  // The overdue count shows on its tab whatever view is open.
  const overdue = useTaskList(taskSpaces(me, selected, false), VIEWS.overdue!);
  const canCreate = taskSpaces(me, selected, false).some((s) => canCreateTasks(me, s));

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
        {(Object.keys(VIEWS) as View[]).map((v) => {
          const count = v === 'overdue' ? overdue.items.length : 0;
          return (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setParams({ view: v }, { replace: true })}
              className={`rounded-full px-3 py-1 text-sm ${
                view === v ? 'bg-emerald-700 text-white' : count ? 'bg-red-50 text-red-700 ring-1 ring-red-300' : 'bg-white text-slate-700 ring-1 ring-slate-300'
              }`}
            >
              {t(`tasks.filters.${v}`)}
              {count > 0 && <span className="ml-1 font-semibold">{count}</span>}
            </button>
          );
        })}
      </div>
      {list.loading && <p className="text-slate-600">{t('loading')}</p>}
      {!list.loading && list.items.length === 0 && <p className="text-slate-600">{t(`tasks.empty.${view}`)}</p>}
      <ul className="flex flex-col gap-2" aria-label={t('tasks.list')}>
        {list.items.map(({ task, space }) => (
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
