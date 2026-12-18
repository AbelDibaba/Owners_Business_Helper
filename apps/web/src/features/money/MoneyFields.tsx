import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { MONEY_CHANNELS, type MoneyChannel, type MoneyDirection, type MoneyEntry } from '@obh/shared';
import { listLocations } from '../../lib/api.ts';
import { Field, SelectField } from '../../components/ui.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';
import { Label, Textarea } from '../../components/ui/input.tsx';
import { cn } from '../../lib/utils.ts';
import { CURRENCIES, formatMoney, useCategoryLabel, useMoneyCategories } from './common.tsx';
import { useContacts } from '../contacts/common.tsx';

// The fields of a money entry, for recording and correcting (PRD MNY-1; design "Money": in/out,
// ETB · USD · CNY, channel, category). Only direction and amount are required (PRD principle 9).

export type MoneyDraft = {
  direction: MoneyDirection;
  amount: string;
  currency: string;
  fxRate: string;
  channel: MoneyChannel | '';
  categoryId: string;
  locationId: string;
  /** Who paid or was paid (Day 13). */
  contactId: string;
  entryDate: string;
  description: string;
  referenceNo: string;
};

export const emptyMoneyDraft = (entryDate: string): MoneyDraft => ({
  direction: 'in', amount: '', currency: 'ETB', fxRate: '', channel: 'cash', categoryId: '', locationId: '', contactId: '', entryDate,
  description: '', referenceNo: '',
});

export const draftFromEntry = (e: MoneyEntry): MoneyDraft => ({
  direction: e.direction,
  amount: e.amount.amount.replace(/\.00$/, ''),
  currency: e.amount.currency,
  fxRate: e.fxRate ? String(Number(e.fxRate)) : '',
  channel: e.channel ?? '',
  categoryId: e.category?.id ?? '',
  locationId: e.location?.id ?? '',
  contactId: e.contactId ?? '',
  entryDate: e.entryDate,
  description: e.description ?? '',
  referenceNo: e.referenceNo ?? '',
});

/** "12,000" or "12000.50" → "12000.50"; null when not a positive amount. */
export function cleanAmount(s: string) {
  const v = s.replace(/[,\s]/g, '');
  return /^\d{1,16}(\.\d{1,2})?$/.test(v) && Number(v) > 0 ? v : null;
}
export function cleanRate(s: string) {
  const v = s.replace(/[,\s]/g, '');
  return /^\d{1,12}(\.\d{1,6})?$/.test(v) && Number(v) > 0 ? v : null;
}

/** Pill radio buttons (large tap targets) for a short list of choices. */
function Chips<T extends string>({ label, name, value, options, onChange }: {
  label: string; name: string; value: T | ''; options: Array<{ value: T; label: string }>; onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="cursor-pointer">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span className={cn(
              'inline-flex h-10 items-center rounded-full border px-4 text-sm font-semibold transition-colors',
              'peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50',
              value === o.value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
            )}>
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function MoneyFields({ businessId, draft, onChange, idPrefix }: {
  businessId: string; draft: MoneyDraft; onChange: (d: MoneyDraft) => void; idPrefix: string;
}) {
  const { t } = useTranslation();
  const categoryLabel = useCategoryLabel();
  const categories = useMoneyCategories(businessId, draft.direction);
  const locations = useQuery({ queryKey: ['locations', businessId], queryFn: () => listLocations(businessId), enabled: !!businessId });
  const contacts = useContacts(businessId);
  const set = <K extends keyof MoneyDraft>(k: K, v: MoneyDraft[K]) => onChange({ ...draft, [k]: v });
  const amount = cleanAmount(draft.amount);
  const rate = cleanRate(draft.fxRate);
  const foreign = draft.currency !== 'ETB';

  return (
    <>
      <Segmented
        label={t('money.direction')}
        value={draft.direction}
        onChange={(v) => onChange({ ...draft, direction: v, categoryId: '' })}
        options={[{ value: 'in', label: t('money.in') }, { value: 'out', label: t('money.out') }]}
      />
      <div>
        <Label htmlFor={`${idPrefix}-amount`} className="mb-1 block text-sm font-medium">{t('money.amount')}</Label>
        <div className="flex items-stretch gap-2">
          <input
            id={`${idPrefix}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={draft.amount}
            onChange={(e) => set('amount', e.target.value)}
            placeholder="0"
            className="h-14 min-w-0 flex-1 rounded-[10px] border border-input bg-card px-3 text-2xl font-semibold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <Segmented
            label={t('money.currency')}
            value={draft.currency as (typeof CURRENCIES)[number]}
            onChange={(v) => set('currency', v)}
            options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            className="w-44 self-center"
          />
        </div>
      </div>
      {foreign && (
        <Field
          id={`${idPrefix}-rate`}
          label={t('money.rate', { currency: draft.currency })}
          inputMode="decimal"
          value={draft.fxRate}
          onChange={(e) => set('fxRate', e.target.value)}
          hint={amount && rate ? t('money.inEtb', { amount: formatMoney(Math.round(Number(amount) * Number(rate) * 100) / 100) }) : undefined}
        />
      )}
      <Chips
        label={t('money.channel')}
        name={`${idPrefix}-channel`}
        value={draft.channel}
        onChange={(v) => set('channel', v)}
        options={MONEY_CHANNELS.map((c) => ({ value: c, label: t(`money.channels.${c}`) }))}
      />
      <SelectField
        id={`${idPrefix}-category`}
        label={t('money.category')}
        value={draft.categoryId}
        onChange={(e) => set('categoryId', e.target.value)}
        options={[{ value: '', label: '—' }, ...(categories.data ?? []).map((c) => ({ value: c.id, label: categoryLabel(c) }))]}
      />
      {(contacts.data?.length ?? 0) > 0 && (
        <SelectField
          id={`${idPrefix}-contact`}
          label={t(draft.direction === 'in' ? 'money.receivedFrom' : 'money.paidTo')}
          value={draft.contactId}
          onChange={(e) => set('contactId', e.target.value)}
          options={[{ value: '', label: '—' }, ...(contacts.data ?? [])
            .filter((c) => !c.archivedAt || c.id === draft.contactId)
            .map((c) => ({ value: c.id, label: c.company ? `${c.name} (${c.company})` : c.name }))]}
        />
      )}
      {(locations.data?.length ?? 0) > 0 && (
        <SelectField
          id={`${idPrefix}-location`}
          label={t('money.location')}
          value={draft.locationId}
          onChange={(e) => set('locationId', e.target.value)}
          options={[{ value: '', label: '—' }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]}
        />
      )}
      <Field id={`${idPrefix}-date`} label={t('money.date')} type="date" value={draft.entryDate} onChange={(e) => set('entryDate', e.target.value)} required />
      <label htmlFor={`${idPrefix}-note`} className="block">
        <span className="mb-1 block text-sm font-medium">{t('money.note')}</span>
        <Textarea id={`${idPrefix}-note`} rows={2} maxLength={1000} value={draft.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <Field id={`${idPrefix}-ref`} label={t('money.reference')} hint={t('money.referenceHint')} value={draft.referenceNo}
        onChange={(e) => set('referenceNo', e.target.value)} maxLength={80} />
    </>
  );
}
