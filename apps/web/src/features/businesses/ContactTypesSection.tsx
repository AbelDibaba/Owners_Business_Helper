import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CONTACT_TYPE_LIST } from '@obh/shared';
import { ApiError, createListOption } from '../../lib/api.ts';
import { Card, ErrorText, Field, SecondaryButton } from '../../components/ui.tsx';
import { useContactTypes } from '../contacts/common.tsx';
import { CategoryRow } from './MoneyCategoriesSection.tsx';

// Business settings → Contact types (agreed on Day 13: one starter list, the owner edits it; API
// POST/PATCH /businesses/{id}/lists/contact_type). Hidden types stay on old contacts.
export function ContactTypesSection({ businessId }: { businessId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const types = useContactTypes(businessId);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lists', businessId, CONTACT_TYPE_LIST] });
  const [labelEn, setLabelEn] = useState('');
  const [labelAm, setLabelAm] = useState('');
  const [error, setError] = useState('');
  const add = useMutation({
    mutationFn: () => createListOption(businessId, CONTACT_TYPE_LIST, { labelEn: labelEn.trim(), labelAm: labelAm.trim() || null }),
    onSuccess: () => { setLabelEn(''); setLabelAm(''); refresh(); },
    onError: (err) => setError(err instanceof ApiError && err.status === 409 ? t('contactTypes.exists') : t('saveFailed')),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (labelEn.trim()) add.mutate();
  }
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('contactTypes.title')}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('contactTypes.hint')}</p>
      <ul className="mb-3 divide-y divide-border" aria-label={t('contactTypes.title')}>
        {types.data?.map((o) => <CategoryRow key={o.id} businessId={businessId} option={o} onSaved={refresh} />)}
      </ul>
      <form onSubmit={submit} className="flex flex-col gap-3 border-t border-border pt-3">
        <Field id="ctype-en" label={t('categories.nameEn')} value={labelEn} onChange={(e) => setLabelEn(e.target.value)} maxLength={80} required />
        <Field id="ctype-am" label={t('categories.nameAm')} value={labelAm} onChange={(e) => setLabelAm(e.target.value)} maxLength={80} />
        <ErrorText>{error}</ErrorText>
        <SecondaryButton type="submit" disabled={add.isPending}>{t('contactTypes.add')}</SecondaryButton>
      </form>
    </Card>
  );
}
