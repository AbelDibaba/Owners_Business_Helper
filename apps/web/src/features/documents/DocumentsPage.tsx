import { bothDays } from '../../lib/dates.ts';
import i18n from 'i18next';
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, ImagePlus } from 'lucide-react';
import { DOC_TYPES, type DocumentInfo, type MeResponse } from '@obh/shared';
import { ApiError, archiveDocument, documentLink, listDocuments, updateDocument } from '../../lib/api.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Badge, Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { addisToday } from '../money/common.tsx';
import { ACCEPT, canAttach, canChangeDocument, daysLeft } from './common.ts';
import { documentsKey, sendFile, useUploadError } from './Attachments.tsx';

// Business documents: licenses, contracts, permits with issue and expiry dates, and the
// "Expiring soon" list across businesses (PRD DOC-1; API GET /businesses/{id}/documents with
// `expiringWithinDays`). Reminders by message come with notifications in Week 5.

const SOON_DAYS = 60;

export function DocumentsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const [chosen, setChosen] = useState<string | null>(null);
  const businesses = me.memberships.map((m) => ({ value: m.businessId, label: m.businessName }));
  const businessId = chosen ?? (businesses.some((b) => b.value === selected) ? selected! : businesses[0]?.value ?? '');
  const today = addisToday();

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <h1 className="text-[22px] leading-7 font-bold">{t('documents.title')}</h1>
      <ExpiringSoon me={me} today={today} />
      {businesses.length > 1 && (
        <SelectField id="docs-business" label={t('layout.business')} value={businessId}
          onChange={(e) => setChosen(e.target.value)} options={businesses} />
      )}
      {businessId && <BusinessDocuments key={businessId} me={me} businessId={businessId} today={today} />}
    </section>
  );
}

function ExpiryBadge({ expiryDate, today }: { expiryDate: string; today: string }) {
  const { t } = useTranslation();
  const days = daysLeft(expiryDate, today);
  if (days < 0) return <Badge tone="red">{t('documents.expired')}</Badge>;
  return <Badge tone={days <= 30 ? 'amber' : 'slate'}>{days === 0 ? t('documents.expiresToday') : t('documents.daysLeft', { count: days })}</Badge>;
}

const longDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const expiryDate = (d: string) => bothDays(d, i18n.language);

/** Opens a document in a new tab (links last 5 minutes, so one is fetched on tap). */
function useOpen(businessId: string) {
  return async (doc: DocumentInfo) => {
    const tab = window.open('', '_blank'); // opened at once, or the browser blocks it
    try {
      const link = await documentLink(businessId, doc.id);
      if (tab) tab.location.href = link.url;
      else window.location.href = link.url;
    } catch {
      tab?.close();
    }
  };
}

function ExpiringSoon({ me, today }: { me: MeResponse; today: string }) {
  const { t } = useTranslation();
  const lists = useQueries({
    queries: me.memberships.map((m) => ({
      queryKey: ['documents', m.businessId, 'expiring', SOON_DAYS],
      queryFn: () => listDocuments(m.businessId, { expiringWithinDays: SOON_DAYS }),
    })),
  });
  const items = lists
    .flatMap((q, i) => (q.data ?? []).map((d) => ({ d, business: me.memberships[i]! })))
    .sort((a, b) => (a.d.expiryDate ?? '').localeCompare(b.d.expiryDate ?? ''));
  if (lists.some((q) => q.isPending)) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('documents.expiringSoon')}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('documents.nothingExpiring', { days: SOON_DAYS })}</p>
      ) : (
        <ul className="divide-y" aria-label={t('documents.expiringSoon')}>
          {items.map(({ d, business }) => (
            <ExpiringRow key={d.id} doc={d} businessId={business.businessId} businessName={business.businessName} today={today} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ExpiringRow({ doc, businessId, businessName, today }: { doc: DocumentInfo; businessId: string; businessName: string; today: string }) {
  const open = useOpen(businessId);
  return (
    <li>
      <button type="button" onClick={() => open(doc)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
        <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="flex flex-1 flex-col">
          <span className="font-medium">{doc.title || doc.fileName}</span>
          <span className="text-xs text-muted-foreground">{businessName} · {expiryDate(doc.expiryDate!)}</span>
        </span>
        <ExpiryBadge expiryDate={doc.expiryDate!} today={today} />
      </button>
    </li>
  );
}

type Details = { docType: string; title: string; issueDate: string; expiryDate: string };
const emptyDetails: Details = { docType: 'license', title: '', issueDate: '', expiryDate: '' };

function DetailFields({ value, onChange, idPrefix }: { value: Details; onChange: (d: Details) => void; idPrefix: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={`${idPrefix}-title`} label={t('documents.docTitle')} value={value.title} maxLength={200}
        placeholder={t('documents.titlePlaceholder')} onChange={(e) => onChange({ ...value, title: e.target.value })} />
      <SelectField id={`${idPrefix}-type`} label={t('documents.docType')} value={value.docType}
        onChange={(e) => onChange({ ...value, docType: e.target.value })}
        options={DOC_TYPES.map((d) => ({ value: d, label: t(`documents.types.${d}`) }))} />
      <Field id={`${idPrefix}-issue`} type="date" label={t('documents.issueDate')} value={value.issueDate}
        onChange={(e) => onChange({ ...value, issueDate: e.target.value })} />
      <Field id={`${idPrefix}-expiry`} type="date" label={t('documents.expiryDate')} value={value.expiryDate}
        onChange={(e) => onChange({ ...value, expiryDate: e.target.value })} />
    </div>
  );
}

const toBody = (d: Details) => ({
  docType: d.docType || null, title: d.title.trim() || null, issueDate: d.issueDate || null, expiryDate: d.expiryDate || null,
});

function BusinessDocuments({ me, businessId, today }: { me: MeResponse; businessId: string; today: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const uploadError = useUploadError();
  const key = documentsKey(businessId, 'business', businessId);
  const docs = useQuery({ queryKey: key, queryFn: () => listDocuments(businessId, { recordType: 'business', recordId: businessId }) });
  const mayAdd = canAttach(me, businessId, 'business');
  const [file, setFile] = useState<File | null>(null);
  const [details, setDetails] = useState<Details>(emptyDetails);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!file) return setError(t('documents.chooseFile'));
    if (details.issueDate && details.expiryDate && details.expiryDate < details.issueDate) return setError(t('documents.expiryBeforeIssue'));
    setProgress(0);
    try {
      await sendFile(businessId, 'business', businessId, file, toBody(details), setProgress);
      setFile(null);
      setDetails(emptyDetails);
      if (input.current) input.current.value = '';
      await queryClient.invalidateQueries({ queryKey: ['documents', businessId] });
    } catch (err) {
      setError(uploadError(err));
    } finally {
      setProgress(null);
    }
  }

  const list = docs.data ?? [];
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('documents.businessFiles')}</h2>
      {docs.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {docs.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {docs.isSuccess && list.length === 0 && <p className="text-sm text-muted-foreground">{t('documents.none')}</p>}
      {list.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('documents.businessFiles')}>
          {list.map((d) => <DocumentRow key={d.id} me={me} businessId={businessId} doc={d} today={today} />)}
        </ul>
      )}
      {mayAdd && (
        <Card>
          <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('documents.addBusinessFile')}>
            <h3 className="font-semibold">{t('documents.addBusinessFile')}</h3>
            <input ref={input} id="business-file" type="file" accept={ACCEPT} className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f && !details.title) setDetails({ ...details, title: f.name.replace(/\.[^.]+$/, '') });
              }} />
            <label htmlFor="business-file"
              className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed px-4 font-medium text-link hover:bg-muted">
              <ImagePlus aria-hidden className="size-5" strokeWidth={1.75} />
              {file ? file.name : t('documents.add')}
            </label>
            <DetailFields value={details} onChange={setDetails} idPrefix="new-doc" />
            <ErrorText>{error}</ErrorText>
            <Button type="submit" disabled={progress !== null}>
              {progress !== null ? t('documents.uploading', { percent: Math.round(progress * 100) }) : t('documents.save')}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}

function DocumentRow({ me, businessId, doc, today }: { me: MeResponse; businessId: string; doc: DocumentInfo; today: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const open = useOpen(businessId);
  const [editing, setEditing] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const mayChange = canChangeDocument(me, businessId, doc);
  const confirm = useConfirm();

  async function remove() {
    if (!(await confirm({ title: t('documents.removeConfirm', { name: doc.title || doc.fileName }), confirmLabel: t('documents.remove'), destructive: true }))) return;
    try {
      await archiveDocument(businessId, doc.id);
      await queryClient.invalidateQueries({ queryKey: ['documents', businessId] });
    } catch {
      setError(t('saveFailed'));
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError('');
    try {
      await updateDocument(businessId, doc.id, { version: doc.version, ...toBody(editing) });
      setEditing(null);
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'VERSION_CONFLICT' ? t('conflict') : t('saveFailed'));
    } finally {
      setSaving(false);
      await queryClient.invalidateQueries({ queryKey: ['documents', businessId] });
    }
  }

  return (
    <li className="px-4 py-2">
      <div className="flex min-h-12 items-center gap-3">
        <button type="button" onClick={() => open(doc)} className="flex flex-1 items-center gap-3 text-left">
          <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <span className="flex flex-col">
            <span className="font-medium">{doc.title || doc.fileName}</span>
            <span className="text-xs text-muted-foreground">
              {[doc.docType && t(`documents.types.${doc.docType}`, { defaultValue: doc.docType }),
                doc.issueDate && t('documents.issued', { date: longDate(doc.issueDate) }),
                doc.expiryDate && t('documents.expires', { date: expiryDate(doc.expiryDate) })].filter(Boolean).join(' · ')}
            </span>
          </span>
        </button>
        {doc.expiryDate && <ExpiryBadge expiryDate={doc.expiryDate} today={today} />}
        {mayChange && !editing && (
          <SecondaryButton onClick={() => setEditing({
            docType: doc.docType ?? '', title: doc.title ?? '', issueDate: doc.issueDate ?? '', expiryDate: doc.expiryDate ?? '',
          })}>
            {t('documents.edit')}
          </SecondaryButton>
        )}
      </div>
      {editing && (
        <form onSubmit={save} className="mt-2 flex flex-col gap-3 pb-2">
          <DetailFields value={editing} onChange={setEditing} idPrefix={`edit-${doc.id}`} />
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={saving} className="w-auto">{saving ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
            <SecondaryButton className="ml-auto border-urgent/40 text-urgent hover:bg-urgent-tint" onClick={remove}>
              {t('documents.remove')}
            </SecondaryButton>
          </div>
        </form>
      )}
    </li>
  );
}
