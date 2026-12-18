import { useTranslation } from 'react-i18next';
import { GENERAL, type QuickLog } from '@obh/shared';
import { Field, SelectField } from '../../components/ui.tsx';
import { Label, Textarea } from '../../components/ui/input.tsx';
import { CURRENCIES } from '../money/common.tsx';
import { useContacts } from '../contacts/common.tsx';

// The fields of a quick log: text (required), amount and who (optional). PRD principle 9.

export type QuickLogDraft = { text: string; amount: string; currency: string; contactId: string };
export const emptyQuickLogDraft = (): QuickLogDraft => ({ text: '', amount: '', currency: 'ETB', contactId: '' });
export const draftFromQuickLog = (l: QuickLog): QuickLogDraft => ({
  text: l.text, amount: l.amount?.amount.replace(/\.00$/, '') ?? '', currency: l.amount?.currency ?? 'ETB', contactId: l.contact?.id ?? '',
});

/** "1,200" → "1200"; '' stays ''; null when not a number. */
export function quickAmount(s: string) {
  const v = s.replace(/[,\s]/g, '');
  if (!v) return '';
  return /^\d{1,16}(\.\d{1,2})?$/.test(v) ? v : null;
}

export function QuickLogFields({ space, draft, onChange, idPrefix, autoFocus }: {
  space: string; draft: QuickLogDraft; onChange: (d: QuickLogDraft) => void; idPrefix: string; autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<QuickLogDraft>) => onChange({ ...draft, ...patch });
  // A business quick log may name its business's contacts or the owner's General ones; General, only General ones.
  const contacts = useContacts(space);
  const general = useContacts(space === GENERAL ? '' : GENERAL);
  const options = [...(contacts.data ?? []), ...(general.data ?? [])].filter((c) => !c.archivedAt || c.id === draft.contactId);
  return (
    <>
      <div>
        <Label htmlFor={`${idPrefix}-text`} className="mb-1 block">{t('quickLog.text')}</Label>
        <Textarea id={`${idPrefix}-text`} rows={4} value={draft.text} maxLength={4000} autoFocus={autoFocus}
          placeholder={t('quickLog.textPlaceholder')} onChange={(e) => set({ text: e.target.value })} />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Field id={`${idPrefix}-amount`} label={t('quickLog.amount')} value={draft.amount} inputMode="decimal"
          onChange={(e) => set({ amount: e.target.value })} />
        <SelectField id={`${idPrefix}-currency`} label={t('money.currency')} value={draft.currency}
          onChange={(e) => set({ currency: e.target.value })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      </div>
      {options.length > 0 && (
        <SelectField id={`${idPrefix}-contact`} label={t('quickLog.contact')} value={draft.contactId}
          onChange={(e) => set({ contactId: e.target.value })}
          options={[{ value: '', label: '—' }, ...options.map((c) => ({ value: c.id, label: c.name }))]} />
      )}
    </>
  );
}
