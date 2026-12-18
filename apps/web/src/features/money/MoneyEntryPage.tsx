import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, MoneyEntry } from '@obh/shared';
import { ApiError, archiveMoneyEntry, getMoneyEntry, updateMoneyEntry } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Amount, canEditMoney, formatMoney, useCategoryLabel, useChannelLabel } from './common.tsx';
import { MoneyFields, cleanAmount, cleanRate, draftFromEntry, type MoneyDraft } from './MoneyFields.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { RecordHistory } from '../../components/History.tsx';
import { useContacts } from '../contacts/common.tsx';

// One money entry (API GET/PATCH/DELETE /businesses/{id}/money-entries/{id}; PRD MNY-1). Correcting
// and archiving need money visibility and money.edit (API_Documentation.md §13).
export function MoneyEntryPage() {
  const { t } = useTranslation();
  const { businessId = '', entryId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const categoryLabel = useCategoryLabel();
  const channelLabel = useChannelLabel();
  const key = ['money-entry', businessId, entryId];
  const entry = useQuery({ queryKey: key, queryFn: () => getMoneyEntry(businessId, entryId) });
  const [editing, setEditing] = useState<MoneyDraft | null>(null);
  // A receipt that failed to send from the new-entry form (Day 12).
  const location = useLocation();
  const [error, setError] = useState<string>((location.state as { uploadError?: string } | null)?.uploadError ?? '');
  const canEdit = canEditMoney(me, businessId);
  const contacts = useContacts(businessId);

  const saved = (e: MoneyEntry) => {
    queryClient.setQueryData(key, e);
    queryClient.invalidateQueries({ queryKey: ['money'] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'money_entry', entryId] });
  };
  const update = useMutation({
    mutationFn: (d: MoneyDraft) => updateMoneyEntry(businessId, entryId, {
      version: entry.data!.version,
      direction: d.direction,
      amount: cleanAmount(d.amount)!,
      currency: d.currency,
      fxRate: d.currency === 'ETB' ? null : cleanRate(d.fxRate),
      channel: d.channel || null,
      categoryId: d.categoryId || null,
      locationId: d.locationId || null,
      contactId: d.contactId || null,
      entryDate: d.entryDate,
      description: d.description.trim() || null,
      referenceNo: d.referenceNo.trim() || null,
    }),
    onSuccess: (e) => { saved(e); setEditing(null); },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        saved(err.details.current as MoneyEntry);
        setEditing(null);
        setError(t('conflict'));
      } else if (err instanceof ApiError && err.status === 403) setError(t('money.cannotEdit'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('business.invalid'));
      else setError(t('saveFailed'));
    },
  });
  const archive = useMutation({
    mutationFn: () => archiveMoneyEntry(businessId, entryId),
    onSuccess: (e) => {
      queryClient.invalidateQueries({ queryKey: ['money'] });
      navigate(`/money?day=${e.entryDate}`);
    },
    onError: () => setError(t('saveFailed')),
  });

  if (entry.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (entry.isError) {
    const notFound = entry.error instanceof ApiError && entry.error.status === 404;
    return <p className="text-urgent">{notFound ? t('money.notFound') : t('loadFailed')}</p>;
  }
  const e = entry.data;
  const business = me.memberships.find((m) => m.businessId === businessId)?.businessName ?? '';

  function submit(ev: FormEvent) {
    ev.preventDefault();
    setError('');
    if (!editing) return;
    if (!cleanAmount(editing.amount)) return setError(t('money.amountRequired'));
    if (editing.currency !== 'ETB' && !cleanRate(editing.fxRate)) return setError(t('money.rateRequired', { currency: editing.currency }));
    update.mutate(editing);
  }

  const rows: Array<[string, string | null | undefined]> = [
    [t('money.date'), new Date(`${e.entryDate}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })],
    [t('money.channel'), channelLabel(e.channel)],
    [t('money.category'), categoryLabel(e.category)],
    [t('money.location'), e.location?.name],
    [t(e.direction === 'in' ? 'money.receivedFrom' : 'money.paidTo'), contacts.data?.find((c) => c.id === e.contactId)?.name],
    [t('money.rateShort'), e.fxRate ? `${Number(e.fxRate)} ETB / ${e.amount.currency} → ${formatMoney(e.amountEtb)}` : null],
    [t('money.reference'), e.referenceNo],
    [t('money.recordedBy'), e.enteredBy?.name],
  ];

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to={`/money?day=${e.entryDate}`} className="text-sm text-link">← {t('money.title')}</Link>
        <p className="mt-1 text-sm text-muted-foreground">{business} · {t(`money.${e.direction}`)}</p>
        <h1 className="text-[22px] leading-7 font-bold"><Amount entry={e} className="text-[22px]" /></h1>
      </div>

      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <MoneyFields businessId={businessId} draft={editing} onChange={setEditing} idPrefix="edit" />
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={update.isPending}>{update.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      ) : (
        <>
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {rows.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {e.description && <p className="mt-3 border-t pt-3 whitespace-pre-wrap">{e.description}</p>}
          </Card>
          <Attachments businessId={businessId} recordType="money_entry" recordId={e.id} title={t('documents.receipts')}
            docType="receipt" addLabel={t('documents.addReceipt')} />
          <NotesSection space={businessId} recordType="money_entry" recordId={e.id} />
          <RecordHistory space={businessId} recordType="money_entry" recordId={e.id} />
          <ErrorText>{error}</ErrorText>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <SecondaryButton onClick={() => { setError(''); setEditing(draftFromEntry(e)); }}>{t('money.edit')}</SecondaryButton>
              <SecondaryButton
                className="border-urgent/40 text-urgent hover:bg-urgent-tint"
                disabled={archive.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('money.archiveConfirm'), confirmLabel: t('money.archive'), destructive: true })) archive.mutate();
                }}
              >
                {t('money.archive')}
              </SecondaryButton>
            </div>
          )}
        </>
      )}
    </section>
  );
}
