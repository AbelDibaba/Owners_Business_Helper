import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CONTACT_TYPE_LIST, GENERAL, type Contact, type ListOption, type MeResponse } from '@obh/shared';
import { listContacts, listOptions } from '../../lib/api.ts';
import { isOwner } from '../businesses/common.ts';

// Shared pieces of the contact screens (API_Documentation.md §6 "Contacts", §13 "contacts"; PRD CON-1).
// A "space" is a business id, or "general" for the owner's General space.

const has = (me: MeResponse, businessId: string, permission: string) => {
  const m = me.memberships.find((x) => x.businessId === businessId);
  return !!m && (m.permissions.includes('*') || m.permissions.includes(permission));
};

export const canAddContacts = (me: MeResponse, space: string) =>
  space === GENERAL ? isOwner(me) : has(me, space, 'contacts.create');
export const canEditContacts = (me: MeResponse, space: string) =>
  space === GENERAL ? isOwner(me) : has(me, space, 'contacts.edit');

/** Where this person can look at contacts: every business they belong to, and General for the owner. */
export function useContactSpaces(me: MeResponse) {
  const { t } = useTranslation();
  return [
    ...me.memberships.map((m) => ({ value: m.businessId, label: m.businessName })),
    ...(isOwner(me) ? [{ value: GENERAL, label: t('tasks.general') }] : []),
  ];
}

export function useContactTypes(space: string) {
  return useQuery({
    queryKey: ['lists', space, CONTACT_TYPE_LIST],
    queryFn: () => listOptions(space, CONTACT_TYPE_LIST, true),
    enabled: !!space,
  });
}

/** The type's name in the current language. */
export function useTypeLabel(types: ListOption[] | undefined) {
  const { i18n } = useTranslation();
  return (value: string | null) => {
    if (!value) return '';
    const o = types?.find((x) => x.value === value);
    return o ? (i18n.language === 'am' && o.labelAm) || o.labelEn || o.value : value;
  };
}

export function useContacts(space: string) {
  return useQuery({ queryKey: ['contacts', space], queryFn: () => listContacts(space), enabled: !!space });
}

/** "0911 234 567" for +251911234567; other numbers as stored. */
export function formatPhone(phone: string | null) {
  if (!phone) return '';
  const m = /^\+251(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : phone;
}

/** A link to the contact's Telegram, from "@name", "t.me/name" or a phone number. */
export function telegramLink(telegram: string | null) {
  if (!telegram) return null;
  const v = telegram.trim().replace(/^https?:\/\//, '').replace(/^t\.me\//, '');
  if (/^\+?\d[\d\s]+$/.test(v)) return `https://t.me/${v.replace(/\s/g, '').replace(/^(?!\+)/, '+')}`;
  return `https://t.me/${v.replace(/^@/, '')}`;
}

export const contactLine = (c: Contact, typeLabel: (v: string | null) => string) =>
  [typeLabel(c.type), c.company, c.town].filter(Boolean).join(' · ');
