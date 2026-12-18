import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GENERAL, type MeResponse } from '@obh/shared';
import { ApiError, createQuickLog } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Button, ErrorText, SelectField } from '../../components/ui.tsx';
import { PendingFiles, sendFile, useUploadError } from '../documents/Attachments.tsx';
import { QuickLogFields, emptyQuickLogDraft, quickAmount } from './QuickLogFields.tsx';
import { quickLogPath, useQuickLogSpaces } from './common.tsx';

// Write a quick log (API POST /businesses/{id}/quick-logs; PRD principle 9): only the text is
// required. Photos (business quick logs only, agreed on Day 14) are sent once it is saved.
export function NewQuickLogPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected] = useSelectedBusiness();
  const { loading, spaces } = useQuickLogSpaces(me);
  const [chosen, setChosen] = useState<string | null>(null);
  const space = chosen ?? (spaces.some((s) => s.value === selected) ? selected! : spaces[0]?.value ?? '');
  const [draft, setDraft] = useState(emptyQuickLogDraft);
  const [error, setError] = useState('');
  // One id per quick log, so a retry after a lost answer never saves it twice.
  const [logId, setLogId] = useState(() => crypto.randomUUID());
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState('');
  const uploadError = useUploadError();

  const save = useMutation({
    mutationFn: () => {
      const amount = quickAmount(draft.amount) || null;
      return createQuickLog(space, {
        id: logId, text: draft.text.trim(), amount, currency: amount ? draft.currency : undefined, contactId: draft.contactId || null,
      });
    },
    onSuccess: async (log) => {
      queryClient.invalidateQueries({ queryKey: ['quick-logs'] });
      for (const [i, file] of files.entries()) {
        setSending(t('documents.sending', { n: i + 1, total: files.length }));
        try {
          await sendFile(log.businessId!, 'quick_log', log.id, file);
        } catch (err) {
          navigate(quickLogPath(log), { state: { uploadError: `${file.name}: ${uploadError(err)}` } });
          return;
        }
      }
      navigate('/quick-log');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) setError(t('quickLog.cannotWrite'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('quickLog.moduleOff'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('business.invalid'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!draft.text.trim()) return setError(t('quickLog.textRequired'));
    if (quickAmount(draft.amount) === null) return setError(t('escalations.badAmount'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to="/quick-log" className="text-sm text-link">← {t('quickLog.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('quickLog.newTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('quickLog.hint')}</p>
      </div>
      {loading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!loading && spaces.length === 0 && <ErrorText>{t('quickLog.noSpace')}</ErrorText>}
      {spaces.length > 1 && (
        <SelectField id="ql-space" label={t('layout.business')} value={space}
          onChange={(e) => { setChosen(e.target.value); setDraft({ ...draft, contactId: '' }); setLogId(crypto.randomUUID()); }}
          options={spaces} />
      )}
      {space && <QuickLogFields space={space} draft={draft} onChange={(d) => { setDraft(d); setLogId(crypto.randomUUID()); }} idPrefix="ql" autoFocus />}
      {space && space !== GENERAL && <PendingFiles files={files} onChange={setFiles} label={t('quickLog.addPhoto')} />}
      {space === GENERAL && <p className="text-sm text-muted-foreground">{t('quickLog.noPhotoGeneral')}</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !!sending || !space}>
        {sending || (save.isPending ? t('saving') : t('quickLog.save'))}
      </Button>
    </form>
  );
}
