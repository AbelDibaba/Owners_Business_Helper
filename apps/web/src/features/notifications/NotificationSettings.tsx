import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import type { NotificationPrefs, TelegramLink } from '@obh/shared';
import { createTelegramLink, disconnectTelegram, getNotificationPrefs, setNotificationPrefs } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { Input, Label } from '../../components/ui/input.tsx';
import { Switch } from '../../components/ui/switch.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';

const KEY = ['notification-prefs'];

/**
 * The person's notification settings (Day 24; API §10 `/notification-preferences`, §2 `/me/telegram-link`):
 * connect Telegram with a one-time link, send to Telegram on or off, and quiet hours.
 */
export function NotificationSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [link, setLink] = useState<TelegramLink | null>(null);
  const prefs = useQuery({
    queryKey: KEY,
    queryFn: getNotificationPrefs,
    // While the person is in Telegram tapping Start, check every 3 seconds whether it is linked.
    refetchInterval: (q) => (link && !q.state.data?.telegram.linked ? 3_000 : false),
  });
  const saved = (p: NotificationPrefs) => {
    queryClient.setQueryData(KEY, p);
    if (p.telegram.linked) setLink(null);
  };
  const connect = useMutation({ mutationFn: createTelegramLink, onSuccess: setLink });
  const disconnect = useMutation({ mutationFn: disconnectTelegram, onSuccess: saved });
  const save = useMutation({ mutationFn: setNotificationPrefs, onSuccess: saved });

  const linkedNow = !!prefs.data?.telegram.linked;
  useEffect(() => { if (linkedNow) setLink(null); }, [linkedNow]);

  const p = prefs.data;
  if (!p) return null;
  const linked = p.telegram.linked;

  return (
    <Card className="flex flex-col gap-4">
      <h2 id="notification-settings" className="text-lg font-semibold">{t('notifications.settings.title')}</h2>

      <div className="flex flex-wrap items-center gap-3">
        <Send aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
        <span className="flex-1 font-medium">
          {t('notifications.settings.telegram')}
          <span className="block text-sm font-normal text-muted-foreground" role="status">
            {linked ? t('notifications.settings.linked') : t('notifications.settings.notLinked')}
          </span>
        </span>
        {linked ? (
          <SecondaryButton
            disabled={disconnect.isPending}
            onClick={async () => {
              if (await confirm({
                title: t('notifications.settings.disconnectTitle'),
                description: t('notifications.settings.disconnectBody'),
                confirmLabel: t('notifications.settings.disconnect'),
                destructive: true,
              })) disconnect.mutate();
            }}
          >
            {t('notifications.settings.disconnect')}
          </SecondaryButton>
        ) : p.telegram.bot && (
          <Button disabled={connect.isPending} onClick={() => connect.mutate()}>{t('notifications.settings.connect')}</Button>
        )}
      </div>
      {!linked && !p.telegram.bot && <p className="text-sm text-muted-foreground">{t('notifications.settings.notSetUp')}</p>}
      {link && !linked && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted p-3">
          <a href={link.url} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">
            {t('notifications.settings.openBot')}
          </a>
          <span className="text-sm text-muted-foreground">{t('notifications.settings.waiting')}</span>
        </div>
      )}
      {connect.isError && <ErrorText>{t('notifications.settings.notSetUp')}</ErrorText>}

      {linked && (
        <label className="flex min-h-12 items-center gap-3">
          <span className="flex-1">{t('notifications.settings.send')}</span>
          <Switch
            checked={p.telegram.enabled}
            disabled={save.isPending}
            aria-label={t('notifications.settings.send')}
            onCheckedChange={(on) => save.mutate({ telegramEnabled: on, quietHours: p.quietHours })}
          />
        </label>
      )}

      <QuietHours prefs={p} pending={save.isPending} onSave={(quietHours) => save.mutate({ telegramEnabled: p.telegram.enabled, quietHours })} />
      {save.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
      {save.isSuccess && <p role="status" className="text-sm text-muted-foreground">{t('saved')}</p>}
    </Card>
  );
}

function QuietHours({ prefs, pending, onSave }: {
  prefs: NotificationPrefs;
  pending: boolean;
  onSave: (q: NotificationPrefs['quietHours']) => void;
}) {
  const { t } = useTranslation();
  const [on, setOn] = useState(!!prefs.quietHours);
  const [from, setFrom] = useState(prefs.quietHours?.from ?? '22:00');
  const [to, setTo] = useState(prefs.quietHours?.to ?? '07:00');
  const changed = on !== !!prefs.quietHours || (on && (from !== prefs.quietHours?.from || to !== prefs.quietHours?.to));
  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-12 items-center gap-3">
        <span className="flex-1">{t('notifications.settings.quiet')}</span>
        <Switch checked={on} onCheckedChange={setOn} aria-label={t('notifications.settings.quiet')} />
      </label>
      {on && (
        <div className="flex gap-3">
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor="quiet-from">{t('notifications.settings.from')}</Label>
            <Input id="quiet-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor="quiet-to">{t('notifications.settings.to')}</Label>
            <Input id="quiet-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
      )}
      <p className="text-sm text-muted-foreground">{t('notifications.settings.quietHint')}</p>
      {changed && (
        <Button disabled={pending || (on && (!from || !to || from === to))} onClick={() => onSave(on ? { from, to } : null)}>
          {t('save')}
        </Button>
      )}
    </div>
  );
}
