import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpFromLine, Banknote, Bike, ListChecks } from 'lucide-react';
import { GENERAL, QUICK_LOG_TARGETS, type MeResponse, type QuickLog } from '@obh/shared';
import { ApiError, getQuickLog, updateQuickLog } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { formatMoney } from '../money/common.tsx';
import { spaceName } from '../tasks/common.tsx';
import { QuickLogFields, draftFromQuickLog, quickAmount, type QuickLogDraft } from './QuickLogFields.tsx';
import { recordPath, useTargetLabel, when } from './common.tsx';

const TARGET_ICON = { task: ListChecks, money_entry: Banknote, escalation: ArrowUpFromLine, unit: Bike };

// One quick log: its text, amount, who and photos; "Turn into" a task, money entry or escalation;
// edit or archive (its author or notes.edit) until it is converted (API GET/PATCH
// /businesses/{id}/quick-logs/{id}; PRD principle 9).
export function QuickLogPage() {
  const { t } = useTranslation();
  const { space = '', quickLogId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const targetLabel = useTargetLabel();
  const key = ['quick-log', space, quickLogId];
  const log = useQuery({ queryKey: key, queryFn: () => getQuickLog(space, quickLogId) });
  const [editing, setEditing] = useState<QuickLogDraft | null>(null);
  const [error, setError] = useState<string>((location.state as { uploadError?: string } | null)?.uploadError ?? '');

  const saved = (l: QuickLog) => {
    queryClient.setQueryData(key, l);
    queryClient.invalidateQueries({ queryKey: ['quick-logs'] });
  };
  const onError = (err: Error) => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
      saved(err.details.current as QuickLog);
      setEditing(null);
      setError(t('conflict'));
    } else if (err instanceof ApiError && err.status === 403) setError(t('quickLog.cannotChange'));
    else if (err instanceof ApiError && err.details.rule === 'quick_log_converted') setError(t('quickLog.alreadyConverted'));
    else setError(t('saveFailed'));
  };
  const update = useMutation({
    mutationFn: (d: QuickLogDraft) => {
      const l = log.data!;
      const amount = quickAmount(d.amount) || null;
      const before = draftFromQuickLog(l);
      return updateQuickLog(space, quickLogId, {
        version: l.version,
        text: d.text.trim(),
        contactId: d.contactId || null,
        // Sent only when changed: someone who cannot see the amount may still fix the text.
        ...(d.amount !== before.amount || d.currency !== before.currency ? { amount, currency: amount ? d.currency : undefined } : {}),
      });
    },
    onSuccess: (l) => { saved(l); setEditing(null); },
    onError,
  });
  const archive = useMutation({
    mutationFn: () => updateQuickLog(space, quickLogId, { version: log.data!.version, archived: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['quick-logs'] });
      navigate('/quick-log');
    },
    onError,
  });

  if (log.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (log.isError) {
    const missing = log.error instanceof ApiError && log.error.status === 404;
    return <p className="text-urgent">{missing ? t('quickLog.notFound') : t('loadFailed')}</p>;
  }
  const l = log.data;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!editing) return;
    if (!editing.text.trim()) return setError(t('quickLog.textRequired'));
    if (quickAmount(editing.amount) === null) return setError(t('escalations.badAmount'));
    update.mutate(editing);
  }

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to="/quick-log" className="text-sm text-link">← {t('quickLog.title')}</Link>
        <p className="mt-1 text-sm text-muted-foreground">
          {[spaceName(me, l.businessId, t), l.author?.name, when(l.createdAt)].filter(Boolean).join(' · ')}
        </p>
        <h1 className="text-[22px] leading-7 font-bold">{t('quickLog.one')}</h1>
      </div>

      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <QuickLogFields space={space} draft={editing} onChange={setEditing} idPrefix="edit-ql" />
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={update.isPending}>{update.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      ) : (
        <>
          <Card>
            <p className="text-lg whitespace-pre-wrap break-words">{l.text}</p>
            {(l.amount || l.contact) && (
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t pt-3 text-sm">
                {l.amount && (<><dt className="text-muted-foreground">{t('quickLog.amountLabel')}</dt>
                  <dd className="font-semibold tabular-nums">{formatMoney(l.amount.amount, l.amount.currency)}</dd></>)}
                {l.contact && (<><dt className="text-muted-foreground">{t('quickLog.contact')}</dt><dd>{l.contact.name}</dd></>)}
              </dl>
            )}
          </Card>

          {l.convertedTo && (
            <Card className="flex items-center justify-between gap-3">
              <span className="font-medium text-done">{t('quickLog.convertedTo', { what: targetLabel(l.convertedTo.recordType) })}</span>
              <Link to={recordPath(l.convertedTo)} className="font-semibold text-link">{t('quickLog.openRecord')}</Link>
            </Card>
          )}

          {l.canChange && (
            <div>
              <h2 className="mb-2 text-lg font-semibold">{t('quickLog.turnInto')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {QUICK_LOG_TARGETS.map((target) => {
                  const Icon = TARGET_ICON[target];
                  return (
                    <Link key={target} to={`/quick-log/${space}/${l.id}/convert/${target}`}
                      className="flex h-20 flex-col items-center justify-center gap-1.5 rounded-[14px] border bg-card text-sm font-semibold hover:bg-accent">
                      <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                      {targetLabel(target)}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}

          <ErrorText>{error}</ErrorText>
          {l.canChange && (
            <div className="flex flex-wrap gap-2">
              <SecondaryButton onClick={() => { setError(''); setEditing(draftFromQuickLog(l)); }}>{t('quickLog.edit')}</SecondaryButton>
              <SecondaryButton
                className="border-urgent/40 text-urgent hover:bg-urgent-tint"
                disabled={archive.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('quickLog.archiveConfirm'), confirmLabel: t('quickLog.archive'), destructive: true })) archive.mutate();
                }}
              >
                {t('quickLog.archive')}
              </SecondaryButton>
            </div>
          )}
        </>
      )}

      {/* Files live in a business; once converted they have moved to the new record. */}
      {space !== GENERAL && !l.convertedTo && (
        <Attachments businessId={space} recordType="quick_log" recordId={l.id} title={t('quickLog.photosTitle')} addLabel={t('quickLog.addPhoto')} />
      )}
    </section>
  );
}
