import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MeResponse, MoneyDirection } from '@obh/shared';
import { listMoneyEntries } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { Input } from '../../components/ui/input.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';
import {
  Amount, addisToday, canRecordMoney, formatMoney, moneyBusinesses, seesAllMoney, shiftDay, totalsOf, useCategoryLabel, useChannelLabel,
} from './common.tsx';

type Show = 'all' | MoneyDirection;

// One day's money for the business chosen in the switcher, or all of them (API GET
// /businesses/{id}/money-entries; PRD MNY-1, USR-2). Without money visibility a person sees only
// the entries they recorded, so their totals are their own (agreed on Day 11).
export function MoneyPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const categoryLabel = useCategoryLabel();
  const channelLabel = useChannelLabel();
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const today = addisToday();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day')! : today;
  const show: Show = (['in', 'out'] as const).find((d) => d === params.get('show')) ?? 'all';
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const all = moneyBusinesses(me);
  const businesses = all.some((m) => m.businessId === selected) ? all.filter((m) => m.businessId === selected) : all;
  const results = useQueries({
    queries: businesses.map((m) => ({
      queryKey: ['money', m.businessId, day],
      queryFn: () => listMoneyEntries(m.businessId, { from: day, to: day }),
    })),
  });
  const loading = results.some((r) => r.isPending);
  const failed = results.some((r) => r.isError);
  const entries = results
    .flatMap((r) => r.data ?? [])
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = show === 'all' ? entries : entries.filter((e) => e.direction === show);
  const totals = totalsOf(entries);
  const ownOnly = businesses.some((m) => !seesAllMoney(me, m.businessId));
  const name = (id: string) => me.memberships.find((m) => m.businessId === id)?.businessName ?? '';
  const dayLabel = day === today ? t('money.today')
    : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('money.title')}</h1>
        {businesses.some((m) => canRecordMoney(me, m.businessId)) && (
          <Link to="/money/new" className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('money.new')}
          </Link>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" aria-label={t('money.previousDay')} onClick={() => setParam('day', shiftDay(day, -1))}
          className="inline-flex size-11 items-center justify-center rounded-[10px] border bg-card hover:bg-accent">
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <label className="flex-1">
          <span className="sr-only">{t('money.day')}</span>
          <Input type="date" value={day} max={today} onChange={(e) => setParam('day', e.target.value || null)} />
        </label>
        <button type="button" aria-label={t('money.nextDay')} disabled={day >= today} onClick={() => setParam('day', shiftDay(day, 1))}
          className="inline-flex size-11 items-center justify-center rounded-[10px] border bg-card hover:bg-accent disabled:opacity-40">
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>

      <Card>
        <h2 className="text-sm font-semibold text-muted-foreground">
          {ownOnly ? t('money.yourTotals', { day: dayLabel }) : t('money.totals', { day: dayLabel })}
        </h2>
        <dl className="mt-2 grid grid-cols-3 gap-2" aria-label={t('money.totalsLabel')}>
          {([
            ['in', totals.in, 'text-done'],
            ['out', totals.out, ''],
            ['net', totals.in - totals.out, ''],
          ] as const).map(([k, v, cls]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{t(`money.${k}`)}</dt>
              <dd className={`text-lg font-bold tabular-nums ${cls}`}>{formatMoney(v)}</dd>
            </div>
          ))}
        </dl>
        {totals.byChannel.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 border-t pt-3 text-sm" aria-label={t('money.byChannel')}>
            {totals.byChannel.map((c) => (
              <li key={c.channel} className="flex justify-between gap-2">
                <span>{c.channel === 'none' ? t('money.noChannel') : channelLabel(c.channel)}</span>
                <span className="tabular-nums text-muted-foreground">
                  {c.in > 0 && <span className="text-done">+{formatMoney(c.in)}</span>}
                  {c.in > 0 && c.out > 0 && ' · '}
                  {c.out > 0 && <span>−{formatMoney(c.out)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {ownOnly && <p className="mt-2 text-xs text-muted-foreground">{t('money.ownOnlyHint')}</p>}
      </Card>

      <Segmented
        label={t('money.show')}
        value={show}
        onChange={(v) => setParam('show', v === 'all' ? null : v)}
        options={[{ value: 'all', label: t('money.all') }, { value: 'in', label: t('money.in') }, { value: 'out', label: t('money.out') }]}
      />

      {loading && <p className="text-muted-foreground">{t('loading')}</p>}
      {failed && <p className="text-urgent">{t('loadFailed')}</p>}
      {!loading && !failed && shown.length === 0 && <p className="text-muted-foreground">{t('money.empty')}</p>}
      <ul className="flex flex-col gap-2" aria-label={t('money.list')}>
        {shown.map((e) => (
          <li key={e.id}>
            <Link to={`/businesses/${e.businessId}/money/${e.id}`} className="block">
              <Card>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{categoryLabel(e.category) || t(`money.${e.direction}`)}</span>
                  <Amount entry={e} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {[channelLabel(e.channel), businesses.length > 1 && name(e.businessId), e.enteredBy?.name].filter(Boolean).join(' · ')}
                </p>
                {e.description && <p className="mt-1 text-sm">{e.description}</p>}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
