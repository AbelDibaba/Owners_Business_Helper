import { useTranslation } from 'react-i18next';
import { useQueries } from '@tanstack/react-query';
import { GENERAL, type MeResponse, type Task } from '@obh/shared';
import { listMembers } from '../../lib/api.ts';
import { Badge } from '../../components/ui.tsx';
import { isOwner } from '../businesses/common.ts';

// Shared pieces of the task screens (API_Documentation.md §6 "Tasks"; PRD TSK-1).

export function TaskStatusBadge({ status }: { status: Task['status'] }) {
  const { t } = useTranslation();
  const tone = { open: 'slate', in_progress: 'amber', done: 'emerald', cancelled: 'slate' } as const;
  return <Badge tone={tone[status]}>{t(`tasks.statuses.${status}`)}</Badge>;
}

/** "Due 17 Dec" (red when overdue), or nothing without a due date. */
export function DueDate({ task }: { task: Pick<Task, 'dueDate' | 'overdue'> }) {
  const { t } = useTranslation();
  if (!task.dueDate) return null;
  const date = new Date(`${task.dueDate}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <span className={task.overdue ? 'font-medium text-red-700' : ''}>
      {task.overdue ? t('tasks.overdueOn', { date }) : t('tasks.dueOn', { date })}
    </span>
  );
}

/** Business name, or "General" for the owner's own tasks. */
export function spaceName(me: MeResponse, businessId: string | null, t: (k: string) => string) {
  if (!businessId || businessId === GENERAL) return t('tasks.general');
  return me.memberships.find((m) => m.businessId === businessId)?.businessName ?? '';
}

const has = (me: MeResponse, businessId: string, permission: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes(permission)));

/** Whether the screens offer "new task" in this space (the server checks again). */
export const canCreateTasks = (me: MeResponse, space: string) =>
  space === GENERAL ? isOwner(me) : has(me, space, 'tasks.create');

/** Whether the screens offer editing (the server applies the role's scope). */
export const canEditTasks = (me: MeResponse, space: string) =>
  space === GENERAL ? isOwner(me) : has(me, space, 'tasks.edit');

/**
 * People a task in this space can be given to: the business's members, or for General everyone in
 * the owner's businesses. Each person once, sorted by name.
 */
export function useAssignees(me: MeResponse, space: string) {
  const businessIds = space === GENERAL
    ? me.memberships.filter((m) => m.permissions.includes('*')).map((m) => m.businessId)
    : space ? [space] : [];
  const results = useQueries({
    queries: businessIds.map((id) => ({ queryKey: ['members', id], queryFn: () => listMembers(id) })),
  });
  const people = new Map<string, string>();
  for (const r of results) for (const m of r.data ?? []) if (m.status === 'active') people.set(m.userId, m.fullName ?? m.phone);
  return [...people].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Overdue first, then due date (none last), priority, newest; the API's order, across spaces. */
export function compareTasks(a: Task, b: Task) {
  const rank = { urgent: 0, high: 1, normal: 2 } as const;
  return Number(b.overdue) - Number(a.overdue)
    || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
    || rank[a.priority] - rank[b.priority]
    || b.createdAt.localeCompare(a.createdAt);
}
