import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { Bike, BookUser, ChevronRight, ClipboardList, FileText, Gavel, ListChecks, LogOut, NotebookPen, ShieldCheck, Ship, Wallet } from 'lucide-react';
import { moneyBusinesses } from '../money/common.tsx';
import type { MeResponse } from '@obh/shared';
import { isOutsideOnly, isOwner } from '../businesses/common.ts';
import { Preferences } from '../../components/shell/Preferences.tsx';
import { useSignOut } from '../../app/AppLayout.tsx';

// "More · ተጨማሪ" (design/ui-redesign.md §1): the less frequent tools, and this device's settings.
export function MorePage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const handleSignOut = useSignOut();
  // An outside party (e.g. the clearing agent) sees only their shared shipments (Day 20).
  const links = isOutsideOnly(me) ? [] : [
    ...(moneyBusinesses(me).length > 0 ? [{ to: '/money', label: t('money.title'), Icon: Wallet }] : []),
    { to: '/tasks', label: t('tasks.title'), Icon: ListChecks },
    ...(me.memberships.length > 0 || isOwner(me) ? [{ to: '/quick-log', label: t('quickLog.title'), Icon: NotebookPen }] : []),
    ...(me.memberships.length > 0 ? [
      { to: '/decisions', label: t('notes.decisionsTitle'), Icon: Gavel },
      { to: '/contacts', label: t('contacts.title'), Icon: BookUser },
      { to: '/documents', label: t('documents.title'), Icon: FileText },
      { to: '/shipments', label: t('shipments.title'), Icon: Ship },
      { to: '/purchase-orders', label: t('orders.title'), Icon: ClipboardList },
      { to: '/units', label: t('units.title'), Icon: Bike },
    ] : []),
    ...(isOwner(me) ? [{ to: '/roles', label: t('roles.title'), Icon: ShieldCheck }] : []),
  ];
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-[22px] leading-7 font-bold">{t('nav.more')}</h1>
      {links.length > 0 && <ul className="divide-y rounded-xl border bg-card" aria-label={t('nav.more')}>
        {links.map(({ to, label, Icon }) => (
          <li key={to}>
            <Link to={to} className="flex min-h-14 items-center gap-3 px-4">
              <Icon aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
              <span className="flex-1 font-medium">{label}</span>
              <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>}
      <div className="rounded-xl border bg-card px-4 py-1">
        <h2 className="sr-only">{t('more.settings')}</h2>
        <Preferences />
      </div>
      <button type="button" onClick={handleSignOut} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 text-left font-medium">
        <LogOut aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
        {t('layout.signOut')}
      </button>
      <p className="text-center text-xs text-muted-foreground">{me.fullName ?? me.phone}</p>
    </section>
  );
}
