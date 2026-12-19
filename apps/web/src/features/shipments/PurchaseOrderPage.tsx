import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { ApiError, getPurchaseOrder, listActivity, updatePurchaseOrder } from '../../lib/api.ts';
import { Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { History } from '../../components/History.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { formatMoney } from '../money/common.tsx';
import { dayLabel } from '../notes/common.tsx';
import { useTypeLabel } from '../contacts/common.tsx';
import { OrderStatusBadge, canEditShipments, useSourcingTypes } from './common.tsx';
import { ReceiveSection } from '../units/ReceiveSection.tsx';

// One purchase order: supplier, sourcing, lines and total, the shipment it started, files, notes and
// history (API GET/PATCH /businesses/{id}/purchase-orders/{orderId}; PRD EV step 1). Day 19: receiving
// the goods into stock, in parts or all at once, and how many of each line have arrived.
export function PurchaseOrderPage() {
  const { t } = useTranslation();
  const { businessId = '', orderId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const order = useQuery({ queryKey: ['order', orderId], queryFn: () => getPurchaseOrder(businessId, orderId) });
  const history = useQuery({
    queryKey: ['activity', 'purchase_order', orderId],
    queryFn: () => listActivity(businessId, { recordType: 'purchase_order', recordId: orderId }),
  });
  const sourcing = useSourcingTypes(businessId);
  const sourcingLabel = useTypeLabel(sourcing.data);
  const [error, setError] = useState('');
  const setStatus = useMutation({
    mutationFn: (x: { version: number; status: 'open' | 'cancelled' }) => updatePurchaseOrder(businessId, orderId, x),
    onSuccess: (o) => {
      queryClient.setQueryData(['order', orderId], o);
      queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['activity', 'purchase_order', orderId] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        queryClient.invalidateQueries({ queryKey: ['order', orderId] });
        setError(t('conflict'));
      } else setError(t('saveFailed'));
    },
  });

  if (order.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (order.isError) {
    const missing = order.error instanceof ApiError && order.error.status === 404;
    return <p className="text-urgent">{missing ? t('orders.notFound') : t('loadFailed')}</p>;
  }
  const o = order.data;
  const editor = canEditShipments(me, businessId);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/purchase-orders?business=${businessId}`} className="text-sm text-link">← {t('orders.title')}</Link>
        <div className="flex flex-wrap items-center gap-2"><OrderStatusBadge status={o.status} /></div>
        <h1 className="text-[22px] leading-7 font-bold">{o.code}{o.supplier && ` · ${o.supplier.name}`}</h1>
        <p className="text-sm text-muted-foreground">
          {[o.orderDate && dayLabel(o.orderDate), o.sourcingType && sourcingLabel(o.sourcingType),
            o.paymentMethod && t(`orders.payment.${o.paymentMethod}`)].filter(Boolean).join(' · ')}
        </p>
      </div>

      <Card>
        <h2 className="mb-2 text-lg font-semibold">{t('orders.lines')}</h2>
        {o.lines.length === 0 ? <p className="text-muted-foreground">{t('orders.noLines')}</p> : (
          <ul className="divide-y" aria-label={t('orders.lines')}>
            {o.lines.map((l) => (
              <li key={l.id} className="flex items-baseline justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{l.product.name}</span>
                  <span className="block text-sm text-muted-foreground">{l.quantity} × {formatMoney(l.unitPrice, o.currency)}</span>
                  {l.received > 0 && <span className="block text-sm text-done">{t('receive.receivedOf', { count: l.received, total: l.quantity })}</span>}
                </span>
                <span>{formatMoney(l.lineTotal, o.currency)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 flex justify-between border-t pt-2 font-semibold">
          <span>{t('orders.total')}</span><span>{formatMoney(o.total, o.currency)}</span>
        </p>
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">{t('orders.shipment')}</h2>
        {o.shipment ? (
          <Link to={`/businesses/${businessId}/shipments/${o.shipment.id}`} className="text-link underline">
            {o.shipment.code}{o.shipment.currentStage ? ` · ${o.shipment.currentStage}` : ` · ${t('shipments.noStageYet')}`}
          </Link>
        ) : <p className="text-muted-foreground">{t('orders.noShipment')}</p>}
      </Card>

      <ReceiveSection order={o} me={me} />
      {o.lines.some((l) => l.received > 0) && (
        <Link to={`/units?business=${businessId}&status=all&order=${o.id}`} className="text-link underline">{t('receive.seeUnits')}</Link>
      )}

      <ErrorText>{error}</ErrorText>
      {editor && o.status !== 'received' && (
        <div className="flex flex-wrap gap-2">
          {o.status === 'cancelled' ? (
            <SecondaryButton disabled={setStatus.isPending} onClick={() => { setError(''); setStatus.mutate({ version: o.version, status: 'open' }); }}>
              {t('orders.reopen')}
            </SecondaryButton>
          ) : (
            <SecondaryButton disabled={setStatus.isPending} className="border-urgent/40 text-urgent hover:bg-urgent-tint"
              onClick={async () => {
                setError('');
                if (await confirm({ title: t('orders.cancelConfirm', { code: o.code ?? '' }), confirmLabel: t('orders.cancel'), destructive: true })) {
                  setStatus.mutate({ version: o.version, status: 'cancelled' });
                }
              }}>
              {t('orders.cancel')}
            </SecondaryButton>
          )}
        </div>
      )}

      <Attachments businessId={businessId} recordType="purchase_order" recordId={orderId} />
      <NotesSection space={businessId} recordType="purchase_order" recordId={orderId} />
      <History follow={{ recordType: 'purchase_order', recordId: orderId }} items={history.data} hideSummaryFor={['created', 'received', 'partly_received']} />
    </section>
  );
}
