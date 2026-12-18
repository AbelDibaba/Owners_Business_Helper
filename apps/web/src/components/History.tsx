import { useTranslation } from 'react-i18next';
import type { Activity } from '@obh/shared';
import { useQuery } from '@tanstack/react-query';
import { listActivity } from '../lib/api.ts';
import { Card } from './ui.tsx';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * The activity feed of one record, oldest step at the bottom (PRD ACT-1): who, what, when, and where the
 * news came from (an outside party by phone, or directly). `hideSummaryFor` lists actions whose summary is not shown.
 */
export function History({ items, hideSummaryFor = [] }: { items: Activity[] | undefined; hideSummaryFor?: string[] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('escalations.history')}</h2>
      <ol className="flex flex-col gap-2" aria-label={t('escalations.history')}>
        {items?.map((a) => (
          <li key={a.id} className="text-sm">
            <span className="font-medium">{a.actor?.name ?? t('escalations.someone')}</span>{' '}
            {t(`activity.${a.action}`, { defaultValue: a.action })}
            {/* Where the news came from (PRD ACT-1; Day 20). */}
            {a.source.type === 'outside_by_phone' && <span className="text-muted-foreground"> · {t('activity.source.byPhone', { name: a.source.contact?.name ?? t('escalations.someone') })}</span>}
            {a.source.type === 'outside_direct' && <span className="text-muted-foreground"> · {t('activity.source.direct', { name: a.source.contact?.name ?? t('escalations.someone') })}</span>}
            <span className="text-muted-foreground"> · {when(a.createdAt)}</span>
            {a.summary && !hideSummaryFor.includes(a.action) && <span className="block whitespace-pre-wrap text-foreground">{a.summary}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Loads and shows the feed of one record (`space` is a business id, or `general`). */
export function RecordHistory({ space, recordType, recordId, hideSummaryFor }: {
  space: string; recordType: string; recordId: string; hideSummaryFor?: string[];
}) {
  const history = useQuery({
    queryKey: ['activity', recordType, recordId],
    queryFn: () => listActivity(space, { recordType, recordId }),
  });
  return <History items={history.data} hideSummaryFor={hideSummaryFor} />;
}
