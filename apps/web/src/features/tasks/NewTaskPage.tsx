import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { GENERAL, type MeResponse } from '@obh/shared';
import { ApiError, createTask, getModules } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Button, ErrorText, SelectField } from '../../components/ui.tsx';
import { isOwner } from '../businesses/common.ts';
import { canCreateTasks, useAssignees } from './common.tsx';
import { TaskFields, emptyDraft } from './TaskFields.tsx';

// Create a task in a business or in the owner's General space (API POST /businesses/{id}/tasks; PRD TSK-1).
export function NewTaskPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected] = useSelectedBusiness();
  const candidates = me.memberships.filter((m) => canCreateTasks(me, m.businessId));
  // Only businesses with the Tasks module switched on (a switched-off module blocks new work).
  const modules = useQueries({
    queries: candidates.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  const modulesLoading = modules.some((q) => q.isPending);
  const spaces = [
    ...candidates
      .filter((_, i) => modules[i]?.data?.find((x) => x.module === 'tasks')?.enabled ?? false)
      .map((m) => ({ value: m.businessId, label: m.businessName })),
    ...(isOwner(me) ? [{ value: GENERAL, label: t('tasks.general') }] : []),
  ];
  const [chosen, setChosen] = useState<string | null>(null);
  const space = chosen ?? (spaces.some((s) => s.value === selected) ? selected! : spaces[0]?.value ?? '');
  const assignees = useAssignees(me, space);
  const [draft, setDraft] = useState(emptyDraft());
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: () =>
      createTask(space, {
        title: draft.title.trim(), description: draft.description.trim() || null, priority: draft.priority,
        assigneeUserId: draft.assigneeUserId || null, dueDate: draft.dueDate || null,
      }),
    onSuccess: (task) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      navigate(`/businesses/${task.businessId ?? GENERAL}/tasks/${task.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) setError(t('tasks.cannotCreate'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('tasks.moduleOff'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('business.invalid'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!draft.title.trim()) return setError(t('escalations.titleRequired'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to="/tasks" className="text-sm text-link">← {t('tasks.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('tasks.newTitle')}</h1>
      </div>
      {modulesLoading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!modulesLoading && spaces.length === 0 && <ErrorText>{t('tasks.noBusinessWithModule')}</ErrorText>}
      {spaces.length > 1 && (
        <SelectField id="task-space" label={t('layout.business')} value={space}
          onChange={(e) => { setChosen(e.target.value); setDraft({ ...draft, assigneeUserId: '' }); }} options={spaces} />
      )}
      <TaskFields draft={draft} onChange={setDraft} assignees={assignees} idPrefix="task" />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !space}>{save.isPending ? t('saving') : t('tasks.create')}</Button>
    </form>
  );
}
