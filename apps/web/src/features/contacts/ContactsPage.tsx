import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { Phone, Search } from 'lucide-react';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { SelectField } from '../../components/ui.tsx';
import { Input } from '../../components/ui/input.tsx';
import { canAddContacts, contactLine, formatPhone, useContactSpaces, useContactTypes, useContacts, useTypeLabel } from './common.tsx';

// Contacts of one business or of the General space (API GET /businesses/{id}/contacts; PRD CON-1).
// Phone-first: search box on top, one tap to call. The space is in the address (?space=…).
export function ContactsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const spaces = useContactSpaces(me);
  const [selected] = useSelectedBusiness();
  const [params, setParams] = useSearchParams();
  const asked = params.get('space');
  const space = asked && spaces.some((s) => s.value === asked)
    ? asked
    : spaces.some((s) => s.value === selected) ? selected! : spaces[0]?.value ?? '';
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const types = useContactTypes(space);
  const typeLabel = useTypeLabel(types.data);
  const contacts = useContacts(space);

  // Filtered here: lists are small, and searching works offline-fast while typing.
  const words = search.trim().toLowerCase();
  const digits = search.replace(/\D/g, '').replace(/^0/, '');
  const shown = (contacts.data ?? []).filter((c) =>
    (!type || c.type === type)
    && (!words
      || [c.name, c.company, c.town].some((v) => v?.toLowerCase().includes(words))
      || (digits.length >= 3 && [c.phone, c.altPhone].some((p) => p?.replace(/\D/g, '').includes(digits)))));

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('contacts.title')}</h1>
        {space && canAddContacts(me, space) && (
          <Link to={`/contacts/new?space=${space}`}
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('contacts.new')}
          </Link>
        )}
      </div>
      {spaces.length > 1 && (
        <SelectField id="contacts-space" label={t('layout.business')} value={space}
          onChange={(e) => { setType(''); setParams({ space: e.target.value }, { replace: true }); }} options={spaces} />
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">{t('contacts.search')}</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('contacts.searchHint')} className="pl-10" />
        </label>
        <label className="sm:w-56">
          <span className="sr-only">{t('contacts.type')}</span>
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label={t('contacts.type')}
            className="h-12 w-full rounded-[10px] border bg-background px-3">
            <option value="">{t('contacts.allTypes')}</option>
            {types.data?.map((o) => <option key={o.id} value={o.value}>{typeLabel(o.value)}</option>)}
          </select>
        </label>
      </div>
      {contacts.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {contacts.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {contacts.isSuccess && shown.length === 0 && (
        <p className="text-muted-foreground">{contacts.data.length === 0 ? t('contacts.empty') : t('contacts.noMatch')}</p>
      )}
      {shown.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('contacts.list')}>
          {shown.map((c) => (
            <li key={c.id} className="flex min-h-16 items-center gap-2 pr-2">
              <Link to={`/contacts/${space}/${c.id}`} className="flex flex-1 flex-col px-4 py-2">
                <span className="font-medium">{c.name}</span>
                <span className="text-sm text-muted-foreground">{contactLine(c, typeLabel)}</span>
              </Link>
              {c.phone && (
                <a href={`tel:${c.phone}`} aria-label={t('contacts.callNamed', { name: c.name })}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-link hover:bg-muted">
                  <Phone aria-hidden className="size-5" strokeWidth={1.75} />
                  <span className="sr-only">{formatPhone(c.phone)}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
