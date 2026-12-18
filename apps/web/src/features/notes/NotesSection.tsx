import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GENERAL, type MeResponse, type Note, type NoteListQuery, type NoteRecordType } from '@obh/shared';
import { ApiError, archiveNote, createNote, listNotes, updateNote } from '../../lib/api.ts';
import { Badge, Button, CheckRow, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { Textarea } from '../../components/ui/input.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useContacts } from '../contacts/common.tsx';
import { addisToday, canWriteNotes, dayLabel, noteRecordPath, notesKey } from './common.tsx';

// Notes and decisions on a record or a business (API GET/POST/PATCH/DELETE /businesses/{id}/notes;
// PRD NOT-1). Agreed on Day 15: a note follows its record; its author or notes.edit may change or
// archive it; a decision says what was agreed, with whom and when.

type Where = { recordType: NoteRecordType; recordId: string } | null;

/** Contacts to pick "with whom": this business's and the owner's General ones. */
function useWithWhom(space: string) {
  const own = useContacts(space);
  const general = useContacts(space === GENERAL ? '' : GENERAL);
  return [...(own.data ?? []), ...(general.data ?? [])].filter((c) => !c.archivedAt);
}

/** The form to write a note or record a decision. */
export function NoteForm({ space, where, decisionOnly, fixedContactId, idPrefix, onSaved }: {
  space: string; where: Where; decisionOnly?: boolean; fixedContactId?: string; idPrefix: string; onSaved?: (n: Note) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const contacts = useWithWhom(fixedContactId ? '' : space);
  const [body, setBody] = useState('');
  const [isDecision, setIsDecision] = useState(!!decisionOnly);
  const [decidedOn, setDecidedOn] = useState(addisToday);
  const [contactId, setContactId] = useState('');
  const [error, setError] = useState('');
  const [noteId, setNoteId] = useState(() => crypto.randomUUID());

  const save = useMutation({
    mutationFn: () => createNote(space, {
      id: noteId, body: body.trim(), isDecision, decidedOn: isDecision ? decidedOn || null : null,
      contactId: fixedContactId ?? (contactId || null), recordType: where?.recordType ?? null, recordId: where?.recordId ?? null,
    }),
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: ['notes', space] });
      queryClient.invalidateQueries({ queryKey: ['activity'] });
      setBody(''); setContactId(''); setIsDecision(!!decisionOnly); setNoteId(crypto.randomUUID());
      onSaved?.(n);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) setError(t('notes.cannotWrite'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('notes.moduleOff'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!body.trim()) return setError(t('notes.bodyRequired'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label={decisionOnly ? t('notes.addDecision') : t('notes.add')}>
      <Textarea id={`${idPrefix}-body`} aria-label={isDecision ? t('notes.whatAgreed') : t('notes.write')} rows={3} maxLength={4000}
        placeholder={isDecision ? t('notes.whatAgreed') : t('notes.write')} value={body}
        onChange={(e) => { setBody(e.target.value); setNoteId(crypto.randomUUID()); }} />
      {!decisionOnly && <CheckRow label={t('notes.isDecision')} checked={isDecision} onChange={(e) => setIsDecision(e.target.checked)} />}
      {isDecision && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${idPrefix}-date`} type="date" label={t('notes.decidedOn')} value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} />
          {!fixedContactId && contacts.length > 0 && (
            <SelectField id={`${idPrefix}-contact`} label={t('notes.withWhom')} value={contactId} onChange={(e) => setContactId(e.target.value)}
              options={[{ value: '', label: '—' }, ...contacts.map((c) => ({ value: c.id, label: c.name }))]} />
          )}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending} className="self-start">
        {save.isPending ? t('saving') : isDecision ? t('notes.saveDecision') : t('notes.save')}
      </Button>
    </form>
  );
}

/** One note: what it says, decision date and with whom, who wrote it; edit and remove when allowed. */
export function NoteItem({ space, note, showRecord }: { space: string; note: Note; showRecord?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['notes', space] });
    queryClient.invalidateQueries({ queryKey: ['activity'] });
  };
  const onError = (err: Error) => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') { refresh(); setEditing(null); setError(t('conflict')); }
    else if (err instanceof ApiError && err.status === 403) setError(t('notes.cannotChange'));
    else setError(t('saveFailed'));
  };
  const update = useMutation({
    mutationFn: (body: string) => updateNote(space, note.id, { version: note.version, body }),
    onSuccess: () => { refresh(); setEditing(null); },
    onError,
  });
  const archive = useMutation({ mutationFn: () => archiveNote(space, note.id), onSuccess: refresh, onError });
  const recordPath = showRecord ? noteRecordPath(note) : null;

  return (
    <li className="flex flex-col gap-1 py-3">
      {note.isDecision && (
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="emerald">{t('notes.decision')}</Badge>
          {note.decidedOn && <span className="text-muted-foreground">{dayLabel(note.decidedOn)}</span>}
          {note.contact && <span className="text-muted-foreground">· {t('notes.with', { name: note.contact.name })}</span>}
        </span>
      )}
      {editing !== null ? (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (editing.trim()) update.mutate(editing.trim()); }}>
          <Textarea aria-label={t('notes.edit')} rows={3} maxLength={4000} value={editing} onChange={(e) => setEditing(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" disabled={update.isPending}>{update.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(null)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-wrap break-words">{note.body}</p>
      )}
      <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        <span>{[note.author?.name, new Date(note.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</span>
        {recordPath && <Link to={recordPath} className="text-link">{t(`notes.on.${note.recordType}`)}</Link>}
        {note.canChange && editing === null && (
          <>
            <button type="button" className="text-link" onClick={() => { setError(''); setEditing(note.body); }}>{t('notes.edit')}</button>
            <button type="button" className="text-urgent" disabled={archive.isPending}
              onClick={async () => {
                if (await confirm({ title: t('notes.removeConfirm'), confirmLabel: t('notes.remove'), destructive: true })) archive.mutate();
              }}>
              {t('notes.remove')}
            </button>
          </>
        )}
      </span>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

/** The "Notes" section of a record page (money entry, task, escalation, contact). */
export function NotesSection({ space, recordType, recordId }: { space: string; recordType: NoteRecordType; recordId: string }) {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  // On a contact: notes written on them and decisions made with them.
  const filter: NoteListQuery = recordType === 'contact' ? { contactId: recordId } : { recordType, recordId };
  const notes = useQuery({ queryKey: notesKey(space, filter), queryFn: () => listNotes(space, filter) });
  const list = notes.data?.data ?? [];
  return (
    <section aria-label={t('notes.title')} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('notes.title')}{list.length > 0 && ` · ${list.length}`}</h2>
      {notes.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {notes.isSuccess && list.length === 0 && <p className="text-sm text-muted-foreground">{t('notes.none')}</p>}
      {list.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card px-4" aria-label={t('notes.list')}>
          {list.map((n) => <NoteItem key={n.id} space={space} note={n} showRecord={recordType === 'contact' && n.recordType !== 'contact'} />)}
        </ul>
      )}
      {canWriteNotes(me, space) && (
        <NoteForm space={space} where={{ recordType, recordId }} idPrefix={`note-${recordType}`}
          fixedContactId={recordType === 'contact' ? recordId : undefined} />
      )}
    </section>
  );
}
