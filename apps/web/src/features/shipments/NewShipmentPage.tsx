import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { ApiError, createShipment } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui.tsx';
import { useContacts } from '../contacts/common.tsx';
import { canAddShipments, usePipelineBusinesses, usePipelines } from './common.tsx';

// A shipment (pipeline record) without a purchase order, e.g. bajajs bought with no order on file
// (API POST /businesses/{id}/records; PRD principle 9 "items can be created without the earlier steps").
export function NewShipmentPage() {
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
  const pipelines = usePipelines(businessId);
  const contacts = useContacts(businessId);
  const [pipelineId, setPipelineId] = useState('');
  const [title, setTitle] = useState('');
  const [contactId, setContactId] = useState('');
  const [error, setError] = useState('');
  const pipeline = pipelineId || pipelines.data?.[0]?.id || '';

  const save = useMutation({
    mutationFn: () => createShipment(businessId, { pipelineId: pipeline, title: title.trim() || null, contactId: contactId || null }),
    onSuccess: (s) => {
      queryClient.invalidateQueries({ queryKey: ['shipments', businessId] });
      navigate(`/businesses/${businessId}/shipments/${s.id}`);
    },
    onError: (err) => setError(err instanceof ApiError && err.status === 403 ? t('shipments.notAllowed') : t('saveFailed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!pipeline) return setError(t('shipments.pipelineRequired'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={`/shipments?business=${businessId}`} className="text-sm text-link">← {t('shipments.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('shipments.newTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('shipments.newHint')}</p>
      </div>
      <Card className="flex flex-col gap-3">
        {options.length > 1 && (
          <SelectField id="ns-business" label={t('layout.business')} value={businessId}
            onChange={(e) => { setChosen(e.target.value); setPipelineId(''); setContactId(''); }} options={options} />
        )}
        <SelectField id="ns-pipeline" label={t('shipments.pipeline')} value={pipeline} onChange={(e) => setPipelineId(e.target.value)}
          options={(pipelines.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
        <Field id="ns-title" label={t('shipments.titleLabel')} hint={t('shipments.titleHint')} value={title} maxLength={200}
          onChange={(e) => setTitle(e.target.value)} />
        <SelectField id="ns-contact" label={t('shipments.contact')} value={contactId} onChange={(e) => setContactId(e.target.value)}
          options={[{ value: '', label: t('shipments.noContact') }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !businessId}>{save.isPending ? t('saving') : t('shipments.create')}</Button>
    </form>
  );
}
