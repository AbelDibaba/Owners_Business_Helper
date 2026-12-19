import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Bike, BookUser, ClipboardList, FileText, Inbox, LayoutGrid, Gavel, ListChecks, LogOut, Menu, NotebookPen, Plus, ShieldCheck, Ship, Sun, Wallet, type LucideIcon } from 'lucide-react';
import type { MeResponse } from '@obh/shared';
import { ApiError, fetchMe, getToken, signOut, updateMyLanguage } from '../lib/api.ts';
import { closeLive } from '../lib/live.ts';
import { setLanguage } from '../lib/i18n.ts';
import { useSelectedBusiness } from '../lib/selected-business.ts';
import { useBusinessLooks } from '../lib/businesses.ts';
import { isOutsideOnly, isOwner } from '../features/businesses/common.ts';
import { useWaitingForMe } from '../features/escalations/common.tsx';
import { AddSheet } from '../components/shell/AddSheet.tsx';
import { BusinessSwitcher } from '../components/shell/BusinessSwitcher.tsx';
import { Preferences } from '../components/shell/Preferences.tsx';
import { BusinessIconTile } from '../components/BusinessMark.tsx';
import { cn } from '../lib/utils.ts';
import { moneyBusinesses } from '../features/money/common.tsx';
import { NotificationBell, useUnreadCount } from '../features/notifications/common.tsx';

// Signed-in area (design/ui-redesign.md §1): on phones a bottom bar with Today · Inbox · Add ·
// Businesses · More; on laptops (lg and up) a left sidebar with the business switcher on top.

export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return async () => {
    await signOut();
    closeLive();
    queryClient.clear();
    navigate('/sign-in', { replace: true });
  };
}

export function AppLayout() {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useSelectedBusiness();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe, enabled: !!getToken(), retry: false });

  // Use the language saved on the profile, once known.
  // No language saved yet: save the one in use, so Telegram messages match it (Day 24).
  useEffect(() => {
    if (me.data?.language) setLanguage(me.data.language);
    else if (me.data) void updateMyLanguage(i18n.language === 'en' ? 'en' : 'am').catch(() => {});
  }, [me.data?.language, me.data]);

  // Forget a switcher choice for a business this user no longer belongs to.
  useEffect(() => {
    if (me.data && selected && !me.data.memberships.some((m) => m.businessId === selected)) setSelected(null);
  }, [me.data, selected, setSelected]);

  if (!getToken() || (me.error instanceof ApiError && me.error.status === 401)) return <Navigate to="/sign-in" replace />;
  if (me.isPending) return <p className="p-4 text-muted-foreground">{t('loading')}</p>;
  if (me.isError) return <p className="p-4 text-urgent">{t('loadFailed')}</p>;
  if (me.data.mustChangePassword) return <Navigate to="/change-password" replace />;

  return (
    <div className="min-h-screen bg-background lg:pl-[248px]">
      <Sidebar me={me.data} />
      <header className="sticky top-0 z-30 flex items-center gap-2 bg-background/95 px-3 py-2 backdrop-blur lg:hidden">
        <BusinessSwitcher me={me.data} className="max-w-[16rem]" />
        <NotificationBell className="ml-auto" />
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-2 pb-28 lg:px-8 lg:py-6">
        <Outlet context={me.data} />
      </main>
      <BottomNav me={me.data} />
    </div>
  );
}

function useInboxCount(me: MeResponse) {
  const [selected] = useSelectedBusiness();
  return useWaitingForMe(me, selected).items.length;
}

const MORE_PATHS = ['/more', '/tasks', '/roles', '/money', '/documents', '/contacts', '/quick-log', '/decisions', '/shipments', '/purchase-orders', '/units'];

function BottomNav({ me }: { me: MeResponse }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const inbox = useInboxCount(me);
  const moreActive = MORE_PATHS.some((p) => pathname.startsWith(p)) || /\/(tasks|money|shipments|purchase-orders|units)\//.test(pathname);
  const item = (to: string, label: string, Icon: LucideIcon, opts: { end?: boolean; count?: number; active?: boolean } = {}) => (
    <NavLink
      to={to}
      end={opts.end}
      className={({ isActive }) => {
        const on = opts.active ?? isActive;
        return cn('relative flex h-15 flex-1 flex-col items-center justify-center gap-0.5 text-xs', on ? 'font-bold text-foreground' : 'font-medium text-muted-foreground');
      }}
    >
      {({ isActive }) => {
        const on = opts.active ?? isActive;
        return (
          <>
            <span className={cn('flex h-8 w-14 items-center justify-center rounded-full transition-colors', on && 'bg-accent')}>
              <Icon aria-hidden className="size-[22px]" strokeWidth={1.75} />
            </span>
            {label}
            {opts.count ? (
              <span className="absolute top-1 left-1/2 ml-2 min-w-[18px] rounded-full bg-urgent px-1.5 text-center text-[11px] leading-[18px] font-bold text-white dark:text-background">
                <span className="sr-only">, {t('nav.waiting', { count: opts.count })}</span>
                <span aria-hidden>{opts.count > 9 ? '9+' : opts.count}</span>
              </span>
            ) : null}
          </>
        );
      }}
    </NavLink>
  );
  return (
    <nav
      aria-label={t('layout.menu')}
      className="fixed inset-x-0 bottom-0 z-40 flex items-end border-t bg-card px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden"
    >
      {item('/', t('nav.today'), Sun, { end: true })}
      {/* An outside party (e.g. the clearing agent) has only their shared shipments and More (Day 20). */}
      {!isOutsideOnly(me) && <>
      {item('/escalations', t('nav.inbox'), Inbox, { count: inbox })}
      <div className="flex h-15 flex-1 items-end justify-center">
        <AddSheet
          trigger={
            <button
              type="button"
              aria-label={t('nav.add')}
              className="mb-1 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform active:scale-95"
            >
              <Plus aria-hidden className="size-7" strokeWidth={2.25} />
            </button>
          }
        />
      </div>
      {item('/businesses', t('nav.businesses'), LayoutGrid)}
      </>}
      {item('/more', t('nav.more'), Menu, { active: moreActive })}
    </nav>
  );
}

function Sidebar({ me }: { me: MeResponse }) {
  const { t } = useTranslation();
  const inbox = useInboxCount(me);
  const unread = useUnreadCount();
  const looks = useBusinessLooks();
  const handleSignOut = useSignOut();
  const link = (to: string, label: string, Icon: LucideIcon | null, opts: { end?: boolean; count?: number; tile?: ReactNode } = {}) => (
    <NavLink
      key={to}
      to={to}
      end={opts.end}
      className={({ isActive }) =>
        cn('flex h-10 items-center gap-3 rounded-lg px-2.5 text-sm', isActive ? 'bg-accent font-bold' : 'font-medium hover:bg-accent/60')
      }
    >
      {opts.tile ?? (Icon && <Icon aria-hidden className="size-5" strokeWidth={1.75} />)}
      <span className="flex-1 truncate">{label}</span>
      {opts.count ? <span className="min-w-5 rounded-full bg-urgent px-1.5 text-center text-xs leading-5 font-bold text-white dark:text-background">{opts.count}</span> : null}
    </NavLink>
  );
  return (
    <aside
      aria-label={t('layout.menu')}
      className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col gap-1 overflow-y-auto border-r bg-card px-3 py-4 lg:flex"
    >
      <BusinessSwitcher me={me} className="rounded-[10px]" />
      {!isOutsideOnly(me) && <AddSheet
        trigger={
          <button type="button" className="my-2 flex h-11 items-center justify-center gap-2 rounded-[10px] bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <Plus aria-hidden className="size-[18px]" strokeWidth={2.25} />
            {t('nav.new')}
          </button>
        }
      />}
      {link('/', t('nav.today'), Sun, { end: true })}
      {link('/notifications', t('notifications.title'), Bell, { count: unread })}
      {!isOutsideOnly(me) && <>
      {link('/escalations', t('nav.inbox'), Inbox, { count: inbox })}
      {link('/tasks', t('tasks.title'), ListChecks)}
      {moneyBusinesses(me).length > 0 && link('/money', t('money.title'), Wallet)}
      {(me.memberships.length > 0 || isOwner(me)) && link('/quick-log', t('quickLog.title'), NotebookPen)}
      {(me.memberships.length > 0 || isOwner(me)) && link('/decisions', t('notes.decisionsTitle'), Gavel)}
      {me.memberships.length > 0 && link('/contacts', t('contacts.title'), BookUser)}
      {me.memberships.length > 0 && link('/documents', t('documents.title'), FileText)}
      {me.memberships.length > 0 && link('/shipments', t('shipments.title'), Ship)}
      {me.memberships.length > 0 && link('/purchase-orders', t('orders.title'), ClipboardList)}
      {me.memberships.length > 0 && link('/units', t('units.title'), Bike)}
      <p className="mt-4 mb-1 px-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('nav.businesses')}</p>
      {me.memberships.map((m) => {
        const b = looks.get(m.businessId);
        return link(`/businesses/${m.businessId}`, m.businessName, null, { tile: <BusinessIconTile color={b?.color} icon={b?.icon} size="sm" /> });
      })}
      {link('/businesses', t('nav.allBusinesses'), LayoutGrid, { end: true })}
      </>}
      {isOwner(me) && (
        <>
          <p className="mt-4 mb-1 px-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('nav.more')}</p>
          {link('/roles', t('roles.title'), ShieldCheck)}
        </>
      )}
      <div className="mt-auto border-t px-2.5 pt-2">
        <Preferences />
        <button type="button" onClick={handleSignOut} className="flex min-h-12 w-full items-center gap-3 text-left hover:text-link">
          <LogOut aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
          {t('layout.signOut')}
        </button>
      </div>
    </aside>
  );
}
