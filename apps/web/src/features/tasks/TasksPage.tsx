import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import type { MeResponse, TaskListQuery } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';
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
        <h1 className="text-[22px] leading-7 font-bold">{t('tasks.title')}</h1>
        {canCreate && (
          <Link to="/tasks/new" className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('tasks.new')}
          </Link>
        )}
      </div>
      <Segmented
        label={t('tasks.filter')}
        value={view}
        onChange={(v) => setParams({ view: v }, { replace: true })}
        options={(Object.keys(VIEWS) as View[]).map((v) => ({
          value: v, label: t(`tasks.filters.${v}`), count: v === 'overdue' ? overdue.items.length : 0, urgent: true,
        }))}
      />
      {list.loading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!list.loading && list.items.length === 0 && <p className="text-muted-foreground">{t(`tasks.empty.${view}`)}</p>}
      <ul className="flex flex-col gap-2" aria-label={t('tasks.list')}>
        {list.items.map(({ task, space }) => (
          <li key={task.id}>
            <Link to={`/businesses/${space}/tasks/${task.id}`} className="block">
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <TaskStatusBadge status={task.status} />
                  <PriorityBadge priority={task.priority} />
                  <span className="text-xs text-muted-foreground">{spaceName(me, task.businessId, t)}</span>
                </div>
                <p className="mt-1 font-medium">{task.title}</p>
                <p className="text-sm text-muted-foreground">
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
