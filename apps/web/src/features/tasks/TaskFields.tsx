import { useTranslation } from 'react-i18next';
import { PRIORITIES, type Priority } from '@obh/shared';
import { Field, SelectField } from '../../components/ui.tsx';

export type TaskDraft = { title: string; description: string; assigneeUserId: string; dueDate: string; priority: Priority };
export const emptyDraft = (title = ''): TaskDraft => ({ title, description: '', assigneeUserId: '', dueDate: '', priority: 'normal' });

/** The fields of a task, shared by the new-task form, the edit form and "make it a task". */
export function TaskFields({
  draft, onChange, assignees, idPrefix, withDescription = true,
}: {
  draft: TaskDraft;
  onChange: (d: TaskDraft) => void;
  assignees: Array<{ id: string; name: string }>;
  idPrefix: string;
  withDescription?: boolean;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<TaskDraft>) => onChange({ ...draft, ...patch });
  return (
    <>
      <Field id={`${idPrefix}-title`} label={t('tasks.titleLabel')} value={draft.title} required maxLength={200}
        onChange={(e) => set({ title: e.target.value })} />
      {withDescription && (
        <label htmlFor={`${idPrefix}-description`} className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">{t('tasks.description')}</span>
          <textarea
            id={`${idPrefix}-description`}
            rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-3 text-base focus:border-emerald-600 focus:outline-none"
            value={draft.description}
            onChange={(e) => set({ description: e.target.value })}
            maxLength={4000}
          />
        </label>
      )}
      <SelectField
        id={`${idPrefix}-assignee`}
        label={t('tasks.assignee')}
        value={draft.assigneeUserId}
        onChange={(e) => set({ assigneeUserId: e.target.value })}
        options={[{ value: '', label: t('tasks.unassigned') }, ...assignees.map((a) => ({ value: a.id, label: a.name }))]}
      />
      <Field id={`${idPrefix}-due`} type="date" label={t('tasks.dueDate')} value={draft.dueDate}
        onChange={(e) => set({ dueDate: e.target.value })} />
      <SelectField
        id={`${idPrefix}-priority`}
        label={t('escalations.priority')}
        value={draft.priority}
        onChange={(e) => set({ priority: e.target.value as Priority })}
        options={PRIORITIES.map((p) => ({ value: p, label: t(`escalations.priorities.${p}`) }))}
      />
    </>
  );
}
