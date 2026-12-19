import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, Task, UpdateTaskRequest } from '@obh/shared';
import { ApiError, archiveTask, completeTask, getTask, listActivity, updateTask } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { History } from '../../components/History.tsx';
import { PriorityBadge } from '../escalations/common.tsx';
import { ownsBusiness, isOwner } from '../businesses/common.ts';
import { DueDate, TaskStatusBadge, canEditTasks, spaceName, useAssignees } from './common.tsx';
import { TaskFields, type TaskDraft } from './TaskFields.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';

// One task: status buttons for the assignee, edit for people with tasks.edit, and its history
// (API GET/PATCH .../tasks/{id}, POST .../complete; PRD TSK-1, ACT-1). `businessId` may be "general".
export function TaskPage() {
  const { t } = useTranslation();
  const { businessId: space = '', taskId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const task = useQuery({ queryKey: ['task', taskId], queryFn: () => getTask(space, taskId) });
  const history = useQuery({
    queryKey: ['activity', 'task', taskId],
    queryFn: () => listActivity(space, { recordType: 'task', recordId: taskId }),
  });
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<TaskDraft | null>(null);
  const [error, setError] = useState('');
  const assignees = useAssignees(me, editing ? space : '');

  const onSaved = (saved: Task) => {
    queryClient.setQueryData(['task', taskId], saved);
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'task', taskId] });
    setEditing(null);
    setNote('');
  };
  const onError = (err: Error) => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
      queryClient.invalidateQueries({ queryKey: ['task', taskId] });
      setError(t('conflict'));
    } else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('tasks.moduleOff'));
    else if (err instanceof ApiError && err.status === 403) setError(t('tasks.notAllowed'));
    else setError(t('saveFailed'));
  };
  const update = useMutation({ mutationFn: (body: UpdateTaskRequest) => updateTask(space, taskId, body), onSuccess: onSaved, onError });
  const complete = useMutation({
    mutationFn: (version: number) => completeTask(space, taskId, { version, note: note.trim() || null }), onSuccess: onSaved, onError,
  });
  const confirm = useConfirm();
  const archive = useMutation({
    mutationFn: () => archiveTask(space, taskId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      navigate('/tasks');
    },
    onError,
  });

  if (task.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (task.isError) {
    const missing = task.error instanceof ApiError && task.error.status === 404;
    return <p className="text-urgent">{missing ? t('tasks.notFound') : t('loadFailed')}</p>;
  }
  const x = task.data;
  const assigned = x.assignee?.id === me.id;
  const editor = canEditTasks(me, space);
  const owner = x.businessId ? ownsBusiness(me, x.businessId) : isOwner(me);
  const unfinished = x.status === 'open' || x.status === 'in_progress';
  const busy = update.isPending || complete.isPending || archive.isPending;
  const act = (fn: () => void | Promise<void>) => () => { setError(''); fn(); };

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to="/tasks" className="text-sm text-link">← {t('tasks.title')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <TaskStatusBadge status={x.status} />
          <PriorityBadge priority={x.priority} />
          {x.sourceEscalation && x.businessId && (
            <Link to={`/businesses/${x.businessId}/escalations/${x.sourceEscalation.id}`} className="text-sm text-link underline">
              {t('tasks.fromEscalation', { code: x.sourceEscalation.code ?? '' })}
            </Link>
          )}
        </div>
        <h1 className="text-[22px] leading-7 font-bold">{x.title}</h1>
        <p className="text-sm text-muted-foreground">
          {spaceName(me, x.businessId, t)} · {x.assignee?.name ?? t('tasks.unassigned')}
          {x.dueDate && <> · <DueDate task={x} /></>}
        </p>
      </div>

      {editing ? (
        <Card>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!editing.title.trim()) return setError(t('escalations.titleRequired'));
              act(() => update.mutate({
                version: x.version, title: editing.title.trim(), description: editing.description.trim() || null,
                assigneeUserId: editing.assigneeUserId || null, dueDate: editing.dueDate || null, priority: editing.priority,
              }))();
            }}
          >
            <TaskFields draft={editing} onChange={setEditing} assignees={assignees} idPrefix="edit-task" />
            <ErrorText>{error}</ErrorText>
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>{busy ? t('saving') : t('save')}</Button>
              <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
            </div>
          </form>
        </Card>
      ) : (
        <Card>
          {x.description ? <p className="whitespace-pre-wrap">{x.description}</p> : <p className="text-muted-foreground">{t('escalations.noDescription')}</p>}
          {x.completedAt && <p className="mt-2 text-sm text-link">{t('tasks.completedOn', { date: new Date(x.completedAt).toLocaleString() })}</p>}
        </Card>
      )}

      {!editing && (assigned || editor) && unfinished && (
        <Card>
          <div className="flex flex-col gap-3">
            <label htmlFor="task-note" className="block">
              <span className="mb-1 block text-sm font-medium text-foreground">{t('tasks.doneNote')}</span>
              <textarea id="task-note" rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-input px-3 py-3 text-base focus:border-ring focus:outline-none" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {x.status === 'open' && (
                <SecondaryButton className="py-3" disabled={busy} onClick={act(() => update.mutate({ version: x.version, status: 'in_progress' }))}>
                  {t('tasks.start')}
                </SecondaryButton>
              )}
              <Button className={x.status === 'open' ? '' : 'col-span-2'} disabled={busy} onClick={act(() => complete.mutate(x.version))}>
                {t('tasks.markDone')}
              </Button>
            </div>
          </div>
        </Card>
      )}
      {!editing && <ErrorText>{error}</ErrorText>}

      {!editing && (
        <div className="flex flex-wrap gap-2">
          {editor && unfinished && (
            <SecondaryButton disabled={busy} onClick={() => setEditing({
              title: x.title, description: x.description ?? '', assigneeUserId: x.assignee?.id ?? '', dueDate: x.dueDate ?? '', priority: x.priority,
            })}>
              {t('tasks.edit')}
            </SecondaryButton>
          )}
          {editor && !unfinished && (
            <SecondaryButton disabled={busy} onClick={act(() => update.mutate({ version: x.version, status: 'open' }))}>{t('tasks.reopen')}</SecondaryButton>
          )}
          {editor && unfinished && (
            <SecondaryButton disabled={busy}
              onClick={act(async () => {
                if (await confirm({ title: t('tasks.cancelConfirm'), confirmLabel: t('tasks.cancelTask'), destructive: true })) update.mutate({ version: x.version, status: 'cancelled' });
              })}>
              {t('tasks.cancelTask')}
            </SecondaryButton>
          )}
          {(owner || x.createdBy?.id === me.id) && (
            <SecondaryButton disabled={busy} onClick={act(async () => {
              if (await confirm({ title: t('tasks.archiveConfirm'), confirmLabel: t('tasks.archive'), destructive: true })) archive.mutate();
            })}>
              {t('tasks.archive')}
            </SecondaryButton>
          )}
        </div>
      )}

      {/* Files live in a business; the owner's General space has none. */}
      {space !== 'general' && <Attachments businessId={space} recordType="task" recordId={taskId} />}
      <NotesSection space={space} recordType="task" recordId={taskId} />
      <History follow={{ recordType: 'task', recordId: taskId }} items={history.data} hideSummaryFor={['created']} />
    </section>
  );
}
