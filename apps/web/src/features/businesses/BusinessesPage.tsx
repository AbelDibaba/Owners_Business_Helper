import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { listBusinesses } from '../../lib/api.ts';
import { Badge, Card } from '../../components/ui.tsx';
import { isOwner, statusTone } from './common.ts';
import { BusinessIconTile } from '../../components/BusinessMark.tsx';

// Businesses list (API GET /businesses; PRD BUS-1). The owner can add a business from here.
export function BusinessesPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const businesses = useQuery({ queryKey: ['businesses'], queryFn: () => listBusinesses() });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('businesses.title')}</h1>
        {isOwner(me) && (
          <Link to="/businesses/new" className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('businesses.add')}
          </Link>
        )}
      </div>
      {businesses.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {businesses.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {businesses.data?.length === 0 && <Card>{t('businesses.none')}</Card>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('businesses.title')}>
        {businesses.data?.map((b) => (
          <li key={b.id}>
            <Link to={`/businesses/${b.id}`} className="block rounded-xl border border-border bg-card p-4 shadow-sm hover:bg-accent/50">
              <div className="flex items-start gap-3">
                <BusinessIconTile color={b.color} icon={b.icon} />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{b.name}</h2>
                  {b.sector && <p className="text-sm text-muted-foreground">{b.sector}</p>}
                </div>
                <Badge tone={statusTone(b.status)}>{t(`business.status.${b.status}`)}</Badge>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
