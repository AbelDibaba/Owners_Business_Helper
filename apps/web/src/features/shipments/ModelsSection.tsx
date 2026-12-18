import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRODUCT_TRACKING, type MeResponse, type Product } from '@obh/shared';
import { ApiError, createProduct, getModules, updateProduct } from '../../lib/api.ts';
import { Card, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { formatMoney } from '../money/common.tsx';
import { canAddModels, canEditModels, useModels } from './common.tsx';

type Draft = { id: string | null; version: number; name: string; sku: string; tracking: Product['tracking']; price: string };
const blank = (): Draft => ({ id: null, version: 0, name: '', sku: '', tracking: 'unit', price: '' });

// Business settings → Models (API GET/POST/PATCH /businesses/{id}/products; PRD EV steps 1 and 5).
// Shown when the Units module is on. Agreed on Day 17: units.create adds models, units.edit changes
// or archives them; name, code, tracking and default price (in Birr) on screen.
export function ModelsSection({ businessId, me }: { businessId: string; me: MeResponse }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const modules = useQuery({ queryKey: ['modules', businessId], queryFn: () => getModules(businessId) });
  const on = modules.data?.find((m) => m.module === 'units')?.enabled ?? false;
  const models = useModels(on ? businessId : '');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['products', businessId] });
  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { name: d.name.trim(), sku: d.sku.trim() || null, tracking: d.tracking, defaultPrice: d.price || null };
      return d.id ? updateProduct(businessId, d.id, { version: d.version, ...body }) : createProduct(businessId, body);
    },
    onSuccess: () => { setDraft(null); refresh(); },
    onError: (err) => setError(err instanceof ApiError && err.code === 'DUPLICATE' ? t('models.sameName')
      : err instanceof ApiError && err.code === 'VERSION_CONFLICT' ? t('conflict') : t('saveFailed')),
  });
  const archive = useMutation({
    mutationFn: (m: Product) => updateProduct(businessId, m.id, { version: m.version, archived: true }),
    onSuccess: refresh,
    onError: () => setError(t('saveFailed')),
  });
  if (!on) return null;
  const mayAdd = canAddModels(me, businessId);
  const mayEdit = canEditModels(me, businessId);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!draft?.name.trim()) return setError(t('models.nameRequired'));
    save.mutate(draft);
  }

  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('models.title')}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('models.hint')}</p>
      {models.isSuccess && models.data.length === 0 && <p className="mb-3 text-sm text-muted-foreground">{t('models.none')}</p>}
      <ul className="mb-3 divide-y" aria-label={t('models.title')}>
        {models.data?.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{m.name}</span>
              <span className="block text-sm text-muted-foreground">
                {[m.sku, t(`models.tracking.${m.tracking}`), m.defaultPrice && formatMoney(m.defaultPrice)].filter(Boolean).join(' · ')}
              </span>
            </span>
            {mayEdit && (
              <span className="flex gap-1">
                <SecondaryButton aria-label={t('models.editNamed', { name: m.name })}
                  onClick={() => { setError(''); setDraft({ id: m.id, version: m.version, name: m.name, sku: m.sku ?? '', tracking: m.tracking, price: m.defaultPrice ?? '' }); }}>
                  {t('models.edit')}
                </SecondaryButton>
                <SecondaryButton aria-label={t('models.archiveNamed', { name: m.name })} className="text-urgent"
                  onClick={async () => {
                    if (await confirm({ title: t('models.archiveConfirm', { name: m.name }), confirmLabel: t('models.archive'), destructive: true })) archive.mutate(m);
                  }}>
                  {t('models.archive')}
                </SecondaryButton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {draft ? (
        <form onSubmit={submit} className="flex flex-col gap-3 border-t pt-3" aria-label={draft.id ? t('models.editTitle') : t('models.add')}>
          <Field id="model-name" label={t('models.name')} value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Field id="model-sku" label={t('models.sku')} value={draft.sku} maxLength={60} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} />
            <Field id="model-price" inputMode="decimal" label={t('models.price')} value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/[^\d.]/g, '') })} />
          </div>
          <SelectField id="model-tracking" label={t('models.trackingLabel')} value={draft.tracking}
            onChange={(e) => setDraft({ ...draft, tracking: e.target.value as Product['tracking'] })}
            options={PRODUCT_TRACKING.map((x) => ({ value: x, label: t(`models.tracking.${x}`) }))} />
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <SecondaryButton type="submit" disabled={save.isPending}>{save.isPending ? t('saving') : t('models.save')}</SecondaryButton>
            <SecondaryButton onClick={() => { setDraft(null); setError(''); }}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      ) : (
        <>
          <ErrorText>{error}</ErrorText>
          {mayAdd && <SecondaryButton onClick={() => { setError(''); setDraft(blank()); }}>{t('models.add')}</SecondaryButton>}
        </>
      )}
    </Card>
  );
}
