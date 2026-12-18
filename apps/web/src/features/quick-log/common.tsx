import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { GENERAL, type MeResponse, type QuickLog, type QuickLogTarget } from '@obh/shared';
import { getModules, listQuickLogs } from '../../lib/api.ts';
import { isOwner } from '../businesses/common.ts';
import { formatMoney } from '../money/common.tsx';
import { spaceName } from '../tasks/common.tsx';

// Shared pieces of the quick log screens (API_Documentation.md §6 "Quick log"; PRD principle 9).
// A "space" is a business id, or "general" for the owner's General space.

const has = (me: MeResponse, businessId: string, permission: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes(permission)));

/** Where this person can write quick logs: businesses with notes.create and Notes on, and General for the owner. */
export function useQuickLogSpaces(me: MeResponse) {
  const { t } = useTranslation();
  const candidates = me.memberships.filter((m) => has(me, m.businessId, 'notes.create'));
  const modules = useQueries({
    queries: candidates.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  return {
    loading: modules.some((q) => q.isPending),
    spaces: [
      ...candidates
        .filter((_, i) => modules[i]?.data?.find((x) => x.module === 'notes')?.enabled ?? false)
        .map((m) => ({ value: m.businessId, label: m.businessName })),
      ...(isOwner(me) ? [{ value: GENERAL, label: t('tasks.general') }] : []),
    ],
  };
}

export const quickLogsKey = (unconverted: boolean) => ['quick-logs', unconverted ? 'waiting' : 'all'];

export function useQuickLogs(unconverted: boolean, enabled = true) {
  return useQuery({ queryKey: quickLogsKey(unconverted), queryFn: () => listQuickLogs({ unconverted: unconverted ? 'true' : 'false' }), enabled });
}

/** The screen of the record a quick log was turned into. */
export function recordPath(to: { recordType: string; recordId: string; businessId: string | null }) {
  const space = to.businessId ?? GENERAL;
  if (to.recordType === 'money_entry') return `/businesses/${space}/money/${to.recordId}`;
  if (to.recordType === 'escalation') return `/businesses/${space}/escalations/${to.recordId}`;
  if (to.recordType === 'unit') return `/businesses/${space}/units/${to.recordId}`;
  return `/businesses/${space}/tasks/${to.recordId}`;
}

export const spaceOf = (log: Pick<QuickLog, 'businessId'>) => log.businessId ?? GENERAL;
export const quickLogPath = (log: Pick<QuickLog, 'businessId' | 'id'>) => `/quick-log/${spaceOf(log)}/${log.id}`;

/** First line of the text, for a title. */
export const firstLine = (text: string) => text.trim().split('\n')[0]!.slice(0, 200);

export function useTargetLabel() {
  const { t } = useTranslation();
  return (target: string) => t(`quickLog.targets.${target as QuickLogTarget}`);
}

/** "12 Dec, 09:30" */
export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One quick log in a list: text, amount, where, who and when, and what it became. */
export function QuickLogRow({ me, log }: { me: MeResponse; log: QuickLog }) {
  const { t } = useTranslation();
  const targetLabel = useTargetLabel();
  return (
    <Link to={quickLogPath(log)} className="flex flex-col gap-1 px-4 py-3 hover:bg-accent">
      <span className="flex items-baseline justify-between gap-3">
        <span className="line-clamp-2 font-medium break-words">{log.text}</span>
        {log.amount && <span className="shrink-0 font-semibold tabular-nums">{formatMoney(log.amount.amount, log.amount.currency)}</span>}
      </span>
      <span className="text-sm text-muted-foreground">
        {[spaceName(me, log.businessId, t), log.author?.name, when(log.createdAt),
          log.fileCount ? t('quickLog.photos', { count: log.fileCount }) : null].filter(Boolean).join(' · ')}
      </span>
      {log.convertedTo && (
        <span className="text-sm font-medium text-done">{t('quickLog.convertedTo', { what: targetLabel(log.convertedTo.recordType) })}</span>
      )}
    </Link>
  );
}
