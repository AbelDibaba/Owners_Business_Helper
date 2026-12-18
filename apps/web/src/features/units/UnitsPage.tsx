import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { UNIT_STATUSES, type MeResponse, type UnitListQuery } from '@obh/shared';
import { listUnits } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Field, SelectField } from '../../components/ui.tsx';
import { useModels } from '../shipments/common.tsx';
import { UnitStatusBadge, canAddUnits, useLocations, usePlace, useUnitBusinesses, useUnitName } from './common.tsx';

// Tracked units (bajajs) of one business (API GET /businesses/{id}/units; PRD EV step 5, UNT-1).
// Filters by status, model and location, and finds a chassis, motor or battery number.
export function UnitsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const businesses = useUnitBusinesses(me);
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('business');
  const options = businesses.options;
  const businessId = asked && options.some((o) => o.value === asked)
    ? asked
    : options.some((o) => o.value === selected) ? selected! : options[0]?.value ?? '';
  const status = params.get('status') ?? 'in_stock';
  const productId = params.get('model') ?? '';
  const locationId = params.get('location') ?? '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const models = useModels(businessId);
  const locations = useLocations(businessId);
  const unitName = useUnitName();
  const place = usePlace();
  const query: UnitListQuery = {
    status: status === 'all' ? undefined : status as UnitListQuery['status'],
    productId: productId || undefined, locationId: locationId || undefined, q: params.get('q') || undefined,
    purchaseOrderId: params.get('order') || undefined, recordId: params.get('shipment') || undefined,
  };
  const units = useQuery({
    queryKey: ['units', businessId, query],
    queryFn: () => listUnits(businessId, query).then((r) => r.data),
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
        <h1 className="text-[22px] leading-7 font-bold">{t('units.title')}</h1>
        <p className="text-muted-foreground">{t('units.noBusiness')}</p>
      </section>
    );
  }

  const adder = businessId && canAddUnits(me, businessId);
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('units.title')}</h1>
        {adder && (
          <div className="flex gap-2">
            <Link to={`/units/bulk?business=${businessId}`}
              className="inline-flex h-11 items-center rounded-[10px] border px-4 font-semibold hover:bg-accent">
              {t('units.addMany')}
            </Link>
            <Link to={`/units/new?business=${businessId}`}
              className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
              {t('units.addOne')}
            </Link>
          </div>
        )}
      </div>
      {options.length > 1 && (
        <SelectField id="units-business" label={t('layout.business')} value={businessId}
          onChange={(e) => setParams({ business: e.target.value }, { replace: true })} options={options} />
      )}
      <form role="search" onSubmit={(e) => { e.preventDefault(); set('q', search.trim()); }}>
        <Field id="units-search" type="search" label={t('units.search')} hint={t('units.searchHint')} value={search}
          onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set('q', ''); }} />
      </form>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <SelectField id="units-status" label={t('units.statusLabel')} value={status} onChange={(e) => set('status', e.target.value)}
          options={[...UNIT_STATUSES, 'all'].map((s) => ({ value: s, label: t(`units.status.${s}`) }))} />
        <SelectField id="units-model" label={t('units.model')} value={productId} onChange={(e) => set('model', e.target.value)}
          options={[{ value: '', label: t('units.allModels') }, ...(models.data ?? []).map((m) => ({ value: m.id, label: m.name }))]} />
        <SelectField id="units-location" label={t('units.location')} value={locationId} onChange={(e) => set('location', e.target.value)}
          options={[{ value: '', label: t('units.allLocations') }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
      </div>
      {(query.purchaseOrderId || query.recordId) && (
        <p className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
          <span>{query.purchaseOrderId ? t('units.onlyOrder') : t('units.onlyShipment')}</span>
          <button type="button" className="font-semibold text-link" onClick={() => setParams({ business: businessId }, { replace: true })}>
            {t('units.showAll')}
          </button>
        </p>
      )}
      {units.isPending && businessId && <p className="text-muted-foreground">{t('loading')}</p>}
      {units.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {units.isSuccess && units.data.length === 0 && <p className="text-muted-foreground">{t('units.empty')}</p>}
      {units.isSuccess && units.data.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">{t('units.count', { count: units.data.length })}</p>
          <ul className="divide-y rounded-xl border bg-card" aria-label={t('units.list')}>
            {units.data.map((u) => (
              <li key={u.id}>
                <Link to={`/businesses/${businessId}/units/${u.id}`} className="flex min-h-16 flex-col gap-0.5 px-4 py-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium tabular-nums">{unitName(u)}</span>
                    <UnitStatusBadge status={u.status} />
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {[u.serialNo && u.product?.name, place(u), u.purchaseOrder?.code].filter(Boolean).join(' · ')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
