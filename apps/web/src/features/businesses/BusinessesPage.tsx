import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { listBusinesses } from '../../lib/api.ts';
import { Badge, Card } from '../../components/ui.tsx';
import { isOwner, statusTone } from './common.ts';

// Businesses list (API GET /businesses; PRD BUS-1). The owner can add a business from here.
export function BusinessesPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const businesses = useQuery({ queryKey: ['businesses'], queryFn: () => listBusinesses() });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('businesses.title')}</h1>
        {isOwner(me) && (
          <Link to="/businesses/new" className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">
            {t('businesses.add')}
          </Link>
        )}
      </div>
      {businesses.isPending && <p className="text-slate-600">{t('loading')}</p>}
      {businesses.isError && <p className="text-red-700">{t('loadFailed')}</p>}
      {businesses.data?.length === 0 && <Card>{t('businesses.none')}</Card>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('businesses.title')}>
        {businesses.data?.map((b) => (
          <li key={b.id}>
            <Link to={`/businesses/${b.id}`} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-emerald-600">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-medium">{b.name}</h2>
                <Badge tone={statusTone(b.status)}>{t(`business.status.${b.status}`)}</Badge>
              </div>
              {b.sector && <p className="text-sm text-slate-600">{b.sector}</p>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
