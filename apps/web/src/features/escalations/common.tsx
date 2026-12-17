import { useTranslation } from 'react-i18next';
import { useQueries } from '@tanstack/react-query';
import type { Escalation, MeResponse } from '@obh/shared';
import { listEscalations } from '../../lib/api.ts';
import { Badge } from '../../components/ui.tsx';

/** "250000.00" → "250,000 ETB" (amounts are strings from the API, never floats in storage). */
export function formatMoney(m: { amount: string; currency: string }) {
  const n = Number(m.amount);
  const digits = Number.isInteger(n) ? 0 : 2;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: 2 })} ${m.currency}`;
}

export function PriorityBadge({ priority }: { priority: Escalation['priority'] }) {
  const { t } = useTranslation();
  if (priority === 'normal') return null;
  return <Badge tone={priority === 'urgent' ? 'red' : 'amber'}>{t(`escalations.priorities.${priority}`)}</Badge>;
}

export function StatusBadge({ status }: { status: Escalation['status'] }) {
  const { t } = useTranslation();
  const tone = { open: 'slate', approved: 'emerald', rejected: 'red', converted: 'emerald', closed: 'slate' } as const;
  return <Badge tone={tone[status]}>{t(`escalations.statuses.${status}`)}</Badge>;
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Open escalations waiting for this user's decision, across the businesses where they may decide
 * (or only the one chosen in the switcher): urgent first, then newest. Feeds the Inbox badge and
 * Today's "Waiting for me".
 */
export function useWaitingForMe(me: MeResponse, selected: string | null) {
  const businesses = me.memberships.filter(
    (m) => (!selected || m.businessId === selected) && (m.permissions.includes('*') || m.permissions.includes('escalations.approve')),
  );
  const results = useQueries({
    queries: businesses.map((b) => ({
      queryKey: ['escalations', b.businessId, 'open'],
      queryFn: () => listEscalations(b.businessId, { status: 'open', limit: 100 }),
    })),
  });
  const rank = { urgent: 0, high: 1, normal: 2 } as const;
  const items = results
    .flatMap((r, i) => (r.data?.data ?? []).map((e) => ({ e, businessName: businesses[i]!.businessName })))
    .sort((a, b) => rank[a.e.priority] - rank[b.e.priority] || b.e.createdAt.localeCompare(a.e.createdAt));
  return { items, loading: results.some((r) => r.isPending), error: results.some((r) => r.isError) };
}
