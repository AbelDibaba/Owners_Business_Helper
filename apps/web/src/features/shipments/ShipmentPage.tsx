import { useBothDays } from '../../lib/dates.ts';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Circle } from 'lucide-react';
import type { MeResponse, RecordStageResponse, Shipment, StageEvent } from '@obh/shared';
import {
  ApiError, cancelStage, changePipeline, confirmStage, correctStage, getShipment, listActivity, recordStage, updateShipment,
} from '../../lib/api.ts';
import { useLiveRecord } from '../../lib/live.ts';
import { Button, Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { History } from '../../components/History.tsx';
import { ConflictCompare } from '../../components/ConflictCompare.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { addisToday, dayLabel } from '../notes/common.tsx';
import { useContacts } from '../contacts/common.tsx';
import { isOutsideIn, ownsBusiness } from '../businesses/common.ts';
import { AccessSection } from './AccessSection.tsx';
import { ShipmentStatusBadge, canEditShipments, shipmentName, usePipelines } from './common.tsx';

const ACTIVE: StageEvent['status'][] = ['recorded', 'pending_confirmation', 'confirmed'];

/** What the person typed for a stage: kept when the stage turns out to be recorded already. */
type Entry = { occurredOn: string; toldBy: string; note: string };
const blankEntry = (): Entry => ({ occurredOn: addisToday(), toldBy: '', note: '' });
const entryBody = (e: Entry) => ({
  occurredOn: e.occurredOn || null, note: e.note.trim() || null,
  source: e.toldBy ? { type: 'outside_by_phone' as const, contactId: e.toldBy } : null,
});

/** The stage the form suggests: the first one after the current stage that has no entry yet. */
function nextStage(s: Shipment, reached: Map<string, StageEvent>) {
  const open = s.stages.filter((x) => !x.archived && !reached.has(x.id));
  const current = s.stages.find((x) => x.id === s.currentStage?.id);
  return (current ? open.find((x) => x.sortOrder > current.sortOrder) : undefined) ?? open[0];
}

/** Date, who told us, note: the fields of a stage entry (record or correct). */
function EntryFields({ value, onChange, contacts, idPrefix }: {
  value: Entry; onChange: (e: Entry) => void; contacts: Array<{ id: string; name: string }>; idPrefix: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${idPrefix}-date`} type="date" label={t('shipments.date')} value={value.occurredOn} max={addisToday()}
          onChange={(e) => onChange({ ...value, occurredOn: e.target.value })} />
        <SelectField id={`${idPrefix}-told`} label={t('shipments.whoTold')} value={value.toldBy} onChange={(e) => onChange({ ...value, toldBy: e.target.value })}
          options={[{ value: '', label: t('shipments.myself') }, ...contacts.map((c) => ({ value: c.id, label: c.name }))]} />
      </div>
      <label htmlFor={`${idPrefix}-note`} className="block">
        <span className="mb-1 block text-sm font-medium">{t('shipments.note')}</span>
        <textarea id={`${idPrefix}-note`} rows={2} maxLength={2000} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })}
          className="w-full rounded-lg border border-input px-3 py-3 text-base focus:border-ring focus:outline-none" />
      </label>
    </>
  );
}

// One shipment (pipeline record): stages with dates, "Record stage", the conflict screen, files, notes
// and history (API GET /records/{id}, POST /stage-events, /confirm, /correct, /cancel, /change-pipeline;
// PRD EV step 3, PIP-1, CNF-1 to CNF-4, ACT-1, ACT-2). Agreed on Day 18: a stage already recorded shows
// the existing entry with Confirm it / Correct it with mine / Cancel; others see "X is updating this
// shipment now" while someone fills a form; a save elsewhere reloads the page.
export function ShipmentPage() {
  const { t } = useTranslation();
  const both = useBothDays();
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
  const pipelines = usePipelines(businessId);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['shipment', shipmentId] });
    queryClient.invalidateQueries({ queryKey: ['shipments', businessId] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'pipeline_record', shipmentId] });
  };
  const live = useLiveRecord(`pipeline_record:${shipmentId}`, me.id, refresh);

  const [stageId, setStageId] = useState('');
  const [entry, setEntry] = useState<Entry>(blankEntry());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [skipped, setSkipped] = useState<RecordStageResponse | null>(null);
  const [clash, setClash] = useState<{ existing: StageEvent; mine: Entry } | null>(null);
  const [correcting, setCorrecting] = useState<{ eventId: string; value: Entry } | null>(null);
  const [details, setDetails] = useState<{ version: number; title: string; contactId: string } | null>(null);
  const [detailsClash, setDetailsClash] = useState<Shipment | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);

  const done = (text: string) => {
    setError('');
    setMessage(text);
    setClash(null);
    setCorrecting(null);
    setEntry(blankEntry());
    setStageId('');
    live.updating(false);
    refresh();
  };
  const failed = (err: Error) => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') { refresh(); setError(t('shipments.entryChanged')); }
    else if (err instanceof ApiError && err.status === 403) setError(t('shipments.notAllowed'));
    else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('shipments.moduleOff'));
    else setError(t('saveFailed'));
  };

  const record = useMutation({
    mutationFn: (x: { stage: string; value: Entry }) => recordStage(businessId, shipmentId, { stageId: x.stage, ...entryBody(x.value) }),
    onSuccess: (res) => { setSkipped(res); done(t('shipments.saved', { stage: res.stageName })); },
    onError: (err, x) => {
      if (err instanceof ApiError && err.code === 'STAGE_ALREADY_RECORDED') {
        // First save wins (CNF-2): show the entry already there, and let the person choose.
        setClash({ existing: err.details.existing as StageEvent, mine: x.value });
        refresh();
      } else failed(err);
    },
  });
  const confirmIt = useMutation({
    mutationFn: (eventId: string) => confirmStage(businessId, shipmentId, eventId),
    onSuccess: () => done(t('shipments.confirmed')), onError: failed,
  });
  const correctIt = useMutation({
    mutationFn: (x: { eventId: string; value: Entry }) => correctStage(businessId, shipmentId, x.eventId, entryBody(x.value)),
    onSuccess: () => done(t('shipments.corrected')), onError: failed,
  });
  const cancelIt = useMutation({
    mutationFn: (eventId: string) => cancelStage(businessId, shipmentId, eventId),
    onSuccess: () => done(t('shipments.entryCancelled')), onError: failed,
  });
  const setStatus = useMutation({
    mutationFn: (x: { version: number; status: 'active' | 'cancelled' }) => updateShipment(businessId, shipmentId, x),
    onSuccess: (s) => { queryClient.setQueryData(['shipment', shipmentId], s); refresh(); },
    onError: failed,
  });
  const saveDetails = useMutation({
    mutationFn: (x: { version: number; title: string; contactId: string }) =>
      updateShipment(businessId, shipmentId, { version: x.version, title: x.title.trim() || null, contactId: x.contactId || null }),
    onSuccess: (s) => {
      queryClient.setQueryData(['shipment', shipmentId], s);
      setDetails(null);
      setDetailsClash(null);
      live.updating(false);
      refresh();
    },
    onError: (err) => {
      // Someone saved after this person opened the form (CNF-3): show both versions side by side.
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') setDetailsClash(err.details.current as Shipment);
      else failed(err);
    },
  });
  const move = useMutation({
    mutationFn: (x: { version: number; pipelineId: string }) => changePipeline(businessId, shipmentId, x),
    onSuccess: (s) => { queryClient.setQueryData(['shipment', shipmentId], s); setMoveTo(null); refresh(); },
    onError: failed,
  });

  if (shipment.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (shipment.isError) {
    const missing = shipment.error instanceof ApiError && shipment.error.status === 404;
    return <p className="text-urgent">{missing ? t('shipments.notFound') : t('loadFailed')}</p>;
  }
  const s = shipment.data;
  const reached = new Map(s.events.filter((e) => ACTIVE.includes(e.status) && s.stages.some((x) => x.id === e.stageId)).map((e) => [e.stageId, e]));
  const earlier = s.events.filter((e) => !reached.has(e.stageId) || reached.get(e.stageId)!.id !== e.id);
  const editor = canEditShipments(me, businessId);
  const owner = ownsBusiness(me, businessId);
  // An outside party with access (e.g. the clearing agent) records stages and adds files, nothing else (Day 20).
  const outside = isOutsideIn(me, businessId);
  const recorder = editor || outside;
  const mayChange = (e: StageEvent) => owner || e.enteredBy?.id === me.id;
  const chosen = stageId || nextStage(s, reached)?.id || '';
  const busy = record.isPending || confirmIt.isPending || correctIt.isPending || cancelIt.isPending;
  const who = (e: StageEvent) => e.source.contact?.name ?? e.enteredBy?.name ?? t('escalations.someone');
  const contactName = (id: string | null | undefined) => contacts.data?.find((c) => c.id === id)?.name ?? '';

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setSkipped(null);
    if (!chosen) return setError(t('shipments.stageRequired'));
    record.mutate({ stage: chosen, value: entry });
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={outside ? '/' : `/shipments?business=${businessId}`} className="text-sm text-link">← {outside ? t('access.sharedTitle') : t('shipments.title')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <ShipmentStatusBadge status={s.status} />
          {s.purchaseOrder && !outside && (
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

      {live.others.length > 0 && (
        <p role="status" aria-label={t('shipments.liveLabel')} className="flex items-center gap-2 rounded-[10px] bg-high-tint px-3 py-2 text-sm font-medium text-high">
          <span aria-hidden className="size-2 animate-pulse rounded-full bg-high" />
          {t('shipments.updatingNow', { names: live.others.map((p) => p.name ?? t('escalations.someone')).join(', '), count: live.others.length })}
        </p>
      )}

      {details ? (
        <Card>
          <form className="flex flex-col gap-3" aria-label={t('shipments.editDetails')}
            onInput={() => live.updating(true)}
            onSubmit={(e) => { e.preventDefault(); setError(''); saveDetails.mutate(details); }}>
            <h2 className="text-lg font-semibold">{t('shipments.editDetails')}</h2>
            <Field id="sd-title" label={t('shipments.titleLabel')} value={details.title} maxLength={200}
              onChange={(e) => setDetails({ ...details, title: e.target.value })} />
            <SelectField id="sd-contact" label={t('shipments.contact')} value={details.contactId} onChange={(e) => setDetails({ ...details, contactId: e.target.value })}
              options={[{ value: '', label: t('shipments.noContact') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
            {detailsClash ? (
              <ConflictCompare
                busy={saveDetails.isPending}
                rows={[
                  { label: t('shipments.titleLabel'), theirs: detailsClash.title ?? '', mine: details.title.trim() },
                  { label: t('shipments.contact'), theirs: detailsClash.contact?.name ?? '', mine: contactName(details.contactId) },
                ]}
                onKeepTheirs={() => {
                  queryClient.setQueryData(['shipment', shipmentId], detailsClash);
                  setDetails(null);
                  setDetailsClash(null);
                  live.updating(false);
                }}
                onUseMine={() => saveDetails.mutate({ ...details, version: detailsClash.version })}
              />
            ) : (
              <div className="flex gap-2">
                <Button type="submit" className="sm:w-auto" disabled={saveDetails.isPending}>{saveDetails.isPending ? t('saving') : t('save')}</Button>
                <SecondaryButton onClick={() => { setDetails(null); live.updating(false); }}>{t('cancel')}</SecondaryButton>
              </div>
            )}
          </form>
        </Card>
      ) : null}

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
                <span className="flex flex-1 flex-col">
                  <span className={current ? 'font-semibold' : e ? '' : 'text-muted-foreground'}>
                    {x.name}
                    {x.isOptional && <span className="text-xs text-muted-foreground"> ({t('pipelines.optionalShort')})</span>}
                    {current && <span className="ml-2 text-xs font-semibold text-link">{t('shipments.current')}</span>}
                  </span>
                  {e && (
                    <span className="text-sm text-muted-foreground">
                      {e.occurredOn && both(e.occurredOn)}
                      {' · '}{e.source.contact ? t('shipments.toldBy', { name: e.source.contact.name }) : e.enteredBy?.name}
                      {e.confirmedBy && <> · {t('shipments.confirmedBy', { name: e.confirmedBy.name ?? '' })}</>}
                      {e.note && <span className="block whitespace-pre-wrap text-foreground">{e.note}</span>}
                    </span>
                  )}
                  {e && recorder && s.status !== 'cancelled' && correcting?.eventId !== e.id && (
                    <span className="mt-1 flex flex-wrap gap-2">
                      {e.enteredBy?.id !== me.id && e.status !== 'confirmed' && (
                        <SecondaryButton className="h-9" disabled={busy} aria-label={t('shipments.confirmNamed', { stage: x.name })}
                          onClick={() => confirmIt.mutate(e.id)}>
                          {t('shipments.confirm')}
                        </SecondaryButton>
                      )}
                      {mayChange(e) && (
                        <SecondaryButton className="h-9" disabled={busy} aria-label={t('shipments.correctNamed', { stage: x.name })}
                          onClick={() => {
                            setError('');
                            setCorrecting({ eventId: e.id, value: { occurredOn: e.occurredOn ?? addisToday(), toldBy: e.source.contact?.id ?? '', note: e.note ?? '' } });
                          }}>
                          {t('shipments.correct')}
                        </SecondaryButton>
                      )}
                      {mayChange(e) && (
                        <SecondaryButton className="h-9 text-urgent" disabled={busy} aria-label={t('shipments.cancelEntryNamed', { stage: x.name })}
                          onClick={async () => {
                            if (await confirm({ title: t('shipments.cancelEntryConfirm', { stage: x.name }), confirmLabel: t('shipments.cancelEntry'), destructive: true })) {
                              cancelIt.mutate(e.id);
                            }
                          }}>
                          {t('shipments.cancelEntry')}
                        </SecondaryButton>
                      )}
                    </span>
                  )}
                  {e && correcting?.eventId === e.id && (
                    <form className="mt-2 flex flex-col gap-3 rounded-xl border p-3" aria-label={t('shipments.correctNamed', { stage: x.name })}
                      onInput={() => live.updating(true)}
                      onSubmit={(ev) => { ev.preventDefault(); correctIt.mutate(correcting); }}>
                      <EntryFields value={correcting.value} onChange={(value) => setCorrecting({ ...correcting, value })}
                        contacts={contacts.data ?? []} idPrefix="ce" />
                      <div className="flex gap-2">
                        <Button type="submit" className="sm:w-auto" disabled={busy}>{t('shipments.saveCorrection')}</Button>
                        <SecondaryButton onClick={() => { setCorrecting(null); live.updating(false); }}>{t('cancel')}</SecondaryButton>
                      </div>
                    </form>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        {earlier.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium">{t('shipments.earlierEntries', { count: earlier.length })}</summary>
            <ul className="mt-2 flex flex-col gap-1" aria-label={t('shipments.earlierEntriesLabel')}>
              {earlier.map((e) => (
                <li key={e.id} className="text-muted-foreground">
                  <span className="text-foreground">{e.stageName}</span>
                  {e.occurredOn && <> · {both(e.occurredOn)}</>} · {who(e)} · {t(`shipments.entryStatus.${e.status}`)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      {clash && (
        <section role="alertdialog" aria-labelledby="clash-title" className="flex flex-col gap-3 rounded-xl border border-high/40 bg-high-tint p-3">
          <h2 id="clash-title" className="font-semibold">{t('shipments.clashTitle', { stage: clash.existing.stageName })}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="font-medium">{t('shipments.clashTheirs')}</dt>
            <dd>
              {clash.existing.occurredOn && dayLabel(clash.existing.occurredOn)} · {who(clash.existing)}
              {clash.existing.source.contact && clash.existing.enteredBy?.name && <> ({t('shipments.enteredBy', { name: clash.existing.enteredBy.name })})</>}
              {clash.existing.note && <span className="block whitespace-pre-wrap">{clash.existing.note}</span>}
            </dd>
            <dt className="font-medium">{t('shipments.clashMine')}</dt>
            <dd>
              {clash.mine.occurredOn && dayLabel(clash.mine.occurredOn)} · {clash.mine.toldBy ? contactName(clash.mine.toldBy) : me.fullName}
              {clash.mine.note.trim() && <span className="block whitespace-pre-wrap">{clash.mine.note.trim()}</span>}
            </dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            {clash.existing.enteredBy?.id !== me.id && clash.existing.status !== 'confirmed' && (
              <Button className="sm:w-auto" disabled={busy} onClick={() => confirmIt.mutate(clash.existing.id)}>{t('shipments.confirmIt')}</Button>
            )}
            {mayChange(clash.existing) && (
              <SecondaryButton disabled={busy} onClick={() => correctIt.mutate({ eventId: clash.existing.id, value: clash.mine })}>
                {t('shipments.correctWithMine')}
              </SecondaryButton>
            )}
            <SecondaryButton disabled={busy} onClick={() => { setClash(null); setEntry(blankEntry()); live.updating(false); }}>
              {t('shipments.keepIt')}
            </SecondaryButton>
          </div>
        </section>
      )}

      {recorder && s.status !== 'cancelled' && !clash && (
        <Card>
          <form className="flex flex-col gap-3" onSubmit={submit} onInput={() => live.updating(true)} aria-label={t('shipments.recordStage')}>
            <h2 className="text-lg font-semibold">{t('shipments.recordStage')}</h2>
            <SelectField id="rs-stage" label={t('shipments.stage')} value={chosen} onChange={(e) => { setStageId(e.target.value); live.updating(true); }}
              options={s.stages.filter((x) => !x.archived).map((x) => ({
                value: x.id, label: reached.has(x.id) ? `${x.name} (${t('shipments.recorded')})` : x.name,
              }))} />
            <EntryFields value={entry} onChange={setEntry} contacts={contacts.data ?? []} idPrefix="rs" />
            <ErrorText>{error}</ErrorText>
            {message && (
              <p role="status" className="rounded-[10px] bg-accent px-3 py-2 text-sm">
                {message}
                {skipped && skipped.skippedStages.length > 0 && <> {t('shipments.skipped', { stages: skipped.skippedStages.map((x) => x.name).join(', ') })}</>}
              </p>
            )}
            <Button type="submit" disabled={record.isPending}>{record.isPending ? t('saving') : t('shipments.saveStage')}</Button>
          </form>
        </Card>
      )}
      {!(recorder && s.status !== 'cancelled' && !clash) && <ErrorText>{error}</ErrorText>}

      {editor && moveTo !== null && (
        <Card>
          <SelectField id="sm-pipeline" label={t('shipments.moveTo')} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}
            options={[{ value: '', label: t('shipments.pickPipeline') },
              ...(pipelines.data ?? []).filter((p) => p.id !== s.pipeline.id).map((p) => ({ value: p.id, label: p.name }))]} />
          <p className="mt-1 text-xs text-muted-foreground">{t('shipments.moveHint')}</p>
          <div className="mt-3 flex gap-2">
            <Button className="sm:w-auto" disabled={!moveTo || move.isPending}
              onClick={async () => {
                const target = pipelines.data?.find((p) => p.id === moveTo);
                if (target && await confirm({ title: t('shipments.moveConfirm', { name: shipmentName(s), pipeline: target.name }), confirmLabel: t('shipments.move') })) {
                  move.mutate({ version: s.version, pipelineId: target.id });
                }
              }}>
              {t('shipments.move')}
            </Button>
            <SecondaryButton onClick={() => setMoveTo(null)}>{t('cancel')}</SecondaryButton>
          </div>
        </Card>
      )}

      {editor && (
        <div className="flex flex-wrap gap-2">
          {!details && (
            <SecondaryButton onClick={() => { setError(''); setDetailsClash(null); setDetails({ version: s.version, title: s.title ?? '', contactId: s.contact?.id ?? '' }); }}>
              {t('shipments.editDetails')}
            </SecondaryButton>
          )}
          {s.status !== 'cancelled' && moveTo === null && (pipelines.data?.length ?? 0) > 1 && (
            <SecondaryButton onClick={() => setMoveTo('')}>{t('shipments.moveToOther')}</SecondaryButton>
          )}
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

      {owner && <AccessSection businessId={businessId} recordId={shipmentId} />}
      {!outside && <Link to={`/units?business=${businessId}&status=all&shipment=${shipmentId}`} className="text-link underline">{t('units.ofShipment')}</Link>}
      <Attachments businessId={businessId} recordType="pipeline_record" recordId={shipmentId} />
      {!outside && <NotesSection space={businessId} recordType="pipeline_record" recordId={shipmentId} />}
      <History follow={{ recordType: 'pipeline_record', recordId: shipmentId }} items={history.data} hideSummaryFor={['created', 'units_received']} />
    </section>
  );
}
