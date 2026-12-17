import { useTranslation } from 'react-i18next';
import type { Activity } from '@obh/shared';
import { Card } from './ui.tsx';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** The activity feed of one record, oldest step at the bottom (PRD ACT-1). `hideSummaryFor` lists actions whose summary is not shown. */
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
            <span className="text-muted-foreground"> · {when(a.createdAt)}</span>
            {a.summary && !hideSummaryFor.includes(a.action) && <span className="block whitespace-pre-wrap text-foreground">{a.summary}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
