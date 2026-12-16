import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Card } from '../../components/ui.tsx';

// Week 1 placeholder for the owner's Today screen: the businesses this user can see.
// The real Today screen (escalations, tasks, money) is built in Week 5.
export function TodayPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const shown = me.memberships.filter((m) => !selected || m.businessId === selected);

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{t('today.title')}</h1>
        <p className="text-slate-600">{t('today.greeting', { name: me.fullName ?? me.phone })}</p>
      </div>
      {me.memberships.length === 0 && <Card>{t('today.noBusinesses')}</Card>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('today.yourBusinesses')}>
        {shown.map((m) => (
          <li key={m.businessId}>
            <Card>
              <h2 className="font-medium">
                <Link to={`/businesses/${m.businessId}`} className="hover:text-emerald-800">{m.businessName}</Link>
              </h2>
              <p className="text-sm text-slate-600">{t('today.role', { role: m.role })}</p>
              <p className="text-sm text-slate-600">{m.canSeeMoney ? t('today.moneyVisible') : t('today.moneyHidden')}</p>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-sm text-slate-500">{t('today.comingSoon')}</p>
    </section>
  );
}
