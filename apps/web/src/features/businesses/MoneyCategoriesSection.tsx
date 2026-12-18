import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MONEY_DIRECTIONS, moneyCategoryListKey, type ListOption, type MoneyDirection } from '@obh/shared';
import { ApiError, createListOption, listOptions, updateListOption } from '../../lib/api.ts';
import { Card, ErrorText, Field, SecondaryButton } from '../../components/ui.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';

// Business settings → Money categories (PRD BUS-2 "categories"; API POST/PATCH
// /businesses/{id}/lists/{listKey}). Owner only. Hidden categories stay on old entries but are no
// longer offered when recording.
export function MoneyCategoriesSection({ businessId }: { businessId: string }) {
  const { t } = useTranslation();
  const [direction, setDirection] = useState<MoneyDirection>('in');
  const listKey = moneyCategoryListKey(direction);
  const queryClient = useQueryClient();
  const options = useQuery({
    queryKey: ['lists', businessId, listKey, 'all'],
    queryFn: () => listOptions(businessId, listKey, true),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lists', businessId, listKey] });
  const [labelEn, setLabelEn] = useState('');
  const [labelAm, setLabelAm] = useState('');
  const [error, setError] = useState('');

  const add = useMutation({
    mutationFn: () => createListOption(businessId, listKey, { labelEn: labelEn.trim(), labelAm: labelAm.trim() || null }),
    onSuccess: () => { setLabelEn(''); setLabelAm(''); refresh(); },
    onError: (err) => setError(err instanceof ApiError && err.status === 409 ? t('categories.exists') : t('saveFailed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (labelEn.trim()) add.mutate();
  }

  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('categories.title')}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('categories.hint')}</p>
      <Segmented
        label={t('money.direction')}
        value={direction}
        onChange={setDirection}
        options={MONEY_DIRECTIONS.map((d) => ({ value: d, label: t(`money.${d}`) }))}
        className="mb-3"
      />
      <ul className="mb-3 divide-y divide-border" aria-label={t('categories.list', { direction: t(`money.${direction}`) })}>
        {options.data?.map((o) => <CategoryRow key={o.id} businessId={businessId} option={o} onSaved={refresh} />)}
      </ul>
      <form onSubmit={submit} className="flex flex-col gap-3 border-t border-border pt-3">
        <Field id="cat-en" label={t('categories.nameEn')} value={labelEn} onChange={(e) => setLabelEn(e.target.value)} maxLength={80} required />
        <Field id="cat-am" label={t('categories.nameAm')} value={labelAm} onChange={(e) => setLabelAm(e.target.value)} maxLength={80} />
        <ErrorText>{error}</ErrorText>
        <SecondaryButton type="submit" disabled={add.isPending}>{t('categories.add')}</SecondaryButton>
      </form>
    </Card>
  );
}

/** One option of a list: rename, hide or show (also used for contact types). */
export function CategoryRow({ businessId, option, onSaved }: { businessId: string; option: ListOption; onSaved: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [labelEn, setLabelEn] = useState(option.labelEn ?? '');
  const [labelAm, setLabelAm] = useState(option.labelAm ?? '');
  const save = useMutation({
    mutationFn: (body: { labelEn?: string; labelAm?: string | null; isActive?: boolean }) =>
      updateListOption(businessId, option.listKey, option.id, { version: option.version, ...body }),
    onSuccess: () => { setEditing(false); onSaved(); },
    onError: onSaved,
  });
  const name = [option.labelEn, option.labelAm].filter(Boolean).join(' · ');

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3">
        <Field id={`cat-${option.id}-en`} label={t('categories.nameEn')} value={labelEn} onChange={(e) => setLabelEn(e.target.value)} maxLength={80} />
        <Field id={`cat-${option.id}-am`} label={t('categories.nameAm')} value={labelAm} onChange={(e) => setLabelAm(e.target.value)} maxLength={80} />
        <div className="flex gap-2">
          <SecondaryButton disabled={save.isPending || !labelEn.trim()}
            onClick={() => save.mutate({ labelEn: labelEn.trim(), labelAm: labelAm.trim() || null })}>{t('save')}</SecondaryButton>
          <SecondaryButton onClick={() => setEditing(false)}>{t('cancel')}</SecondaryButton>
        </div>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2 py-2">
      <span className={option.isActive ? 'font-medium' : 'text-muted-foreground line-through'}>{name}</span>
      <span className="flex shrink-0 gap-2">
        <SecondaryButton onClick={() => setEditing(true)} aria-label={t('categories.renameNamed', { name: option.labelEn })}>
          {t('categories.rename')}
        </SecondaryButton>
        <SecondaryButton disabled={save.isPending} onClick={() => save.mutate({ isActive: !option.isActive })}
          aria-label={t(option.isActive ? 'categories.hideNamed' : 'categories.showNamed', { name: option.labelEn })}>
          {t(option.isActive ? 'categories.hide' : 'categories.show')}
        </SecondaryButton>
      </span>
    </li>
  );
}
