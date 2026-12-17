import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { ESCALATION_STATUSES, type Escalation, type MeResponse } from '@obh/shared';
import { listEscalations } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';
import { PriorityBadge, StatusBadge, formatMoney, shortDate } from './common.tsx';

// Escalations inbox across the user's businesses, or the one chosen in the switcher
// (API GET /businesses/{id}/escalations; PRD ESC-1, ESC-2; dashboard "waiting for me").
export function InboxPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const [status, setStatus] = useState<Escalation['status'] | ''>('open');
  const businesses = me.memberships.filter((m) => !selected || m.businessId === selected);

  const results = useQueries({
    queries: businesses.map((b) => ({
      queryKey: ['escalations', b.businessId, status],
      queryFn: () => listEscalations(b.businessId, { status: status || undefined, limit: 100 }),
    })),
  });
  const rank = { urgent: 0, high: 1, normal: 2 } as const;
  const items = results
    .flatMap((r, i) => (r.data?.data ?? []).map((e) => ({ e, businessName: businesses[i]!.businessName })))
    .sort((a, b) => rank[a.e.priority] - rank[b.e.priority] || b.e.createdAt.localeCompare(a.e.createdAt));
  const loading = results.some((r) => r.isPending);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('nav.inbox')}</h1>
        <Link to="/escalations/new" className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
          {t('escalations.raise')}
        </Link>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('escalations.filter')}>
        {(['open', ...ESCALATION_STATUSES.filter((s) => s !== 'open' && s !== 'closed'), ''] as const).map((s) => (
          <button
            key={s || 'all'}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={`rounded-full border px-3 py-1 text-sm ${status === s ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground'}`}
          >
            {s ? t(`escalations.statuses.${s}`) : t('escalations.all')}
          </button>
        ))}
      </div>
      {loading && <p className="text-muted-foreground">{t('loading')}</p>}
      {results.some((r) => r.isError) && <p className="text-urgent">{t('loadFailed')}</p>}
      {!loading && items.length === 0 && <Card>{t('escalations.none')}</Card>}
      <ul className="flex flex-col gap-2" aria-label={t('escalations.list')}>
        {items.map(({ e, businessName }) => (
          <li key={e.id}>
            <Link
              to={`/businesses/${e.businessId}/escalations/${e.id}`}
              className="block rounded-xl border border-border bg-card p-3 shadow-sm hover:border-primary"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">{e.code}</span>
                <PriorityBadge priority={e.priority} />
                {status === '' && <StatusBadge status={e.status} />}
                <span className="ml-auto text-xs text-muted-foreground">{shortDate(e.createdAt)}</span>
              </div>
              <p className="font-medium">{e.title}</p>
              <p className="text-sm text-muted-foreground">
                {[businessName, e.raisedBy?.name, e.amount && formatMoney(e.amount)].filter(Boolean).join(' · ')}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
