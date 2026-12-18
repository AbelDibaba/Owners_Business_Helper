import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ContactDuplicateDetails, MeResponse } from '@obh/shared';
import { ApiError, createContact } from '../../lib/api.ts';
import { Button, ErrorText, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { canAddContacts, formatPhone, useContactSpaces } from './common.tsx';
import { ContactFields, bodyFromDraft, emptyContactDraft } from './ContactFields.tsx';

// Add a contact (API POST /businesses/{id}/contacts; PRD CON-1). A phone another contact here
// already has asks "save anyway?" in the app's own confirm box (agreed on Day 13).
export function NewContactPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const spaces = useContactSpaces(me).filter((s) => canAddContacts(me, s.value));
  const [space, setSpace] = useState(() => {
    const asked = params.get('space');
    return asked && spaces.some((s) => s.value === asked) ? asked : spaces[0]?.value ?? '';
  });
  const [draft, setDraft] = useState(emptyContactDraft);
  const [error, setError] = useState('');
  // One id per contact, so a retry after a lost answer never adds it twice.
  const [id] = useState(() => crypto.randomUUID());

  const save = useMutation({
    mutationFn: (confirmDuplicate: boolean) => createContact(space, { id, ...bodyFromDraft(draft), confirmDuplicate }),
    onSuccess: (c) => {
      queryClient.invalidateQueries({ queryKey: ['contacts', space] });
      navigate(`/contacts/${space}/${c.id}`, { replace: true });
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE_SUSPECTED') {
        const d = err.details as unknown as ContactDuplicateDetails;
        const ok = await confirm({
          title: t('contacts.duplicateTitle'),
          description: `${t('contacts.duplicateText')}\n${d.matches.map((m) => `${m.name} · ${formatPhone(m.phone)}`).join('\n')}`,
          confirmLabel: t('contacts.saveAnyway'),
        });
        if (ok) save.mutate(true);
        return;
      }
      if (err instanceof ApiError && err.status === 403) setError(t('contacts.cannotAdd'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('contacts.moduleOff'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        const fields = (err.details.fields as Array<{ path: string }> | undefined) ?? [];
        setError(fields.some((f) => f.path === 'phone' || f.path === 'altPhone') ? t('contacts.badPhone') : t('business.invalid'));
      } else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!draft.name.trim()) return setError(t('contacts.nameRequired'));
    save.mutate(false);
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to={`/contacts?space=${space}`} className="text-sm text-link">← {t('contacts.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('contacts.newTitle')}</h1>
      </div>
      {spaces.length === 0 && <ErrorText>{t('contacts.cannotAdd')}</ErrorText>}
      {spaces.length > 1 && (
        <SelectField id="contact-space" label={t('layout.business')} value={space}
          onChange={(e) => { setSpace(e.target.value); setDraft({ ...draft, type: '' }); }} options={spaces} />
      )}
      {space && <ContactFields space={space} draft={draft} onChange={setDraft} idPrefix="contact" />}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !space}>{save.isPending ? t('saving') : t('contacts.save')}</Button>
    </form>
  );
}
