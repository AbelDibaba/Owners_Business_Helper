import { useBothDays } from '../../lib/dates.ts';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, ShipmentListQuery } from '@obh/shared';
import { listShipments } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { SelectField } from '../../components/ui.tsx';
import { dayLabel } from '../notes/common.tsx';
import { ShipmentStatusBadge, canAddShipments, shipmentName, usePipelineBusinesses, usePipelines } from './common.tsx';

// Shipments and other pipeline records of one business (API GET /businesses/{id}/records; PRD EV
// step 3, PIP-1). Filters by pipeline and status; the business is in the address (?business=…).
export function ShipmentsPage() {
  const { t } = useTranslation();
  const both = useBothDays();
  const me = useOutletContext<MeResponse>();
  const businesses = usePipelineBusinesses(me);
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('business');
  const options = businesses.options;
  const businessId = asked && options.some((o) => o.value === asked)
    ? asked
    : options.some((o) => o.value === selected) ? selected! : options[0]?.value ?? '';
  const pipelineId = params.get('pipeline') ?? '';
  const status = (params.get('status') ?? 'active') as NonNullable<ShipmentListQuery['status']> | 'all';
  const pipelines = usePipelines(businessId);
  const query: ShipmentListQuery = { pipelineId: pipelineId || undefined, status: status === 'all' ? undefined : status };
  const shipments = useQuery({
    queryKey: ['shipments', businessId, query],
    queryFn: () => listShipments(businessId, query).then((r) => r.data),
    enabled: !!businessId,
  });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set('business', businessId);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  if (!businesses.loading && options.length === 0) {
    return (
      <section className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-[22px] leading-7 font-bold">{t('shipments.title')}</h1>
        <p className="text-muted-foreground">{t('shipments.noBusiness')}</p>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('shipments.title')}</h1>
        {businessId && canAddShipments(me, businessId) && (
          <Link to={`/shipments/new?business=${businessId}`}
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('shipments.new')}
          </Link>
        )}
      </div>
      {options.length > 1 && (
        <SelectField id="shipments-business" label={t('layout.business')} value={businessId}
          onChange={(e) => setParams({ business: e.target.value }, { replace: true })} options={options} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <SelectField id="shipments-pipeline" label={t('shipments.pipeline')} value={pipelineId} onChange={(e) => set('pipeline', e.target.value)}
          options={[{ value: '', label: t('shipments.allPipelines') }, ...(pipelines.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
        <SelectField id="shipments-status" label={t('shipments.statusLabel')} value={status} onChange={(e) => set('status', e.target.value)}
          options={['active', 'done', 'cancelled', 'all'].map((s) => ({ value: s, label: t(`shipments.status.${s}`) }))} />
      </div>
      {shipments.isPending && businessId && <p className="text-muted-foreground">{t('loading')}</p>}
      {shipments.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {shipments.isSuccess && shipments.data.length === 0 && <p className="text-muted-foreground">{t('shipments.empty')}</p>}
      {shipments.isSuccess && shipments.data.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('shipments.list')}>
          {shipments.data.map((s) => (
            <li key={s.id}>
              <Link to={`/businesses/${businessId}/shipments/${s.id}`} className="flex min-h-16 flex-col gap-0.5 px-4 py-2">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{shipmentName(s)}</span>
                  <ShipmentStatusBadge status={s.status} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {s.pipeline.name} · {s.currentStage
                    ? t('shipments.atStage', { stage: s.currentStage.name, date: s.currentStageSince ? both(s.currentStageSince, { year: false }) : '' })
                    : t('shipments.noStageYet')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
