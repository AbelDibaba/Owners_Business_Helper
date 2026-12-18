import { useBothDays } from '../../lib/dates.ts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { listShipments } from '../../lib/api.ts';
import { Card } from '../../components/ui.tsx';
import { dayLabel } from '../notes/common.tsx';
import { ShipmentStatusBadge, shipmentName } from './common.tsx';

// The home screen of an outside party, e.g. the clearing agent (agreed on Day 20): only the shipments
// the owner shared with them (API GET /businesses/{id}/records answers only granted records for them).
export function SharedShipments({ me }: { me: MeResponse }) {
  const { t } = useTranslation();
  const both = useBothDays();
  const lists = useQueries({
    queries: me.memberships.map((m) => ({
      queryKey: ['shipments', m.businessId, 'shared'],
      queryFn: () => listShipments(m.businessId).then((r) => r.data),
    })),
  });
  const rows = me.memberships.flatMap((m, i) => (lists[i]?.data ?? []).map((s) => ({ ...s, businessName: m.businessName })));
  const loading = lists.some((q) => q.isPending);
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-[22px] leading-7 font-bold">{t('access.sharedTitle')}</h1>
        <p className="text-muted-foreground">{t('today.greeting', { name: me.fullName ?? me.phone })}</p>
      </div>
      {loading && <p className="text-muted-foreground">{t('loading')}</p>}
      {!loading && rows.length === 0 && <Card>{t('access.nothingShared')}</Card>}
      {rows.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('access.sharedTitle')}>
          {rows.map((s) => (
            <li key={s.id}>
              <Link to={`/businesses/${s.businessId}/shipments/${s.id}`} className="flex min-h-16 flex-col gap-0.5 px-4 py-2">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{shipmentName(s)}</span>
                  <ShipmentStatusBadge status={s.status} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {[s.businessName, s.currentStage
                    ? t('shipments.atStage', { stage: s.currentStage.name, date: s.currentStageSince ? both(s.currentStageSince, { year: false }) : '' })
                    : t('shipments.noStageYet')].join(' · ')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
