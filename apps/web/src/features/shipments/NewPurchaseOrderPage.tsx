import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { ORDER_CURRENCIES, PAYMENT_METHODS, type MeResponse } from '@obh/shared';
import { ApiError, createPurchaseOrder } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { Input } from '../../components/ui/input.tsx';
import { formatMoney } from '../money/common.tsx';
import { addisToday } from '../notes/common.tsx';
import { useContacts, useTypeLabel } from '../contacts/common.tsx';
import { canAddShipments, suggestedPipeline, useModels, usePipelineBusinesses, usePipelines, useSourcingTypes } from './common.tsx';

type Line = { key: number; productId: string; quantity: string; unitPrice: string };
let nextKey = 1;
const newLine = (): Line => ({ key: nextKey++, productId: '', quantity: '', unitPrice: '' });

// A purchase order to a supplier or local assembler (API POST /businesses/{id}/purchase-orders;
// PRD EV step 1 "Sourcing"). Agreed on Day 17: "Track with" suggests "Import from China" for imports
// and "Local assembler" for local purchases; the person may pick another pipeline, or none.
export function NewPurchaseOrderPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const businesses = usePipelineBusinesses(me);
  const options = businesses.options.filter((o) => canAddShipments(me, o.value));
  const [chosen, setChosen] = useState<string | null>(null);
  const asked = params.get('business');
  const businessId = chosen ?? (asked && options.some((o) => o.value === asked) ? asked : options[0]?.value ?? '');
  const contacts = useContacts(businessId);
  const models = useModels(businessId);
  const pipelines = usePipelines(businessId);
  const sourcing = useSourcingTypes(businessId);
  const sourcingLabel = useTypeLabel(sourcing.data);

  const [supplierId, setSupplierId] = useState('');
  const [sourcingType, setSourcingType] = useState('import');
  const [orderDate, setOrderDate] = useState(addisToday());
  const [currency, setCurrency] = useState<(typeof ORDER_CURRENCIES)[number]>('ETB');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [trackWith, setTrackWith] = useState<string | null>(null);   // null = the suggestion
  const [error, setError] = useState('');
  const pipelineId = trackWith ?? suggestedPipeline(pipelines.data ?? [], sourcingType);

  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.productId || l.quantity);
  const total = filled.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);

  const save = useMutation({
    mutationFn: () => createPurchaseOrder(businessId, {
      supplierId: supplierId || null, sourcingType: sourcingType || null, orderDate: orderDate || null, currency,
      paymentMethod: (paymentMethod || null) as (typeof PAYMENT_METHODS)[number] | null,
      lines: filled.map((l) => ({ productId: l.productId, quantity: l.quantity, ...(l.unitPrice ? { unitPrice: l.unitPrice } : {}) })),
      pipelineId: pipelineId || null,
    }),
    onSuccess: (o) => {
      queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['shipments', businessId] });
      navigate(`/businesses/${businessId}/purchase-orders/${o.id}`);
    },
    onError: (err) => setError(err instanceof ApiError && err.status === 403 ? t('shipments.notAllowed')
      : err instanceof ApiError && err.status === 400 ? t('orders.invalid') : t('saveFailed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (filled.some((l) => !l.productId || !(Number(l.quantity) > 0))) return setError(t('orders.lineInvalid'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/purchase-orders?business=${businessId}`} className="text-sm text-link">← {t('orders.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('orders.newTitle')}</h1>
      </div>
      <Card className="flex flex-col gap-3">
        {options.length > 1 && (
          <SelectField id="po-business" label={t('layout.business')} value={businessId}
            onChange={(e) => { setChosen(e.target.value); setSupplierId(''); setLines([newLine()]); setTrackWith(null); }} options={options} />
        )}
        <SelectField id="po-supplier" label={t('orders.supplier')} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}
          options={[{ value: '', label: t('orders.noSupplier') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField id="po-sourcing" label={t('orders.sourcingType')} value={sourcingType}
            onChange={(e) => { setSourcingType(e.target.value); setTrackWith(null); }}
            options={(sourcing.data ?? []).map((o) => ({ value: o.value, label: sourcingLabel(o.value) }))} />
          <Field id="po-date" type="date" label={t('orders.orderDate')} value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          <SelectField id="po-currency" label={t('orders.currency')} value={currency}
            onChange={(e) => setCurrency(e.target.value as (typeof ORDER_CURRENCIES)[number])}
            options={ORDER_CURRENCIES.map((c) => ({ value: c, label: c }))} />
          <SelectField id="po-payment" label={t('orders.paymentMethod')} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}
            options={[{ value: '', label: t('orders.notSet') }, ...PAYMENT_METHODS.map((m) => ({ value: m, label: t(`orders.payment.${m}`) }))]} />
        </div>
      </Card>

      <Card>
        <h2 className="mb-2 text-lg font-semibold">{t('orders.lines')}</h2>
        <ol className="flex flex-col gap-3" aria-label={t('orders.lines')}>
          {lines.map((l, i) => (
            <li key={l.key} className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex items-center gap-2">
                <select aria-label={t('orders.modelOf', { n: i + 1 })} value={l.productId}
                  onChange={(e) => {
                    const model = models.data?.find((m) => m.id === e.target.value);
                    set(i, { productId: e.target.value, unitPrice: l.unitPrice || (currency === 'ETB' ? model?.defaultPrice ?? '' : '') });
                  }}
                  className="h-12 flex-1 rounded-[10px] border bg-background px-3">
                  <option value="">{t('orders.pickModel')}</option>
                  {models.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button type="button" className="rounded-md p-2 text-urgent hover:bg-urgent-tint" aria-label={t('orders.removeLine', { n: i + 1 })}
                  onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [newLine()])}>
                  <X className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input inputMode="decimal" aria-label={t('orders.quantityOf', { n: i + 1 })} placeholder={t('orders.quantity')} value={l.quantity}
                  onChange={(e) => set(i, { quantity: e.target.value.replace(/[^\d.]/g, '') })} />
                <Input inputMode="decimal" aria-label={t('orders.unitPriceOf', { n: i + 1 })} placeholder={t('orders.unitPrice', { currency })}
                  value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value.replace(/[^\d.]/g, '') })} />
              </div>
            </li>
          ))}
        </ol>
        {models.isSuccess && models.data.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{t('orders.noModels')}</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <SecondaryButton onClick={() => setLines([...lines, newLine()])}>{t('orders.addLine')}</SecondaryButton>
          <span className="font-semibold">{t('orders.total')}: {formatMoney(Math.round(total * 100) / 100, currency)}</span>
        </div>
      </Card>

      <Card>
        <SelectField id="po-track" label={t('orders.trackWith')} value={pipelineId} onChange={(e) => setTrackWith(e.target.value)}
          options={[{ value: '', label: t('orders.noPipeline') }, ...(pipelines.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
        <p className="mt-1 text-xs text-muted-foreground">{t('orders.trackWithHint')}</p>
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !businessId}>{save.isPending ? t('saving') : t('orders.create')}</Button>
    </form>
  );
}
