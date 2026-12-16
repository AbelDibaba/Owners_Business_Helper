import { useTranslation } from 'react-i18next';
import type { Escalation } from '@obh/shared';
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
