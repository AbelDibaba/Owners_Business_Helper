import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FOLLOW_LEVELS, type FollowLevel } from '@obh/shared';
import { getFollow, setFollow } from '../lib/api.ts';

/**
 * "Notify me about": all entries, outside parties only, or nothing (PRD ACT-3 and the per-record part of
 * ACT-4; API §10 `/followers`, Day 23). Sits in the History card of each record.
 */
export function FollowControl({ recordType, recordId }: { recordType: string; recordId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const key = ['follow', recordType, recordId];
  const follow = useQuery({ queryKey: key, queryFn: () => getFollow(recordType, recordId) });
  const change = useMutation({
    mutationFn: (level: FollowLevel) => setFollow(recordType, recordId, level),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
  if (!follow.data) return null;
  const id = `follow-${recordId}`;
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{t('follow.label')}</span>
      <select id={id} value={follow.data.level} disabled={change.isPending}
        onChange={(e) => change.mutate(e.target.value as FollowLevel)}
        className="h-9 rounded-lg border bg-background px-2 text-sm">
        {FOLLOW_LEVELS.map((l) => <option key={l} value={l}>{t(`follow.level.${l}`)}</option>)}
      </select>
    </label>
  );
}
