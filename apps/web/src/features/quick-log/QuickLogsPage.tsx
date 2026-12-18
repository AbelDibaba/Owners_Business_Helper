import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { Segmented } from '../../components/ui/segmented.tsx';
import { QuickLogRow, useQuickLogSpaces, useQuickLogs } from './common.tsx';

// Quick logs (API GET /quick-logs?unconverted=true; PRD principle 9): what is still waiting to be
// turned into a proper record, newest first; "All" shows the converted ones too.
export function QuickLogsPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const [selected] = useSelectedBusiness();
  const { spaces } = useQuickLogSpaces(me);
  const [show, setShow] = useState<'waiting' | 'all'>('waiting');
  const logs = useQuickLogs(show === 'waiting');
  // The business picked in the switcher narrows the list (General is always the owner's own).
  const shown = (logs.data?.data ?? []).filter((l) => !selected || !l.businessId || l.businessId === selected);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] leading-7 font-bold">{t('quickLog.title')}</h1>
        {spaces.length > 0 && (
          <Link to="/quick-log/new"
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('quickLog.new')}
          </Link>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('quickLog.hint')}</p>
      <Segmented label={t('quickLog.title')} value={show} onChange={setShow}
        options={[{ value: 'waiting', label: t('quickLog.waiting') }, { value: 'all', label: t('quickLog.all') }]} />
      {logs.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {logs.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {logs.isSuccess && shown.length === 0 && (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">{show === 'waiting' ? t('quickLog.emptyWaiting') : t('quickLog.empty')}</p>
      )}
      {shown.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('quickLog.list')}>
          {shown.map((log) => <li key={log.id}><QuickLogRow me={me} log={log} /></li>)}
        </ul>
      )}
    </section>
  );
}
