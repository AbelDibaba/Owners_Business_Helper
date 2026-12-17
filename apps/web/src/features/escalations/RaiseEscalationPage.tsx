import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { ESCALATION_TYPES, PRIORITIES, type CreateEscalationRequest, type MeResponse } from '@obh/shared';
import { ApiError, getModules, raiseEscalation } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Button, ErrorText, Field, SelectField } from '../../components/ui.tsx';
import { PendingFiles, sendFile, useUploadError } from '../documents/Attachments.tsx';

// Raise an escalation (API POST /businesses/{id}/escalations; PRD ESC-1). Attachments come with
// documents in Week 3.
export function RaiseEscalationPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected] = useSelectedBusiness();
  // Only businesses with the Escalations module switched on (a switched-off module blocks new work).
  const modules = useQueries({
    queries: me.memberships.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  const modulesLoading = modules.some((q) => q.isPending);
  const allowed = me.memberships.filter((_, i) =>
    modules[i]?.data?.find((x) => x.module === 'escalations')?.enabled ?? false);
  const [chosen, setBusinessId] = useState<string | null>(null);
  const businessId =
    chosen ?? (allowed.some((m) => m.businessId === selected) ? selected! : allowed[0]?.businessId ?? '');
  const [type, setType] = useState<CreateEscalationRequest['type']>('approval');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [priority, setPriority] = useState<CreateEscalationRequest['priority']>('normal');
  const [error, setError] = useState('');
  // Attachments (ESC-1, Day 12): picked here, sent once the escalation exists.
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState('');
  const uploadError = useUploadError();

  const raise = useMutation({
    mutationFn: () =>
      raiseEscalation(businessId, {
        type, title: title.trim(), priority, description: description.trim() || null,
        amount: amount.replace(/[,\s]/g, '') || null,
      }),
    onSuccess: async (e) => {
      queryClient.invalidateQueries({ queryKey: ['escalations'] });
      let failed = '';
      for (const [i, file] of files.entries()) {
        setSending(t('documents.sending', { n: i + 1, total: files.length }));
        try {
          await sendFile(e.businessId, 'escalation', e.id, file);
        } catch (err) {
          failed = `${file.name}: ${uploadError(err)}`;
          break;
        }
      }
      navigate(`/businesses/${e.businessId}/escalations/${e.id}`, { state: failed ? { uploadError: failed } : null });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) setError(t('escalations.cannotRaise'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('escalations.moduleOff'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        const fields = (err.details.fields as Array<{ path: string }> | undefined) ?? [];
        setError(fields.some((f) => f.path === 'amount') ? t('escalations.badAmount') : t('business.invalid'));
      } else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) return setError(t('escalations.titleRequired'));
    raise.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to="/escalations" className="text-sm text-link">← {t('escalations.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('escalations.raiseTitle')}</h1>
      </div>
      {modulesLoading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!modulesLoading && allowed.length === 0 && <ErrorText>{t('escalations.noBusinessWithModule')}</ErrorText>}
      {allowed.length > 1 && (
        <SelectField
          id="esc-business"
          label={t('layout.business')}
          value={businessId}
          onChange={(e) => setBusinessId(e.target.value)}
          options={allowed.map((m) => ({ value: m.businessId, label: m.businessName }))}
        />
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-foreground">{t('escalations.type')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {ESCALATION_TYPES.map((x) => (
            <label key={x} className={`flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 ${type === x ? 'border-primary ring-1 ring-ring' : 'border-border'}`}>
              <input type="radio" name="type" className="h-5 w-5 accent-primary" checked={type === x} onChange={() => setType(x)} />
              {t(`escalations.types.${x}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="esc-title" label={t('escalations.titleLabel')} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      <label htmlFor="esc-description" className="block">
        <span className="mb-1 block text-sm font-medium text-foreground">{t('escalations.description')}</span>
        <textarea
          id="esc-description"
          rows={4}
          className="w-full rounded-lg border border-input px-3 py-3 text-base focus:border-ring focus:outline-none"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
        />
      </label>
      <Field
        id="esc-amount"
        label={t('escalations.amount')}
        hint={t('escalations.amountHint')}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        inputMode="decimal"
      />
      <SelectField
        id="esc-priority"
        label={t('escalations.priority')}
        value={priority}
        onChange={(e) => setPriority(e.target.value as CreateEscalationRequest['priority'])}
        options={PRIORITIES.map((p) => ({ value: p, label: t(`escalations.priorities.${p}`) }))}
      />
      {businessId && <PendingFiles files={files} onChange={setFiles} label={t('documents.add')} />}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={raise.isPending || !!sending || !businessId}>
        {sending || (raise.isPending ? t('saving') : t('escalations.send'))}
      </Button>
    </form>
  );
}
