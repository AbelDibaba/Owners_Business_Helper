import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  MONEY_CHANNELS, moneyCategoryListKey, type ListOption, type MeResponse, type MoneyChannel, type MoneyDirection, type MoneyEntry,
} from '@obh/shared';
import { listOptions } from '../../lib/api.ts';
import { cn } from '../../lib/utils.ts';

// Shared pieces of the money screens (API_Documentation.md §6 "Money entries", §13 "money";
// PRD MNY-1, USR-2; design/ui-redesign.md "Money": thousands separators, tabular figures).

export const CURRENCIES = ['ETB', 'USD', 'CNY'] as const;

const membership = (me: MeResponse, businessId: string) => me.memberships.find((m) => m.businessId === businessId);
const has = (me: MeResponse, businessId: string, permission: string) => {
  const m = membership(me, businessId);
  return !!m && (m.permissions.includes('*') || m.permissions.includes(permission));
};

/** May record money here (money visibility not needed, agreed on Day 11). The server checks again. */
export const canRecordMoney = (me: MeResponse, businessId: string) => has(me, businessId, 'money.create');
/** May correct or archive entries: money visibility and money.edit. */
export const canEditMoney = (me: MeResponse, businessId: string) =>
  !!membership(me, businessId)?.canSeeMoney && has(me, businessId, 'money.edit');
/** Sees every entry of the business (otherwise only their own). */
export const seesAllMoney = (me: MeResponse, businessId: string) => !!membership(me, businessId)?.canSeeMoney;
/** Businesses whose money page this person can open. */
export const moneyBusinesses = (me: MeResponse) =>
  me.memberships.filter((m) => m.canSeeMoney || has(me, m.businessId, 'money.view') || has(me, m.businessId, 'money.create'));

/** "12,000 ETB" (or "12,000.50 ETB"). */
export function formatMoney(amount: string | number, currency = 'ETB') {
  const n = typeof amount === 'number' ? amount : Number(amount);
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;
}

/** The category's name in the current language (English when no Amharic name is set). */
export function useCategoryLabel() {
  const { i18n } = useTranslation();
  return (c: Pick<ListOption, 'labelEn' | 'labelAm' | 'value'> | null) =>
    c ? (i18n.language === 'am' && c.labelAm) || c.labelEn || c.value : '';
}

export function useMoneyCategories(businessId: string, direction: MoneyDirection) {
  return useQuery({
    queryKey: ['lists', businessId, moneyCategoryListKey(direction)],
    queryFn: () => listOptions(businessId, moneyCategoryListKey(direction)),
    enabled: !!businessId,
  });
}

export function useChannelLabel() {
  const { t } = useTranslation();
  return (c: MoneyChannel | null) => (c ? t(`money.channels.${c}`) : '');
}

export type Totals = { in: number; out: number; byChannel: Array<{ channel: MoneyChannel | 'none'; in: number; out: number }> };

/** In, out and per channel, in ETB (foreign entries count at their saved rate). */
export function totalsOf(entries: MoneyEntry[]): Totals {
  const by = new Map<string, { in: number; out: number }>();
  let tin = 0;
  let tout = 0;
  for (const e of entries) {
    const v = Number(e.amountEtb);
    const key = e.channel ?? 'none';
    const row = by.get(key) ?? { in: 0, out: 0 };
    row[e.direction] += v;
    by.set(key, row);
    if (e.direction === 'in') tin += v;
    else tout += v;
  }
  const order = [...MONEY_CHANNELS, 'none'];
  return {
    in: tin,
    out: tout,
    byChannel: [...by].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([channel, v]) => ({ channel: channel as MoneyChannel, ...v })),
  };
}

/** "+12,000 ETB" in green for money in, "−3,500 ETB" for money out. */
export function Amount({ entry, className }: { entry: Pick<MoneyEntry, 'direction' | 'amount'>; className?: string }) {
  const sign = entry.direction === 'in' ? '+' : '−';
  return (
    <span className={cn('font-semibold tabular-nums', entry.direction === 'in' ? 'text-done' : 'text-foreground', className)}>
      {sign}{formatMoney(entry.amount.amount, entry.amount.currency)}
    </span>
  );
}

/** Today in Addis Ababa as YYYY-MM-DD (entries are dated by the Ethiopian day). */
export function addisToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
}

export function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
