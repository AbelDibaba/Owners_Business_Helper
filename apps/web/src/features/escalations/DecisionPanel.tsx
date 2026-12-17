import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_HOLD_TO_CONFIRM_ABOVE, type DecisionRequest, type DecisionResponse, type Escalation, type MeResponse } from '@obh/shared';
import { ApiError, decideEscalation } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { Button as UiButton } from '../../components/ui/button.tsx';
import { HoldButton } from '../../components/ui/hold-button.tsx';
import { Textarea } from '../../components/ui/input.tsx';
import { useBusinessLooks } from '../../lib/businesses.ts';
import { formatMoney } from './common.tsx';
import { TaskFields, emptyDraft, type TaskDraft } from '../tasks/TaskFields.tsx';
import { useAssignees } from '../tasks/common.tsx';

/** Whether this user may approve, reject or convert in the business (the server checks again). */
export const canDecide = (me: MeResponse, businessId: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes('escalations.approve')));

// One-tap decisions on the phone (agreed on Day 9): approve and reject act on the first tap with an
// optional note; comment needs the note; "make a task" opens a short form. Decisions are final.
// Above the business's hold amount (settings.holdToConfirmAbove, ETB), Approve must be held
// (decided Dec 17, 2026). API POST .../escalations/{id}/decision; PRD ESC-2.
export function DecisionPanel({ escalation: e, me }: { escalation: Escalation; me: MeResponse }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const decider = canDecide(me, e.businessId);
  const open = e.status === 'open';
  const [note, setNote] = useState('');
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const [error, setError] = useState('');
  const [made, setMade] = useState<DecisionResponse['task']>(null);
  const assignees = useAssignees(me, taskDraft ? e.businessId : '');
  const holdAbove = useBusinessLooks().get(e.businessId)?.settings.holdToConfirmAbove ?? DEFAULT_HOLD_TO_CONFIRM_ABOVE;
  const mustHold = !!e.amount && e.amount.currency === 'ETB' && Number(e.amount.amount) > holdAbove;

  const decide = useMutation({
    mutationFn: (body: Omit<DecisionRequest, 'version'>) =>
      decideEscalation(e.businessId, e.id, { ...body, version: e.version, note: note.trim() || null }),
    onSuccess: (res) => {
      queryClient.setQueryData(['escalation', e.id], res.escalation);
      queryClient.invalidateQueries({ queryKey: ['escalations'] });
      queryClient.invalidateQueries({ queryKey: ['activity', 'escalation', e.id] });
      if (res.task) queryClient.invalidateQueries({ queryKey: ['tasks'] });
      setMade(res.task);
      setNote('');
      setTaskDraft(null);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        queryClient.invalidateQueries({ queryKey: ['escalation', e.id] });
        setError(t('conflict'));
      } else if (err instanceof ApiError && err.details.rule === 'escalation_not_open') {
        queryClient.invalidateQueries({ queryKey: ['escalation', e.id] });
        setError(t('decision.alreadyDecided'));
      } else if (err instanceof ApiError && err.details.rule === 'module_off') {
        setError(err.details.module === 'tasks' ? t('tasks.moduleOff') : t('escalations.moduleOff'));
      } else if (err instanceof ApiError && err.status === 403) setError(t('decision.notAllowed'));
      else setError(t('saveFailed'));
    },
  });
  const go = (body: Omit<DecisionRequest, 'version'>) => { setError(''); decide.mutate(body); };
  const busy = decide.isPending;

  if (made) {
    return (
      <Card>
        <p className="text-link">{t('decision.taskMade', { title: made.title })}</p>
        <Link to={`/businesses/${e.businessId}/tasks/${made.id}`} className="mt-1 inline-block text-sm font-medium text-link underline">
          {t('decision.openTask')}
        </Link>
      </Card>
    );
  }
  if (!decider && e.raisedBy?.id !== me.id) return null;

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{decider && open ? t('decision.title') : t('decision.commentTitle')}</h2>
        <label htmlFor="decision-note" className="block">
          <span className="mb-1 block text-sm font-medium text-foreground">
            {decider && open ? t('decision.note') : t('decision.comment')}
          </span>
          <Textarea id="decision-note" rows={2} maxLength={4000} value={note} onChange={(ev) => setNote(ev.target.value)} className="min-h-20" />
        </label>

        {decider && open && mustHold && (
          <p className="text-sm text-muted-foreground">{t('decision.holdHint', { amount: formatMoney({ amount: String(holdAbove), currency: 'ETB' }) })}</p>
        )}
        {taskDraft ? (
          <form className="flex flex-col gap-3" onSubmit={(ev) => {
            ev.preventDefault();
            if (!taskDraft.title.trim()) return setError(t('escalations.titleRequired'));
            go({
              decision: 'convert_to_task',
              createTask: {
                title: taskDraft.title.trim(), assigneeUserId: taskDraft.assigneeUserId || null,
                dueDate: taskDraft.dueDate || null, priority: taskDraft.priority,
              },
            });
          }}>
            <TaskFields draft={taskDraft} onChange={setTaskDraft} assignees={assignees} idPrefix="decision-task" withDescription={false} />
            <ErrorText>{error}</ErrorText>
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>{busy ? t('saving') : t('decision.createTask')}</Button>
              <SecondaryButton onClick={() => setTaskDraft(null)}>{t('cancel')}</SecondaryButton>
            </div>
          </form>
        ) : (
          <>
            <ErrorText>{error}</ErrorText>
            <div className="grid grid-cols-2 gap-2">
              {decider && open && (
                <>
                  {mustHold ? (
                    <HoldButton
                      disabled={busy}
                      onConfirm={() => go({ decision: 'approve' })}
                      holdingText={t('decision.keepHolding')}
                      hint={t('decision.holdHint', { amount: formatMoney({ amount: String(holdAbove), currency: 'ETB' }) })}
                    >
                      {t('decision.holdToApprove')}
                    </HoldButton>
                  ) : (
                    <Button type="button" disabled={busy} onClick={() => go({ decision: 'approve' })}>{t('decision.approve')}</Button>
                  )}
                  <UiButton type="button" size="lg" variant="outline" disabled={busy} onClick={() => go({ decision: 'reject' })} className="w-full">
                    {t('decision.reject')}
                  </UiButton>
                  <SecondaryButton className="py-3" disabled={busy} onClick={() => { setError(''); setTaskDraft({ ...emptyDraft(e.title), priority: e.priority }); }}>
                    {t('decision.makeTask')}
                  </SecondaryButton>
                </>
              )}
              <SecondaryButton
                className={`py-3 ${decider && open ? '' : 'col-span-2'}`}
                disabled={busy}
                onClick={() => (note.trim() ? go({ decision: 'comment' }) : setError(t('decision.commentRequired')))}
              >
                {t('decision.sendComment')}
              </SecondaryButton>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
