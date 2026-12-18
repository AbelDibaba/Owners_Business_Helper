import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Phone } from 'lucide-react';
import { GENERAL, type Contact, type ContactDuplicateDetails, type MeResponse } from '@obh/shared';
import { ApiError, archiveContact, getContactSummary, updateContact } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Amount, formatMoney, moneyBusinesses, useCategoryLabel } from '../money/common.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { RecordHistory } from '../../components/History.tsx';
import { spaceName } from '../tasks/common.tsx';
import { canEditContacts, contactLine, formatPhone, telegramLink, useContactTypes, useTypeLabel } from './common.tsx';
import { ContactFields, bodyFromDraft, draftFromContact, type ContactDraft } from './ContactFields.tsx';

// One contact: call or message, details, money recorded with them, files (API GET
// /businesses/{id}/contacts/{id}/summary, PATCH, DELETE; PRD CON-1). Agreed on Day 13: the money part
// shows only entries this person may see; balances and agreements come with receivables and partners.
export function ContactPage() {
  const { t } = useTranslation();
  const { space = '', contactId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const types = useContactTypes(space);
  const typeLabel = useTypeLabel(types.data);
  const categoryLabel = useCategoryLabel();
  const key = ['contact', space, contactId];
  const summary = useQuery({ queryKey: key, queryFn: () => getContactSummary(space, contactId) });
  const [editing, setEditing] = useState<ContactDraft | null>(null);
  const [error, setError] = useState('');
  const canEdit = canEditContacts(me, space);

  const saved = (c: Contact) => {
    queryClient.setQueryData(key, { ...summary.data!, contact: c });
    queryClient.invalidateQueries({ queryKey: ['contacts', space] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'contact', contactId] });
  };
  const update = useMutation({
    mutationFn: ({ d, confirmDuplicate }: { d: ContactDraft; confirmDuplicate: boolean }) =>
      updateContact(space, contactId, { version: summary.data!.contact.version, ...bodyFromDraft(d), confirmDuplicate }),
    onSuccess: (c) => { saved(c); setEditing(null); },
    onError: async (err, vars) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE_SUSPECTED') {
        const d = err.details as unknown as ContactDuplicateDetails;
        const ok = await confirm({
          title: t('contacts.duplicateTitle'),
          description: `${t('contacts.duplicateText')}\n${d.matches.map((m) => `${m.name} · ${formatPhone(m.phone)}`).join('\n')}`,
          confirmLabel: t('contacts.saveAnyway'),
        });
        if (ok) update.mutate({ ...vars, confirmDuplicate: true });
      } else if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        saved(err.details.current as Contact);
        setEditing(null);
        setError(t('conflict'));
      } else if (err instanceof ApiError && err.status === 403) setError(t('contacts.cannotEdit'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('contacts.badPhone'));
      else setError(t('saveFailed'));
    },
  });
  const archive = useMutation({
    mutationFn: () => archiveContact(space, contactId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts', space] });
      navigate(`/contacts?space=${space}`);
    },
    onError: () => setError(t('saveFailed')),
  });

  if (summary.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (summary.isError) {
    const missing = summary.error instanceof ApiError && summary.error.status === 404;
    return <p className="text-urgent">{missing ? t('contacts.notFound') : t('loadFailed')}</p>;
  }
  const { contact: c, money } = summary.data;
  const telegram = telegramLink(c.telegram);
  const seesMoney = space !== GENERAL && moneyBusinesses(me).some((m) => m.businessId === space);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!editing) return;
    if (!editing.name.trim()) return setError(t('contacts.nameRequired'));
    update.mutate({ d: editing, confirmDuplicate: false });
  }

  const rows: Array<[string, string | null]> = [
    [t('contacts.phone'), formatPhone(c.phone) || null],
    [t('contacts.altPhone'), formatPhone(c.altPhone) || null],
    [t('contacts.telegram'), c.telegram],
    [t('contacts.company'), c.company],
    [t('contacts.town'), c.town],
    [t('contacts.tin'), c.tin],
  ];

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to={`/contacts?space=${space}`} className="text-sm text-link">← {t('contacts.title')}</Link>
        <p className="mt-1 text-sm text-muted-foreground">{spaceName(me, space, t)}</p>
        <h1 className="text-[22px] leading-7 font-bold">{c.name}</h1>
        <p className="text-sm text-muted-foreground">{contactLine(c, typeLabel)}</p>
      </div>

      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <ContactFields space={space} draft={editing} onChange={setEditing} idPrefix="edit-contact" />
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={update.isPending}>{update.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      ) : (
        <>
          {(c.phone || telegram) && (
            <div className="flex gap-2">
              {c.phone && (
                <a href={`tel:${c.phone}`}
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary font-semibold text-primary-foreground hover:bg-primary/90">
                  <Phone aria-hidden className="size-5" /> {t('contacts.call')}
                </a>
              )}
              {telegram && (
                <a href={telegram} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[10px] border font-semibold hover:bg-muted">
                  <MessageCircle aria-hidden className="size-5" /> {t('contacts.message')}
                </a>
              )}
            </div>
          )}
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {rows.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
            {c.notes && <p className="mt-3 border-t pt-3 whitespace-pre-wrap">{c.notes}</p>}
            {rows.every(([, v]) => !v) && !c.notes && <p className="text-sm text-muted-foreground">{t('contacts.noDetails')}</p>}
          </Card>
          <ErrorText>{error}</ErrorText>
          {canEdit && !c.archivedAt && (
            <div className="flex flex-wrap gap-2">
              <SecondaryButton onClick={() => { setError(''); setEditing(draftFromContact(c)); }}>{t('contacts.edit')}</SecondaryButton>
              <SecondaryButton
                className="border-urgent/40 text-urgent hover:bg-urgent-tint"
                disabled={archive.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('contacts.archiveConfirm', { name: c.name }), confirmLabel: t('contacts.archive'), destructive: true })) archive.mutate();
                }}
              >
                {t('contacts.archive')}
              </SecondaryButton>
            </div>
          )}
        </>
      )}

      {seesMoney && (
        <Card>
          <h2 className="mb-2 text-lg font-semibold">{t('contacts.money')}</h2>
          {money.count === 0 ? (
            <p className="text-sm text-muted-foreground">{t('contacts.noMoney')}</p>
          ) : (
            <>
              <dl className="mb-3 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-muted-foreground">{t('contacts.receivedFrom')}</dt>
                  <dd className="font-semibold text-done tabular-nums">{formatMoney(money.totalInEtb)}</dd></div>
                <div><dt className="text-muted-foreground">{t('contacts.paidTo')}</dt>
                  <dd className="font-semibold tabular-nums">{formatMoney(money.totalOutEtb)}</dd></div>
              </dl>
              <ul className="divide-y border-t" aria-label={t('contacts.moneyList')}>
                {money.recent.map((e) => (
                  <li key={e.id}>
                    <Link to={`/businesses/${e.businessId}/money/${e.id}`} className="flex items-baseline justify-between gap-2 py-2">
                      <span className="text-sm">
                        {new Date(`${e.entryDate}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                        {' · '}{categoryLabel(e.category) || t(`money.${e.direction}`)}
                      </span>
                      <Amount entry={e} />
                    </Link>
                  </li>
                ))}
              </ul>
              {money.count > money.recent.length && (
                <p className="mt-2 text-xs text-muted-foreground">{t('contacts.moreMoney', { count: money.count - money.recent.length })}</p>
              )}
            </>
          )}
        </Card>
      )}

      {/* Files live in a business; General contacts have none. */}
      {space !== GENERAL && <Attachments businessId={space} recordType="contact" recordId={c.id} />}
      <NotesSection space={space} recordType="contact" recordId={c.id} />
      <RecordHistory space={space} recordType="contact" recordId={c.id} />
    </section>
  );
}
