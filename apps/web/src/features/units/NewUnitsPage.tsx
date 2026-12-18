import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BULK_UNITS_MAX, type MeResponse } from '@obh/shared';
import { ApiError, createUnit, createUnits } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui.tsx';
import { Textarea } from '../../components/ui/input.tsx';
import { useModels } from '../shipments/common.tsx';
import { canAddUnits, duplicateLines, parsePasted, repeatedLines, useLocations, useUnitBusinesses } from './common.tsx';

// Adding bajajs to stock with no order (PRD principle 9 "units added to stock with no purchase order";
// API POST /businesses/{id}/units and /units/bulk). Agreed on Day 19: every number may wait; many at
// once are pasted as lines "chassis, motor, battery" (e.g. from a packing list), with a preview that
// marks repeated chassis numbers before saving.

/** Business, model and location, shared by both forms. */
function usePlacement(me: MeResponse) {
  const [params] = useSearchParams();
  const businesses = useUnitBusinesses(me);
  const options = businesses.options.filter((o) => canAddUnits(me, o.value));
  const [chosen, setChosen] = useState<string | null>(null);
  const asked = params.get('business');
  const businessId = chosen ?? (asked && options.some((o) => o.value === asked) ? asked : options[0]?.value ?? '');
  const models = useModels(businessId);
  const locations = useLocations(businessId);
  const [productId, setProductId] = useState('');
  const [locationId, setLocationId] = useState('');
  return {
    businessId, options, productId, locationId, models, locations,
    pick: (id: string) => { setChosen(id); setProductId(''); setLocationId(''); },
    setProductId, setLocationId,
  };
}

function PlacementFields({ p, idPrefix }: { p: ReturnType<typeof usePlacement>; idPrefix: string }) {
  const { t } = useTranslation();
  return (
    <>
      {p.options.length > 1 && (
        <SelectField id={`${idPrefix}-business`} label={t('layout.business')} value={p.businessId} onChange={(e) => p.pick(e.target.value)} options={p.options} />
      )}
      <SelectField id={`${idPrefix}-model`} label={t('units.model')} value={p.productId} onChange={(e) => p.setProductId(e.target.value)}
        options={[{ value: '', label: t('units.noModel') }, ...(p.models.data ?? []).filter((m) => m.tracking === 'unit').map((m) => ({ value: m.id, label: m.name }))]} />
      <SelectField id={`${idPrefix}-location`} label={t('units.location')} value={p.locationId} onChange={(e) => p.setLocationId(e.target.value)}
        options={[{ value: '', label: t('units.noLocation') }, ...(p.locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
      {p.locations.isSuccess && p.locations.data.length === 0 && <p className="text-sm text-muted-foreground">{t('units.noLocationsYet')}</p>}
    </>
  );
}

export function NewUnitPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const p = usePlacement(me);
  const [serialNo, setSerialNo] = useState('');
  const [motorNo, setMotorNo] = useState('');
  const [batteryNo, setBatteryNo] = useState('');
  const [error, setError] = useState('');
  // One id, so a retry after a lost answer never adds two.
  const [id] = useState(() => crypto.randomUUID());

  const save = useMutation({
    mutationFn: () => createUnit(p.businessId, {
      id, productId: p.productId || null, locationId: p.locationId || null,
      serialNo: serialNo.trim() || null, motorNo: motorNo.trim() || null, batteryNo: batteryNo.trim() || null,
    }),
    onSuccess: (u) => {
      queryClient.invalidateQueries({ queryKey: ['units', p.businessId] });
      queryClient.invalidateQueries({ queryKey: ['unit-counts'] });
      navigate(`/businesses/${p.businessId}/units/${u.id}`);
    },
    onError: (err) => setError(
      err instanceof ApiError && err.code === 'DUPLICATE' ? t('units.chassisUsed')
        : err instanceof ApiError && err.status === 403 ? t('units.notAllowed') : t('saveFailed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/units?business=${p.businessId}`} className="text-sm text-link">← {t('units.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('units.newTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('units.newHint')}</p>
      </div>
      <Card className="flex flex-col gap-3">
        <PlacementFields p={p} idPrefix="nu" />
        <Field id="nu-chassis" label={t('units.chassis')} value={serialNo} maxLength={60} autoCapitalize="characters"
          onChange={(e) => setSerialNo(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <Field id="nu-motor" label={t('units.motor')} value={motorNo} maxLength={60} autoCapitalize="characters" onChange={(e) => setMotorNo(e.target.value)} />
          <Field id="nu-battery" label={t('units.battery')} value={batteryNo} maxLength={60} autoCapitalize="characters" onChange={(e) => setBatteryNo(e.target.value)} />
        </div>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !p.businessId}>{save.isPending ? t('saving') : t('units.save')}</Button>
    </form>
  );
}

export function BulkUnitsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const p = usePlacement(me);
  const [text, setText] = useState('');
  const [taken, setTaken] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const rows = useMemo(() => parsePasted(text), [text]);
  const repeated = useMemo(() => repeatedLines(rows), [rows]);

  const save = useMutation({
    mutationFn: () => createUnits(p.businessId, {
      productId: p.productId || null, locationId: p.locationId || null, units: rows,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['units', p.businessId] });
      queryClient.invalidateQueries({ queryKey: ['unit-counts'] });
      navigate(`/units?business=${p.businessId}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE') {
        setTaken(duplicateLines(err.details));
        setError(t('units.someUsed'));
      } else setError(err instanceof ApiError && err.status === 403 ? t('units.notAllowed') : t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (rows.length === 0) return setError(t('units.pasteSomething'));
    if (rows.length > BULK_UNITS_MAX) return setError(t('units.tooMany', { max: BULK_UNITS_MAX }));
    if (repeated.size) return setError(t('units.repeatedInList'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/units?business=${p.businessId}`} className="text-sm text-link">← {t('units.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('units.bulkTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('units.bulkHint')}</p>
      </div>
      <Card className="flex flex-col gap-3">
        <PlacementFields p={p} idPrefix="bu" />
        <label htmlFor="bu-lines" className="block">
          <span className="mb-1 block text-sm font-medium">{t('units.pasteLabel')}</span>
          <Textarea id="bu-lines" rows={8} value={text} spellCheck={false} className="font-mono"
            placeholder={'LX1234, MT-001, BT-001\nLX1235, MT-002, BT-002'}
            onChange={(e) => { setText(e.target.value); setTaken(new Set()); }} />
          <span className="mt-1 block text-xs text-muted-foreground">{t('units.pasteHint')}</span>
        </label>
      </Card>

      {rows.length > 0 && (
        <Card>
          <h2 className="mb-2 text-lg font-semibold">{t('units.preview', { count: rows.length })}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" aria-label={t('units.preview', { count: rows.length })}>
              <thead className="text-left text-muted-foreground">
                <tr><th className="py-1 pr-2">#</th><th className="pr-2">{t('units.chassis')}</th><th className="pr-2">{t('units.motor')}</th><th>{t('units.battery')}</th></tr>
              </thead>
              <tbody className="font-mono">
                {rows.map((r, i) => {
                  const problem = repeated.has(i) ? t('units.repeatedLine') : taken.has(i) ? t('units.usedLine') : '';
                  return (
                    <tr key={i} className={problem ? 'bg-urgent-tint text-urgent' : ''}>
                      <td className="py-1 pr-2">{i + 1}</td>
                      <td className="pr-2">{r.serialNo ?? '—'}{problem && <span className="block font-sans text-xs">{problem}</span>}</td>
                      <td className="pr-2">{r.motorNo ?? '—'}</td>
                      <td>{r.batteryNo ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !p.businessId}>
        {save.isPending ? t('saving') : t('units.saveMany', { count: rows.length })}
      </Button>
    </form>
  );
}
