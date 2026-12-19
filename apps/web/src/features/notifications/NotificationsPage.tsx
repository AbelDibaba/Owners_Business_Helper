import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Notification } from '@obh/shared';
import { listNotifications, readAllNotifications, readNotification } from '../../lib/api.ts';
import { Card, SecondaryButton } from '../../components/ui.tsx';
import { notificationPath } from './common.tsx';
import { NotificationSettings } from './NotificationSettings.tsx';
import { cn } from '../../lib/utils.ts';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Your notifications, newest first; tapping one marks it read and opens its record (Day 23). */
export function NotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['notifications', 'list'],
    queryFn: ({ pageParam }) => listNotifications({ limit: 30, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ mutationFn: readAllNotifications, onSuccess: refresh });
  const items = list.data?.pages.flatMap((p) => p.data) ?? [];
  const unread = list.data?.pages[0]?.unreadCount ?? 0;

  async function open(n: Notification) {
    if (!n.readAt) { await readNotification(n.id).catch(() => null); void refresh(); }
    const to = notificationPath(n);
    if (to) navigate(to);
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[22px] leading-7 font-bold">{t('notifications.title')}</h1>
          {list.data && <p className="text-sm text-muted-foreground">{t('notifications.unreadCount', { count: unread })}</p>}
        </div>
        {unread > 0 && (
          <SecondaryButton disabled={readAll.isPending} onClick={() => readAll.mutate()}>{t('notifications.readAll')}</SecondaryButton>
        )}
      </div>
      {list.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {list.isError && <p className="text-urgent">{t('loadFailed')}</p>}
      {list.isSuccess && items.length === 0 && <Card>{t('notifications.none')}</Card>}
      {items.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card" aria-label={t('notifications.title')}>
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => void open(n)}
                className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-accent', !n.readAt && 'bg-accent/40')}>
                <span aria-hidden className={cn('mt-2 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-link')} />
                <span className="min-w-0 flex-1">
                  <NotificationText n={n} />
                  <span className="block text-xs text-muted-foreground">
                    {[n.businessName, when(n.createdAt), !n.readAt && t('notifications.unread')].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <SecondaryButton disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('notifications.more')}</SecondaryButton>
      )}
      <p className="text-sm text-muted-foreground">{t('notifications.followHint')}</p>
      <NotificationSettings />
    </section>
  );
}

/** "Kidus Clearing recorded a stage — At Modjo", in the app's language; the stored title otherwise. */
function NotificationText({ n }: { n: Notification }) {
  const { t } = useTranslation();
  const a = n.activity;
  if (!a) return <span className="block">{n.title}</span>;
  const who = a.source.type === 'outside_direct' ? a.source.contact?.name ?? a.actor?.name : a.actor?.name;
  return (
    <span className="block">
      <span className="font-medium">{who ?? t('escalations.someone')}</span>{' '}
      {t(`activity.${a.action}`, { defaultValue: a.action.replace(/_/g, ' ') })}
      {a.source.type === 'outside_by_phone' && <span className="text-muted-foreground"> · {t('activity.source.byPhone', { name: a.source.contact?.name ?? '' })}</span>}
      {a.summary && <span className="block text-sm text-muted-foreground">{a.summary}</span>}
    </span>
  );
}
