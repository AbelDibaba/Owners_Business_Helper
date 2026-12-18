import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Circle } from 'lucide-react';
import type { MeResponse, RecordStageResponse, Shipment, StageEvent } from '@obh/shared';
import { ApiError, getShipment, listActivity, recordStage, updateShipment } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { History } from '../../components/History.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { addisToday, dayLabel } from '../notes/common.tsx';
import { useContacts } from '../contacts/common.tsx';
import { ShipmentStatusBadge, canEditShipments, shipmentName } from './common.tsx';

const ACTIVE: StageEvent['status'][] = ['recorded', 'pending_confirmation', 'confirmed'];

/** The stage the form suggests: the first one after the current stage that has no entry yet. */
function nextStage(s: Shipment, reached: Map<string, StageEvent>) {
  const open = s.stages.filter((x) => !x.archived && !reached.has(x.id));
  const current = s.stages.find((x) => x.id === s.currentStage?.id);
  return (current ? open.find((x) => x.sortOrder > current.sortOrder) : undefined) ?? open[0];
}

// One shipment (pipeline record): its stages with dates, "Record stage", files, notes and history
// (API GET /records/{id}, POST /records/{id}/stage-events; PRD EV step 3, PIP-1, CNF-1, CNF-2, ACT-1).
// Stages may be skipped or recorded late; a stage already recorded shows who did it (the confirm /
// correct / cancel screen comes on Day 18).
export function ShipmentPage() {
  const { t } = useTranslation();
  const { businessId = '', shipmentId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const shipment = useQuery({ queryKey: ['shipment', shipmentId], queryFn: () => getShipment(businessId, shipmentId) });
  const history = useQuery({
    queryKey: ['activity', 'pipeline_record', shipmentId],
    queryFn: () => listActivity(businessId, { recordType: 'pipeline_record', recordId: shipmentId }),
  });
  const contacts = useContacts(businessId);
  const [stageId, setStageId] = useState('');
  const [occurredOn, setOccurredOn] = useState(addisToday());
  const [toldBy, setToldBy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<RecordStageResponse | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['shipment', shipmentId] });
    queryClient.invalidateQueries({ queryKey: ['shipments', businessId] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'pipeline_record', shipmentId] });
  };
  const record = useMutation({
    mutationFn: (stage: string) => recordStage(businessId, shipmentId, {
      stageId: stage, occurredOn: occurredOn || null, note: note.trim() || null,
      source: toldBy ? { type: 'outside_by_phone', contactId: toldBy } : null,
    }),
    onSuccess: (res) => { setDone(res); setStageId(''); setNote(''); setToldBy(''); refresh(); },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'STAGE_ALREADY_RECORDED') {
        const e = err.details.existing as StageEvent;
        setError(t('shipments.alreadyRecorded', {
          stage: e.stageName, by: e.source.contact?.name ?? e.enteredBy?.name ?? t('escalations.someone'), date: e.occurredOn ? dayLabel(e.occurredOn) : '',
        }));
        refresh();
      } else if (err instanceof ApiError && err.status === 403) setError(t('shipments.notAllowed'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('shipments.moduleOff'));
      else setError(t('saveFailed'));
    },
  });
  const setStatus = useMutation({
    mutationFn: (x: { version: number; status: 'active' | 'cancelled' }) => updateShipment(businessId, shipmentId, x),
    onSuccess: (s) => { queryClient.setQueryData(['shipment', shipmentId], s); refresh(); },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') { refresh(); setError(t('conflict')); } else setError(t('saveFailed'));
    },
  });

  if (shipment.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (shipment.isError) {
    const missing = shipment.error instanceof ApiError && shipment.error.status === 404;
    return <p className="text-urgent">{missing ? t('shipments.notFound') : t('loadFailed')}</p>;
  }
  const s = shipment.data;
  const reached = new Map(s.events.filter((e) => ACTIVE.includes(e.status)).map((e) => [e.stageId, e]));
  const editor = canEditShipments(me, businessId);
  const chosen = stageId || nextStage(s, reached)?.id || '';

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setDone(null);
    if (!chosen) return setError(t('shipments.stageRequired'));
    record.mutate(chosen);
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/shipments?business=${businessId}`} className="text-sm text-link">← {t('shipments.title')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <ShipmentStatusBadge status={s.status} />
          {s.purchaseOrder && (
            <Link to={`/businesses/${businessId}/purchase-orders/${s.purchaseOrder.id}`} className="text-sm text-link underline">
              {t('shipments.fromOrder', { code: s.purchaseOrder.code ?? '' })}
            </Link>
          )}
        </div>
        <h1 className="text-[22px] leading-7 font-bold">{shipmentName(s)}</h1>
        <p className="text-sm text-muted-foreground">
          {s.pipeline.name}
          {s.contact && <> · {s.contact.name}</>}
        </p>
      </div>

      <Card>
        <h2 className="mb-2 text-lg font-semibold">{t('shipments.stages')}</h2>
        <ol className="flex flex-col" aria-label={t('shipments.stages')}>
          {s.stages.map((x) => {
            const e = reached.get(x.id);
            const current = s.currentStage?.id === x.id;
            return (
              <li key={x.id} className={`flex gap-3 border-l-2 py-2 pl-3 ${e ? 'border-primary' : 'border-muted'}`}
                aria-current={current ? 'step' : undefined}>
                {e ? <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" /> : <Circle aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
                <span className="flex flex-col">
                  <span className={current ? 'font-semibold' : e ? '' : 'text-muted-foreground'}>
                    {x.name}
                    {x.isOptional && <span className="text-xs text-muted-foreground"> ({t('pipelines.optionalShort')})</span>}
                    {current && <span className="ml-2 text-xs font-semibold text-link">{t('shipments.current')}</span>}
                  </span>
                  {e && (
                    <span className="text-sm text-muted-foreground">
                      {e.occurredOn && dayLabel(e.occurredOn)}
                      {' · '}{e.source.contact ? t('shipments.toldBy', { name: e.source.contact.name }) : e.enteredBy?.name}
                      {e.note && <span className="block whitespace-pre-wrap text-foreground">{e.note}</span>}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </Card>

      {editor && s.status !== 'cancelled' && (
        <Card>
          <form className="flex flex-col gap-3" onSubmit={submit} aria-label={t('shipments.recordStage')}>
            <h2 className="text-lg font-semibold">{t('shipments.recordStage')}</h2>
            <SelectField id="rs-stage" label={t('shipments.stage')} value={chosen} onChange={(e) => setStageId(e.target.value)}
              options={s.stages.filter((x) => !x.archived).map((x) => ({
                value: x.id, label: reached.has(x.id) ? `${x.name} (${t('shipments.recorded')})` : x.name,
              }))} />
            <div className="grid grid-cols-2 gap-3">
              <Field id="rs-date" type="date" label={t('shipments.date')} value={occurredOn} max={addisToday()} onChange={(e) => setOccurredOn(e.target.value)} />
              <SelectField id="rs-told" label={t('shipments.whoTold')} value={toldBy} onChange={(e) => setToldBy(e.target.value)}
                options={[{ value: '', label: t('shipments.myself') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
            </div>
            <label htmlFor="rs-note" className="block">
              <span className="mb-1 block text-sm font-medium">{t('shipments.note')}</span>
              <textarea id="rs-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-input px-3 py-3 text-base focus:border-ring focus:outline-none" />
            </label>
            <ErrorText>{error}</ErrorText>
            {done && (
              <p role="status" className="rounded-[10px] bg-accent px-3 py-2 text-sm">
                {t('shipments.saved', { stage: done.stageName })}
                {done.skippedStages.length > 0 && <> {t('shipments.skipped', { stages: done.skippedStages.map((x) => x.name).join(', ') })}</>}
              </p>
            )}
            <Button type="submit" disabled={record.isPending}>{record.isPending ? t('saving') : t('shipments.saveStage')}</Button>
          </form>
        </Card>
      )}
      {!(editor && s.status !== 'cancelled') && <ErrorText>{error}</ErrorText>}

      {editor && (
        <div className="flex flex-wrap gap-2">
          {s.status === 'cancelled' ? (
            <SecondaryButton disabled={setStatus.isPending} onClick={() => setStatus.mutate({ version: s.version, status: 'active' })}>
              {t('shipments.reopen')}
            </SecondaryButton>
          ) : (
            <SecondaryButton disabled={setStatus.isPending} className="border-urgent/40 text-urgent hover:bg-urgent-tint"
              onClick={async () => {
                if (await confirm({ title: t('shipments.cancelConfirm', { name: shipmentName(s) }), confirmLabel: t('shipments.cancel'), destructive: true })) {
                  setStatus.mutate({ version: s.version, status: 'cancelled' });
                }
              }}>
              {t('shipments.cancel')}
            </SecondaryButton>
          )}
        </div>
      )}

      <Attachments businessId={businessId} recordType="pipeline_record" recordId={shipmentId} />
      <NotesSection space={businessId} recordType="pipeline_record" recordId={shipmentId} />
      <History items={history.data} hideSummaryFor={['created']} />
    </section>
  );
}
