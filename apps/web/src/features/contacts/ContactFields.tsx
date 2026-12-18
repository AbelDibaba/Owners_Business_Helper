import { useTranslation } from 'react-i18next';
import type { Contact } from '@obh/shared';
import { Field, SelectField } from '../../components/ui.tsx';
import { formatPhone, useContactTypes, useTypeLabel } from './common.tsx';

// The contact form fields (Database_Design.md `contact`). Only the name is required (PRD
// principle 9: required fields kept to the minimum).

export type ContactDraft = {
  type: string; name: string; company: string; phone: string; altPhone: string; telegram: string; town: string; tin: string; notes: string;
};

export const emptyContactDraft = (): ContactDraft =>
  ({ type: '', name: '', company: '', phone: '', altPhone: '', telegram: '', town: '', tin: '', notes: '' });

export const draftFromContact = (c: Contact): ContactDraft => ({
  type: c.type ?? '', name: c.name, company: c.company ?? '', phone: formatPhone(c.phone), altPhone: formatPhone(c.altPhone),
  telegram: c.telegram ?? '', town: c.town ?? '', tin: c.tin ?? '', notes: c.notes ?? '',
});

/** Empty fields become null. */
export const bodyFromDraft = (d: ContactDraft) => ({
  type: d.type || null,
  name: d.name.trim(),
  company: d.company.trim() || null,
  phone: d.phone.trim() || null,
  altPhone: d.altPhone.trim() || null,
  telegram: d.telegram.trim() || null,
  town: d.town.trim() || null,
  tin: d.tin.trim() || null,
  notes: d.notes.trim() || null,
});

export function ContactFields({ space, draft, onChange, idPrefix }: {
  space: string; draft: ContactDraft; onChange: (d: ContactDraft) => void; idPrefix: string;
}) {
  const { t } = useTranslation();
  const types = useContactTypes(space);
  const typeLabel = useTypeLabel(types.data);
  const set = (k: keyof ContactDraft) => (e: { target: { value: string } }) => onChange({ ...draft, [k]: e.target.value });
  // Hidden types are offered only when the contact already has one.
  const typeOptions = [
    { value: '', label: t('contacts.noType') },
    ...(types.data ?? []).filter((o) => o.isActive || o.value === draft.type).map((o) => ({ value: o.value, label: typeLabel(o.value) })),
  ];
  return (
    <div className="flex flex-col gap-4">
      <Field id={`${idPrefix}-name`} label={t('contacts.name')} value={draft.name} onChange={set('name')} maxLength={120} required autoFocus />
      <SelectField id={`${idPrefix}-type`} label={t('contacts.type')} value={draft.type} onChange={set('type')} options={typeOptions} />
      <Field id={`${idPrefix}-phone`} type="tel" inputMode="tel" label={t('contacts.phone')} hint={t('contacts.phoneHint')}
        value={draft.phone} onChange={set('phone')} maxLength={30} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-company`} label={t('contacts.company')} value={draft.company} onChange={set('company')} maxLength={120} />
        <Field id={`${idPrefix}-town`} label={t('contacts.town')} value={draft.town} onChange={set('town')} maxLength={80} />
        <Field id={`${idPrefix}-alt`} type="tel" inputMode="tel" label={t('contacts.altPhone')} value={draft.altPhone} onChange={set('altPhone')} maxLength={30} />
        <Field id={`${idPrefix}-telegram`} label={t('contacts.telegram')} hint={t('contacts.telegramHint')} value={draft.telegram}
          onChange={set('telegram')} maxLength={60} />
        <Field id={`${idPrefix}-tin`} label={t('contacts.tin')} value={draft.tin} onChange={set('tin')} maxLength={20} />
      </div>
      <label htmlFor={`${idPrefix}-notes`} className="block">
        <span className="mb-1 block text-sm font-medium">{t('contacts.notes')}</span>
        <textarea id={`${idPrefix}-notes`} value={draft.notes} onChange={set('notes')} maxLength={2000} rows={3}
          className="w-full rounded-[10px] border bg-background px-3 py-2" />
      </label>
    </div>
  );
}
