import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, ImagePlus, Loader2, X } from 'lucide-react';
import type { DocumentInfo, DocumentRecordType, MeResponse } from '@obh/shared';
import { ApiError, archiveDocument, documentLink, listDocuments, uploadDocument } from '../../lib/api.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorText } from '../../components/ui.tsx';
import { cn } from '../../lib/utils.ts';
import { ACCEPT, canAttach, canChangeDocument, isImage, prepareFile } from './common.ts';

// Photos and PDFs on one record (PRD DOC-1, ESC-1; API_Documentation.md §6 "Documents (file
// upload)"). Phone-first: one big "Add photo or PDF" button that opens the camera or the files.

type Upload = { key: string; name: string; progress: number };

export const documentsKey = (businessId: string, recordType: string, recordId: string) =>
  ['documents', businessId, recordType, recordId];

/** Turns an upload or validation problem into a sentence for the person. */
export function useUploadError() {
  const { t } = useTranslation();
  return (err: unknown) => {
    if (err === 'type') return t('documents.wrongType');
    if (err === 'size') return t('documents.tooBig');
    if (err instanceof ApiError && err.status === 403) return t('documents.cannotAdd');
    if (err instanceof ApiError && err.details.rule === 'module_off') return t('documents.moduleOff');
    return t('documents.uploadFailed');
  };
}

/** Sends one picked file to a record (shrinking photos first). Throws 'type' | 'size' | ApiError. */
export async function sendFile(
  businessId: string, recordType: DocumentRecordType, recordId: string, file: File,
  details: Parameters<typeof uploadDocument>[4] = {}, onProgress?: (p: number) => void,
) {
  const ready = await prepareFile(file);
  if ('error' in ready) throw ready.error;
  return uploadDocument(businessId, { recordType, recordId }, ready.blob, ready.name, details, onProgress);
}

export function Attachments({
  businessId, recordType, recordId, title, docType, addLabel,
}: {
  businessId: string;
  recordType: DocumentRecordType;
  recordId: string;
  title?: string;
  /** Saved on every file added here, e.g. "receipt". */
  docType?: string;
  addLabel?: string;
}) {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const uploadError = useUploadError();
  const input = useRef<HTMLInputElement>(null);
  const key = documentsKey(businessId, recordType, recordId);
  const docs = useQuery({ queryKey: key, queryFn: () => listDocuments(businessId, { recordType, recordId }) });
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState('');
  const mayAdd = canAttach(me, businessId, recordType);

  async function add(files: FileList | null) {
    setError('');
    for (const file of Array.from(files ?? [])) {
      const up = { key: crypto.randomUUID(), name: file.name, progress: 0 };
      setUploads((u) => [...u, up]);
      try {
        await sendFile(businessId, recordType, recordId, file, { docType: docType ?? null }, (p) =>
          setUploads((u) => u.map((x) => (x.key === up.key ? { ...x, progress: p } : x))));
        await queryClient.invalidateQueries({ queryKey: key });
      } catch (err) {
        setError(`${file.name}: ${uploadError(err)}`);
      } finally {
        setUploads((u) => u.filter((x) => x.key !== up.key));
      }
    }
    if (input.current) input.current.value = '';
  }

  async function remove(doc: DocumentInfo) {
    if (!(await confirm({ title: t('documents.removeConfirm', { name: doc.title || doc.fileName }), confirmLabel: t('documents.remove'), destructive: true }))) return;
    try {
      await archiveDocument(businessId, doc.id);
      await queryClient.invalidateQueries({ queryKey: ['documents', businessId] });
    } catch {
      setError(t('saveFailed'));
    }
  }

  const list = docs.data ?? [];
  if (!mayAdd && docs.isSuccess && list.length === 0) return null;

  return (
    <section aria-label={title ?? t('documents.files')} className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-muted-foreground">
        {title ?? t('documents.files')}{list.length > 0 && ` · ${list.length}`}
      </h2>
      {docs.isError && <p className="text-sm text-urgent">{t('loadFailed')}</p>}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {list.map((d) => (
          <DocumentTile key={d.id} businessId={businessId} doc={d}
            onRemove={canChangeDocument(me, businessId, d) ? () => remove(d) : undefined} />
        ))}
        {uploads.map((u) => (
          <li key={u.key} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border bg-muted p-2 text-center text-xs">
            <Loader2 aria-hidden className="size-5 animate-spin text-muted-foreground" />
            <span className="line-clamp-2 break-all">{u.name}</span>
            <span className="tabular-nums" aria-live="polite">{Math.round(u.progress * 100)}%</span>
          </li>
        ))}
      </ul>
      {mayAdd && (
        <>
          <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" id={`file-${recordId}`}
            onChange={(e) => add(e.target.files)} />
          <label htmlFor={`file-${recordId}`}
            className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed px-4 font-medium text-link hover:bg-muted">
            <ImagePlus aria-hidden className="size-5" strokeWidth={1.75} />
            {addLabel ?? t('documents.add')}
          </label>
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

/** A square tile: the photo itself, or a PDF icon with its name. Opens the file in a new tab. */
export function DocumentTile({ businessId, doc, onRemove, children }: {
  businessId: string; doc: DocumentInfo; onRemove?: () => void; children?: ReactNode;
}) {
  const { t } = useTranslation();
  // Links last 5 minutes: fetch a new one every 4.
  const link = useQuery({
    queryKey: ['document-link', doc.id],
    queryFn: () => documentLink(businessId, doc.id),
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
  });
  const name = doc.title || doc.fileName;
  return (
    <li className="relative">
      <a href={link.data?.url} target="_blank" rel="noopener noreferrer" aria-label={t('documents.open', { name })}
        className={cn('flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border bg-muted text-center text-xs',
          !link.data && 'pointer-events-none')}>
        {isImage(doc.mimeType) && link.data ? (
          <img src={link.data.url} alt={name} loading="lazy" className="size-full object-cover" />
        ) : (
          <>
            <FileText aria-hidden className="size-7 text-muted-foreground" strokeWidth={1.5} />
            <span className="line-clamp-2 break-all px-1">{name}</span>
          </>
        )}
      </a>
      {children}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={t('documents.removeNamed', { name })}
          className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full bg-background/90 shadow-sm">
          <X aria-hidden className="size-4" />
        </button>
      )}
    </li>
  );
}

/** Files picked before the record exists (the new-money form); they are sent once it is saved. */
export function PendingFiles({ files, onChange, label }: { files: File[]; onChange: (f: File[]) => void; label: string }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      {files.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label={t('documents.files')}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative">
              <PendingThumb file={f} />
              <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))}
                aria-label={t('documents.removeNamed', { name: f.name })}
                className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full bg-background/90 shadow-sm">
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" id="pending-files"
        onChange={(e) => { onChange([...files, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
      <label htmlFor="pending-files"
        className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed px-4 font-medium text-link hover:bg-muted">
        <ImagePlus aria-hidden className="size-5" strokeWidth={1.75} />
        {label}
      </label>
    </div>
  );
}

function PendingThumb({ file }: { file: File }) {
  const [url] = useState(() => (file.type.startsWith('image/') ? URL.createObjectURL(file) : null));
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div className="flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border bg-muted text-center text-xs">
      {url ? <img src={url} alt={file.name} className="size-full object-cover" /> : (
        <>
          <FileText aria-hidden className="size-7 text-muted-foreground" strokeWidth={1.5} />
          <span className="line-clamp-2 break-all px-1">{file.name}</span>
        </>
      )}
    </div>
  );
}
