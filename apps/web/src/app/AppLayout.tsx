import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Navigate, Outlet, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, fetchMe, getToken, signOut } from '../lib/api.ts';
import { setLanguage } from '../lib/i18n.ts';
import { useSelectedBusiness } from '../lib/selected-business.ts';
import { LanguageToggle } from '../components/LanguageToggle.tsx';
import { isOwner } from '../features/businesses/common.ts';

/** Signed-in area: checks the session, forces a password change, shows the header and switcher. */
export function AppLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useSelectedBusiness();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe, enabled: !!getToken(), retry: false });

  // Use the language saved on the profile, once known.
  useEffect(() => {
    if (me.data?.language) setLanguage(me.data.language);
  }, [me.data?.language]);

  // Forget a switcher choice for a business this user no longer belongs to.
  useEffect(() => {
    if (me.data && selected && !me.data.memberships.some((m) => m.businessId === selected)) setSelected(null);
  }, [me.data, selected, setSelected]);

  if (!getToken() || (me.error instanceof ApiError && me.error.status === 401)) return <Navigate to="/sign-in" replace />;
  if (me.isPending) return <p className="p-4 text-slate-600">{t('loading')}</p>;
  if (me.isError) return <p className="p-4 text-red-700">{t('loadFailed')}</p>;
  if (me.data.mustChangePassword) return <Navigate to="/change-password" replace />;

  async function handleSignOut() {
    await signOut();
    queryClient.clear();
    navigate('/sign-in', { replace: true });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-2">
          <span className="font-semibold text-emerald-800">{t('appName')}</span>
          <nav aria-label={t('layout.menu')} className="order-last flex w-full gap-1 text-sm sm:order-none sm:w-auto">
            {[
              { to: '/', label: t('today.title'), end: true },
              { to: '/escalations', label: t('escalations.title'), end: false },
              { to: '/tasks', label: t('tasks.title'), end: false },
              { to: '/businesses', label: t('businesses.title'), end: false },
              ...(isOwner(me.data) ? [{ to: '/roles', label: t('roles.title'), end: false }] : []),
            ].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 ${isActive ? 'bg-emerald-50 font-medium text-emerald-800' : 'text-slate-600 hover:bg-slate-100'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <label className="ml-auto flex items-center gap-2 text-sm">
            <span className="sr-only">{t('layout.business')}</span>
            <select
              aria-label={t('layout.business')}
              className="max-w-[12rem] rounded-lg border border-slate-300 px-2 py-2"
              value={selected ?? ''}
              onChange={(e) => setSelected(e.target.value || null)}
            >
              <option value="">{t('layout.allBusinesses')}</option>
              {me.data.memberships.map((m) => (
                <option key={m.businessId} value={m.businessId}>{m.businessName}</option>
              ))}
            </select>
          </label>
          <LanguageToggle />
          <button type="button" onClick={handleSignOut} className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100">
            {t('layout.signOut')}
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4">
        <Outlet context={me.data} />
      </main>
    </div>
  );
}
