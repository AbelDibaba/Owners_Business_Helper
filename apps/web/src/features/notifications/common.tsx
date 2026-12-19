import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Notification } from '@obh/shared';
import { listNotifications } from '../../lib/api.ts';
import { useLiveNotifications } from '../../lib/live.ts';
import { cn } from '../../lib/utils.ts';

// Notifications (PRD ACT-3; API §10, Day 23): the bell with the unread count, and how one
// notification reads and where it leads.

/** The unread count, kept fresh by live pushes (or every 60 s while the live connection is down). */
export function useUnreadCount() {
  const queryClient = useQueryClient();
  const live = useLiveNotifications(() => { void queryClient.invalidateQueries({ queryKey: ['notifications'] }); });
  const unread = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => listNotifications({ unread: true, limit: 1 }).then((r) => r.unreadCount),
    refetchInterval: live ? false : 60_000,
  });
  return unread.data ?? 0;
}

/** The bell in the phone's top bar: opens the Notifications page. */
export function NotificationBell({ className }: { className?: string }) {
  const { t } = useTranslation();
  const count = useUnreadCount();
  const label = count > 0 ? t('notifications.bellUnread', { count }) : t('notifications.title');
  return (
    <Link to="/notifications" aria-label={label} title={label}
      className={cn('relative inline-flex size-10 items-center justify-center rounded-full hover:bg-accent', className)}>
      <Bell aria-hidden className="size-5" strokeWidth={1.75} />
      {count > 0 && (
        <span aria-hidden className="absolute top-1 right-1 min-w-4 rounded-full bg-urgent px-1 text-center text-[10px] leading-4 font-bold text-white dark:text-background">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

/** Where a notification leads: the record its entry is about. */
export function notificationPath(n: Notification): string | null {
  const a = n.activity;
  if (!a) return null;
  const space = n.businessId ?? 'general';
  switch (a.recordType) {
    case 'task': return `/businesses/${space}/tasks/${a.recordId}`;
    case 'escalation': return `/businesses/${space}/escalations/${a.recordId}`;
    case 'money_entry': return `/businesses/${space}/money/${a.recordId}`;
    case 'contact': return `/contacts/${space}/${a.recordId}`;
    case 'pipeline_record': return `/businesses/${space}/shipments/${a.recordId}`;
    case 'purchase_order': return `/businesses/${space}/purchase-orders/${a.recordId}`;
    case 'unit': return `/businesses/${space}/units/${a.recordId}`;
    default: return null;
  }
}
