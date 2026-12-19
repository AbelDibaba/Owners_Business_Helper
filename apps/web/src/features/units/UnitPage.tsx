import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ORDER_CURRENCIES, type MeResponse, type Unit } from '@obh/shared';
import { ApiError, getUnit, listActivity, moveUnit, updateUnit } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { History } from '../../components/History.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { addisToday, dayLabel } from '../notes/common.tsx';
import { formatMoney } from '../money/common.tsx';
import { useContacts } from '../contacts/common.tsx';
import { useModels } from '../shipments/common.tsx';
import { MOVE_STATUSES, UnitStatusBadge, canEditUnits, useLocations, usePlace, useUnitName } from './common.tsx';

// One bajaj: model, chassis/motor/battery numbers, where it is, the order and shipment it came with,
// every move, files, notes and history (API GET/PATCH /businesses/{id}/units/{unitId}, POST …/move;
// PRD EV step 5, UNT-1, ACT-1). Agreed on Day 19: moving keeps the history; "sold" keeps the buyer,
// the date and an optional price, shown only to people who can see money (and whoever recorded it).
export function UnitPage() {
  const { t } = useTranslation();
  const { businessId = '', unitId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const unit = useQuery({ queryKey: ['unit', unitId], queryFn: () => getUnit(businessId, unitId) });
  const history = useQuery({
    queryKey: ['activity', 'unit', unitId],
    queryFn: () => listActivity(businessId, { recordType: 'unit', recordId: unitId }),
  });
  const unitName = useUnitName();
  const place = usePlace();

  if (unit.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (unit.isError) {
    const missing = unit.error instanceof ApiError && unit.error.status === 404;
    return <p className="text-urgent">{missing ? t('units.notFound') : t('loadFailed')}</p>;
  }
  const u = unit.data;
  const editor = canEditUnits(me, businessId) && !u.archivedAt;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/units?business=${businessId}`} className="text-sm text-link">← {t('units.title')}</Link>
        <div className="flex flex-wrap items-center gap-2"><UnitStatusBadge status={u.status} /></div>
        <h1 className="text-[22px] leading-7 font-bold tabular-nums">{unitName(u)}</h1>
        <p className="text-sm text-muted-foreground">{[u.serialNo && u.product?.name, place(u)].filter(Boolean).join(' · ')}</p>
      </div>

      <Details u={u} businessId={businessId} editor={editor} />
      {editor && <MoveForm u={u} businessId={businessId} />}
      <Moves u={u} />

      <Attachments businessId={businessId} recordType="unit" recordId={unitId} />
      <NotesSection space={businessId} recordType="unit" recordId={unitId} />
      <History follow={{ recordType: 'unit', recordId: unitId }} items={history.data} hideSummaryFor={['created', 'edited', 'moved', 'archived', 'restored']} />
    </section>
  );
}

function useSaved(businessId: string, unitId: string) {
  const queryClient = useQueryClient();
  return (u: Unit) => {
    queryClient.setQueryData(['unit', unitId], u);
    queryClient.invalidateQueries({ queryKey: ['units', businessId] });
    queryClient.invalidateQueries({ queryKey: ['unit-counts'] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'unit', unitId] });
  };
}

function Details({ u, businessId, editor }: { u: Unit; businessId: string; editor: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const saved = useSaved(businessId, u.id);
  const models = useModels(businessId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ productId: '', serialNo: '', motorNo: '', batteryNo: '' });
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (body: Parameters<typeof updateUnit>[2]) => updateUnit(businessId, u.id, body),
    onSuccess: (next) => { saved(next); setEditing(false); },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        queryClient.invalidateQueries({ queryKey: ['unit', u.id] });
        setError(t('conflict'));
      } else setError(err instanceof ApiError && err.code === 'DUPLICATE' ? t('units.chassisUsed') : t('saveFailed'));
    },
  });
  const open = () => {
    setDraft({ productId: u.product?.id ?? '', serialNo: u.serialNo ?? '', motorNo: u.motorNo ?? '', batteryNo: u.batteryNo ?? '' });
    setError('');
    setEditing(true);
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    save.mutate({
      version: u.version, productId: draft.productId || null,
      serialNo: draft.serialNo.trim() || null, motorNo: draft.motorNo.trim() || null, batteryNo: draft.batteryNo.trim() || null,
    });
  }

  if (editing) {
    return (
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('units.editTitle')}>
          <h2 className="text-lg font-semibold">{t('units.editTitle')}</h2>
          <SelectField id="ue-model" label={t('units.model')} value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })}
            options={[{ value: '', label: t('units.noModel') }, ...(models.data ?? []).filter((m) => m.tracking === 'unit').map((m) => ({ value: m.id, label: m.name }))]} />
          <Field id="ue-chassis" label={t('units.chassis')} value={draft.serialNo} maxLength={60} onChange={(e) => setDraft({ ...draft, serialNo: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Field id="ue-motor" label={t('units.motor')} value={draft.motorNo} maxLength={60} onChange={(e) => setDraft({ ...draft, motorNo: e.target.value })} />
            <Field id="ue-battery" label={t('units.battery')} value={draft.batteryNo} maxLength={60} onChange={(e) => setDraft({ ...draft, batteryNo: e.target.value })} />
          </div>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton type="button" onClick={() => setEditing(false)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      </Card>
    );
  }

  const row = (label: string, value: ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium tabular-nums">{value}</dd>
    </div>
  );
  return (
    <Card>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('units.details')}</h2>
        {editor && <SecondaryButton onClick={open}>{t('units.editNumbers')}</SecondaryButton>}
      </div>
      <dl className="divide-y text-sm">
        {row(t('units.model'), u.product?.name ?? t('units.notYet'))}
        {row(t('units.chassis'), u.serialNo ?? t('units.notYet'))}
        {row(t('units.motor'), u.motorNo ?? t('units.notYet'))}
        {row(t('units.battery'), u.batteryNo ?? t('units.notYet'))}
        {u.purchaseOrder && row(t('units.order'), <Link className="text-link underline" to={`/businesses/${businessId}/purchase-orders/${u.purchaseOrder.id}`}>{u.purchaseOrder.code}</Link>)}
        {u.shipment && row(t('units.shipment'), <Link className="text-link underline" to={`/businesses/${businessId}/shipments/${u.shipment.id}`}>{u.shipment.code}</Link>)}
        {u.landedCostEtb && row(t('units.landedCost'), formatMoney(u.landedCostEtb, 'ETB'))}
      </dl>
      <ErrorText>{error}</ErrorText>
      {editor && (
        <SecondaryButton className="mt-2 border-urgent/40 text-urgent hover:bg-urgent-tint" disabled={save.isPending}
          onClick={async () => {
            if (await confirm({ title: t('units.archiveConfirm'), description: t('units.archiveHint'), confirmLabel: t('units.archive'), destructive: true })) {
              save.mutate({ version: u.version, archived: true });
            }
          }}>
          {t('units.archive')}
        </SecondaryButton>
      )}
    </Card>
  );
}

function MoveForm({ u, businessId }: { u: Unit; businessId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const saved = useSaved(businessId, u.id);
  const locations = useLocations(businessId);
  const contacts = useContacts(businessId);
  const [status, setStatus] = useState<(typeof MOVE_STATUSES)[number]>(u.status === 'in_stock' ? 'at_dealer' : 'in_stock');
  const [locationId, setLocationId] = useState(u.location?.id ?? '');
  const [contactId, setContactId] = useState('');
  const [movedOn, setMovedOn] = useState(addisToday());
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<(typeof ORDER_CURRENCIES)[number]>('ETB');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const placed = status === 'in_stock' || status === 'returned';
  const withContact = status === 'at_dealer' || status === 'sold';
  const move = useMutation({
    mutationFn: () => moveUnit(businessId, u.id, {
      version: u.version, newStatus: status,
      toLocationId: placed ? locationId || null : undefined,
      toContactId: withContact ? contactId || null : null,
      movedOn: movedOn || null,
      price: status === 'sold' && price.trim() ? price.trim().replace(/,/g, '') : null,
      currency: status === 'sold' && price.trim() ? currency : undefined,
      note: note.trim() || null,
    }),
    onSuccess: (next) => { saved(next); setPrice(''); setNote(''); setContactId(''); },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        queryClient.invalidateQueries({ queryKey: ['unit', u.id] });
        setError(t('conflict'));
      } else setError(err instanceof ApiError && err.code === 'VALIDATION_ERROR' ? t('units.moveInvalid') : t('saveFailed'));
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (status === 'sold' && price.trim() && !/^\d{1,16}(\.\d{1,2})?$/.test(price.trim().replace(/,/g, ''))) return setError(t('units.priceInvalid'));
    move.mutate();
  }

  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('units.moveTitle')}>
        <h2 className="text-lg font-semibold">{t('units.moveTitle')}</h2>
        <SelectField id="um-status" label={t('units.newStatus')} value={status}
          onChange={(e) => setStatus(e.target.value as (typeof MOVE_STATUSES)[number])}
          options={MOVE_STATUSES.map((s) => ({ value: s, label: t(`units.moveTo.${s}`) }))} />
        {placed && (
          <SelectField id="um-location" label={t('units.location')} value={locationId} onChange={(e) => setLocationId(e.target.value)}
            options={[{ value: '', label: t('units.noLocation') }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
        )}
        {withContact && (
          <SelectField id="um-contact" label={status === 'sold' ? t('units.buyer') : t('units.dealer')} value={contactId}
            onChange={(e) => setContactId(e.target.value)}
            options={[{ value: '', label: t('units.notSet') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        )}
        {status === 'sold' && (
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <Field id="um-price" label={t('units.price')} hint={t('units.priceHint')} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            <SelectField id="um-currency" label={t('orders.currency')} value={currency}
              onChange={(e) => setCurrency(e.target.value as (typeof ORDER_CURRENCIES)[number])}
              options={ORDER_CURRENCIES.map((c) => ({ value: c, label: c }))} />
          </div>
        )}
        <Field id="um-date" type="date" label={t('units.movedOn')} value={movedOn} max={addisToday()} onChange={(e) => setMovedOn(e.target.value)} />
        <Field id="um-note" label={t('units.note')} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={move.isPending}>{move.isPending ? t('saving') : t(`units.moveButton.${status}`)}</Button>
      </form>
    </Card>
  );
}

function Moves({ u }: { u: Unit }) {
  const { t } = useTranslation();
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('units.moves')}</h2>
      <ol className="flex flex-col gap-2" aria-label={t('units.moves')}>
        {u.movements.map((m) => (
          <li key={m.id} className="text-sm">
            <span className="font-medium">{t(`units.status.${m.newStatus}`)}</span>
            {(m.toLocation || m.toContact) && <span> · {m.toContact?.name ?? m.toLocation?.name}</span>}
            {m.price && m.currency && <span className="tabular-nums"> · {formatMoney(m.price, m.currency)}</span>}
            <span className="block text-muted-foreground">
              {[dayLabel(m.movedOn), m.enteredBy?.name].filter(Boolean).join(' · ')}
            </span>
            {m.note && <span className="block whitespace-pre-wrap">{m.note}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
