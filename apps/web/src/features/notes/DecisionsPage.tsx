import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, NoteListQuery } from '@obh/shared';
import { listNotes } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card, SelectField } from '../../components/ui.tsx';
import { useContactSpaces, useContacts } from '../contacts/common.tsx';
import { NoteForm, NoteItem } from './NotesSection.tsx';
import { canWriteNotes, notesKey } from './common.tsx';

// The decision log (PRD NOT-1: what was agreed, with whom, when, linked to a business or contact;
// API GET /businesses/{id}/notes?isDecision=true). One business or the General space at a time
// (?space=…); decisions on records show a link to the record. Agreed on Day 15.
export function DecisionsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const spaces = useContactSpaces(me);
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('space');
  const space = asked && spaces.some((s) => s.value === asked)
    ? asked
    : spaces.some((s) => s.value === selected) ? selected! : spaces[0]?.value ?? '';
  const [contactId, setContactId] = useState('');
  const contacts = useContacts(space);
  const filter: NoteListQuery = { isDecision: 'true', ...(contactId ? { contactId } : {}) };
  const decisions = useQuery({ queryKey: notesKey(space, filter), queryFn: () => listNotes(space, filter), enabled: !!space });
  const list = decisions.data?.data ?? [];

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-[22px] leading-7 font-bold">{t('notes.decisionsTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('notes.decisionsHint')}</p>
      </div>
      {spaces.length > 1 && (
        <SelectField id="decisions-space" label={t('layout.business')} value={space}
          onChange={(e) => { setParams({ space: e.target.value }); setContactId(''); }} options={spaces} />
      )}
      {space && canWriteNotes(me, space) && (
        <Card>
          <h2 className="mb-2 font-semibold">{t('notes.addDecision')}</h2>
          <NoteForm key={space} space={space} where={null} decisionOnly idPrefix="decision" />
        </Card>
      )}
      {(contacts.data?.length ?? 0) > 0 && (
        <SelectField id="decisions-contact" label={t('notes.withWhom')} value={contactId} onChange={(e) => setContactId(e.target.value)}
          options={[{ value: '', label: t('notes.anyone') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
      )}
      {decisions.isPending && space && <p className="text-muted-foreground">{t('loading')}</p>}
      {decisions.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {decisions.isSuccess && list.length === 0 && <p className="rounded-xl border bg-card p-4 text-muted-foreground">{t('notes.noDecisions')}</p>}
      {list.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card px-4" aria-label={t('notes.decisionList')}>
          {list.map((n) => <NoteItem key={n.id} space={space} note={n} showRecord />)}
        </ul>
      )}
    </section>
  );
}
