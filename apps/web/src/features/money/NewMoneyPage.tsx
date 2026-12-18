import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import type { DuplicateDetails, MeResponse, MoneyEntry } from '@obh/shared';
import { ApiError, createMoneyEntry, getModules } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Button, ErrorText, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { addisToday, canRecordMoney, formatMoney, useChannelLabel } from './common.tsx';
import { MoneyFields, cleanAmount, cleanRate, emptyMoneyDraft } from './MoneyFields.tsx';
import { PendingFiles, sendFile, useUploadError } from '../documents/Attachments.tsx';

// Record money in or out (API POST /businesses/{id}/money-entries; PRD MNY-1, CNF-6). People
// without money visibility may record too (agreed on Day 11). A likely duplicate asks "save anyway?".
// Receipt photos (Day 12) are picked here and sent once the entry is saved.
export function NewMoneyPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const channelLabel = useChannelLabel();
  const [selected] = useSelectedBusiness();
  const candidates = me.memberships.filter((m) => canRecordMoney(me, m.businessId));
  // Only businesses with the Money module switched on (a switched-off module blocks new work).
  const modules = useQueries({
    queries: candidates.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  const modulesLoading = modules.some((q) => q.isPending);
  const businesses = candidates
    .filter((_, i) => modules[i]?.data?.find((x) => x.module === 'money')?.enabled ?? false)
    .map((m) => ({ value: m.businessId, label: m.businessName }));
  const [chosen, setChosen] = useState<string | null>(null);
  const businessId = chosen ?? (businesses.some((b) => b.value === selected) ? selected! : businesses[0]?.value ?? '');
  const [draft, setDraft] = useState(() => emptyMoneyDraft(addisToday()));
  const [error, setError] = useState('');
  // One id per entry, so a retry after a lost answer never records it twice.
  const [entryId, setEntryId] = useState(() => crypto.randomUUID());
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState('');
  const uploadError = useUploadError();

  const describe = (e: MoneyEntry) =>
    [formatMoney(e.amount.amount, e.amount.currency), channelLabel(e.channel), e.enteredBy?.name].filter(Boolean).join(' · ');

  const save = useMutation({
    mutationFn: (confirmDuplicate: boolean) => createMoneyEntry(businessId, {
      id: entryId,
      direction: draft.direction,
      amount: cleanAmount(draft.amount)!,
      currency: draft.currency,
      fxRate: draft.currency === 'ETB' ? null : cleanRate(draft.fxRate),
      channel: draft.channel || null,
      categoryId: draft.categoryId || null,
      locationId: draft.locationId || null,
      contactId: draft.contactId || null,
      entryDate: draft.entryDate,
      description: draft.description.trim() || null,
      referenceNo: draft.referenceNo.trim() || null,
      confirmDuplicate,
    }),
    onSuccess: async (entry) => {
      queryClient.invalidateQueries({ queryKey: ['money'] });
      // The entry is saved; now its receipts. If one fails, open the entry so it can be added again there.
      for (const [i, file] of files.entries()) {
        setSending(t('documents.sending', { n: i + 1, total: files.length }));
        try {
          await sendFile(entry.businessId, 'money_entry', entry.id, file, { docType: 'receipt' });
        } catch (err) {
          navigate(`/businesses/${entry.businessId}/money/${entry.id}`, { state: { uploadError: `${file.name}: ${uploadError(err)}` } });
          return;
        }
      }
      navigate(`/money?day=${entry.entryDate}`);
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE_SUSPECTED') {
        const d = err.details as unknown as DuplicateDetails;
        const lines = [
          ...d.matches.map(describe),
          ...(d.hiddenMatches ? [t('money.duplicateHidden', { count: d.hiddenMatches })] : []),
        ];
        const ok = await confirm({
          title: t('money.duplicateTitle'),
          description: `${t('money.duplicateText')}\n${lines.join('\n')}`,
          confirmLabel: t('money.saveAnyway'),
        });
        if (ok) save.mutate(true);
        return;
      }
      if (err instanceof ApiError && err.status === 403) setError(t('money.cannotRecord'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('money.moduleOff'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('business.invalid'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!cleanAmount(draft.amount)) return setError(t('money.amountRequired'));
    if (draft.currency !== 'ETB' && !cleanRate(draft.fxRate)) return setError(t('money.rateRequired', { currency: draft.currency }));
    if (!draft.entryDate) return setError(t('money.dateRequired'));
    save.mutate(false);
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to="/money" className="text-sm text-link">← {t('money.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('money.newTitle')}</h1>
      </div>
      {modulesLoading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!modulesLoading && businesses.length === 0 && <ErrorText>{t('money.noBusiness')}</ErrorText>}
      {businesses.length > 1 && (
        <SelectField id="money-business" label={t('layout.business')} value={businessId}
          onChange={(e) => { setChosen(e.target.value); setDraft({ ...draft, categoryId: '', locationId: '', contactId: '' }); setEntryId(crypto.randomUUID()); }}
          options={businesses} />
      )}
      {businessId && <MoneyFields businessId={businessId} draft={draft} onChange={(d) => { setDraft(d); setEntryId(crypto.randomUUID()); }} idPrefix="money" />}
      {businessId && <PendingFiles files={files} onChange={setFiles} label={t('documents.addReceipt')} />}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !!sending || !businessId}>
        {sending || (save.isPending ? t('saving') : t('money.save'))}
      </Button>
    </form>
  );
}
