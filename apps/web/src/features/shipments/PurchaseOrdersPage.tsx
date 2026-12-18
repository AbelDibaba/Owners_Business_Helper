import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, PurchaseOrderListQuery } from '@obh/shared';
import { listPurchaseOrders } from '../../lib/api.ts';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { SelectField } from '../../components/ui.tsx';
import { formatMoney } from '../money/common.tsx';
import { dayLabel } from '../notes/common.tsx';
import { useTypeLabel } from '../contacts/common.tsx';
import { OrderStatusBadge, canAddShipments, usePipelineBusinesses, useSourcingTypes } from './common.tsx';

// Purchase orders of one business (API GET /businesses/{id}/purchase-orders; PRD EV step 1 "Sourcing").
export function PurchaseOrdersPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const businesses = usePipelineBusinesses(me);
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('business');
  const options = businesses.options;
  const businessId = asked && options.some((o) => o.value === asked)
    ? asked
    : options.some((o) => o.value === selected) ? selected! : options[0]?.value ?? '';
  const status = params.get('status') ?? 'open';
  const sourcing = useSourcingTypes(businessId);
  const sourcingLabel = useTypeLabel(sourcing.data);
  const query: PurchaseOrderListQuery = { status: status === 'all' ? undefined : status as PurchaseOrderListQuery['status'] };
  const orders = useQuery({
    queryKey: ['orders', businessId, query],
    queryFn: () => listPurchaseOrders(businessId, query).then((r) => r.data),
    enabled: !!businessId,
  });

  if (!businesses.loading && options.length === 0) {
    return (
      <section className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-[22px] leading-7 font-bold">{t('orders.title')}</h1>
        <p className="text-muted-foreground">{t('shipments.noBusiness')}</p>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('orders.title')}</h1>
        {businessId && canAddShipments(me, businessId) && (
          <Link to={`/purchase-orders/new?business=${businessId}`}
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('orders.new')}
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {options.length > 1 && (
          <SelectField id="orders-business" label={t('layout.business')} value={businessId}
            onChange={(e) => setParams({ business: e.target.value, status }, { replace: true })} options={options} />
        )}
        <SelectField id="orders-status" label={t('orders.statusLabel')} value={status}
          onChange={(e) => setParams({ business: businessId, status: e.target.value }, { replace: true })}
          options={['open', 'received', 'cancelled', 'all'].map((s) => ({ value: s, label: t(`orders.status.${s}`) }))} />
      </div>
      {orders.isPending && businessId && <p className="text-muted-foreground">{t('loading')}</p>}
      {orders.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {orders.isSuccess && orders.data.length === 0 && <p className="text-muted-foreground">{t('orders.empty')}</p>}
      {orders.isSuccess && orders.data.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('orders.list')}>
          {orders.data.map((o) => (
            <li key={o.id}>
              <Link to={`/businesses/${businessId}/purchase-orders/${o.id}`} className="flex min-h-16 flex-col gap-0.5 px-4 py-2">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{o.code}{o.supplier && ` · ${o.supplier.name}`}</span>
                  <OrderStatusBadge status={o.status} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {[o.orderDate && dayLabel(o.orderDate), o.sourcingType && sourcingLabel(o.sourcingType), formatMoney(o.total, o.currency),
                    o.shipment?.code].filter(Boolean).join(' · ')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
