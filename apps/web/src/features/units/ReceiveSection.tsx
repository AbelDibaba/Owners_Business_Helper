import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, PurchaseOrder } from '@obh/shared';
import { ApiError, getModules, receiveOrder } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { Textarea } from '../../components/ui/input.tsx';
import { addisToday } from '../notes/common.tsx';
import { canEditShipments, useModels } from '../shipments/common.tsx';
import { canAddUnits, duplicateLines, parsePasted, useLocations } from './common.tsx';

// Receiving an order into stock, all at once or in parts (API POST
// /businesses/{id}/purchase-orders/{orderId}/receive; PRD EV step 5, principle 9). Agreed on Day 19:
// each bajaj becomes one unit in stock at the location; chassis, motor and battery numbers may be
// pasted now or filled in later; the order becomes "received" when everything has arrived and its
// shipment is marked done. Needs units.create and pipelines.edit.

type LineDraft = { productId: string; name: string; left: number; quantity: string; numbers: string };

export function ReceiveSection({ order, me }: { order: PurchaseOrder; me: MeResponse }) {
  const { t } = useTranslation();
  const businessId = order.businessId;
  const modules = useQuery({ queryKey: ['modules', businessId], queryFn: () => getModules(businessId) });
  const models = useModels(businessId);
  const unitsOn = modules.data?.find((m) => m.module === 'units')?.enabled ?? false;
  const may = canAddUnits(me, businessId) && canEditShipments(me, businessId);
  const [open, setOpen] = useState(false);
  if (order.status !== 'open' || !unitsOn || !may || order.lines.length === 0) return null;

  // Ordered and received per tracked model (an order may name a model on two lines).
  const tracked = new Set((models.data ?? []).filter((m) => m.tracking === 'unit').map((m) => m.id));
  const perModel = new Map<string, { name: string; ordered: number; received: number }>();
  for (const l of order.lines) {
    if (!tracked.has(l.product.id)) continue;
    const m = perModel.get(l.product.id) ?? { name: l.product.name ?? '', ordered: 0, received: l.received };
    perModel.set(l.product.id, { ...m, ordered: m.ordered + Number(l.quantity) });
  }
  const waiting = [...perModel.entries()].map(([productId, m]) => ({ productId, name: m.name, left: m.ordered - m.received }))
    .filter((m) => m.left > 0);
  if (waiting.length === 0) return null;

  return open
    ? <ReceiveForm order={order} waiting={waiting} onClose={() => setOpen(false)} />
    : (
      <Card className="flex items-center justify-between gap-3">
        <span>{t('receive.waiting', { count: waiting.reduce((n, w) => n + w.left, 0) })}</span>
        <Button onClick={() => setOpen(true)}>{t('receive.open')}</Button>
      </Card>
    );
}

function ReceiveForm({ order, waiting, onClose }: {
  order: PurchaseOrder; waiting: { productId: string; name: string; left: number }[]; onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const businessId = order.businessId;
  const locations = useLocations(businessId);
  const [locationId, setLocationId] = useState('');
  const [receivedOn, setReceivedOn] = useState(addisToday());
  const [lines, setLines] = useState<LineDraft[]>(() => waiting.map((w) => ({ ...w, quantity: String(w.left), numbers: '' })));
  const [error, setError] = useState('');
  const [taken, setTaken] = useState<Set<number>>(new Set());
  const setLine = (i: number, patch: Partial<LineDraft>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const chosen = lines.filter((l) => Number(l.quantity) > 0);
  const save = useMutation({
    mutationFn: () => receiveOrder(businessId, order.id, {
      locationId: locationId || null, receivedOn: receivedOn || null,
      lines: chosen.map((l) => ({ productId: l.productId, quantity: String(Number(l.quantity)), units: parsePasted(l.numbers) })),
    }),
    onSuccess: (res) => {
      queryClient.setQueryData(['order', order.id], res.order);
      for (const k of ['orders', 'units', 'unit-counts', 'shipments']) queryClient.invalidateQueries({ queryKey: [k] });
      queryClient.invalidateQueries({ queryKey: ['activity', 'purchase_order', order.id] });
      if (res.order.shipment) queryClient.invalidateQueries({ queryKey: ['shipment', res.order.shipment.id] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE') {
        setTaken(duplicateLines(err.details));
        setError(t('receive.chassisUsed'));
      } else if (err instanceof ApiError && err.details.rule === 'over_received') setError(t('receive.overReceived'));
      else if (err instanceof ApiError && err.status === 403) setError(t('receive.notAllowed'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (chosen.length === 0) return setError(t('receive.nothing'));
    for (const l of lines) {
      const q = Number(l.quantity);
      if (l.quantity && (!Number.isInteger(q) || q < 0 || q > l.left)) return setError(t('receive.quantityInvalid', { name: l.name, max: l.left }));
      if (parsePasted(l.numbers).length > q) return setError(t('receive.tooManyNumbers', { name: l.name }));
    }
    save.mutate();
  }

  // Lines named in a DUPLICATE answer count across the whole receipt.
  let offset = 0;
  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('receive.title')}>
        <h2 className="text-lg font-semibold">{t('receive.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('receive.hint')}</p>
        <div className="grid grid-cols-2 gap-2">
          <SelectField id="rc-location" label={t('units.location')} value={locationId} onChange={(e) => setLocationId(e.target.value)}
            options={[{ value: '', label: t('units.noLocation') }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
          <Field id="rc-date" type="date" label={t('receive.date')} value={receivedOn} max={addisToday()} onChange={(e) => setReceivedOn(e.target.value)} />
        </div>
        {lines.map((l, i) => {
          const count = parsePasted(l.numbers).length;
          const start = offset;
          offset += Number(l.quantity) > 0 ? count : 0;
          const bad = [...taken].filter((n) => n >= start && n < start + count).map((n) => n - start + 1);
          return (
            <fieldset key={l.productId} className="flex flex-col gap-2 rounded-lg border p-3">
              <legend className="px-1 font-medium">{l.name}</legend>
              <Field id={`rc-qty-${i}`} label={t('receive.quantity', { name: l.name, max: l.left })} inputMode="numeric" value={l.quantity}
                onChange={(e) => { setLine(i, { quantity: e.target.value }); setTaken(new Set()); }} />
              <label htmlFor={`rc-numbers-${i}`} className="block">
                <span className="mb-1 block text-sm font-medium">{t('receive.numbers', { name: l.name })}</span>
                <Textarea id={`rc-numbers-${i}`} rows={3} className="font-mono" spellCheck={false} value={l.numbers}
                  placeholder="LX1234, MT-001, BT-001" onChange={(e) => { setLine(i, { numbers: e.target.value }); setTaken(new Set()); }} />
                <span className="mt-1 block text-xs text-muted-foreground">{t('receive.numbersHint', { count, total: Number(l.quantity) || 0 })}</span>
              </label>
              {bad.length > 0 && <ErrorText>{t('receive.usedLines', { lines: bad.join(', ') })}</ErrorText>}
            </fieldset>
          );
        })}
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? t('saving') : t('receive.save', { count: chosen.reduce((n, l) => n + Number(l.quantity), 0) })}
          </Button>
          <SecondaryButton type="button" onClick={onClose}>{t('cancel')}</SecondaryButton>
        </div>
      </form>
    </Card>
  );
}
