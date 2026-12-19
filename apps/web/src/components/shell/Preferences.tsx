import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Languages, Moon } from 'lucide-react';
import { setLanguage } from '../../lib/i18n.ts';
import { updateMyLanguage } from '../../lib/api.ts';
import { useTheme } from '../../lib/theme.ts';
import { Switch } from '../ui/switch.tsx';

/** Language and dark mode rows (More page, laptop sidebar). Dark mode is saved on this device. */
export function Preferences() {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useTheme();
  const queryClient = useQueryClient();
  return (
    <>
      <div className="flex min-h-12 items-center gap-3">
        <Languages aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
        <span className="flex-1">{t('more.language')}</span>
        <button
          type="button"
          onClick={() => {
            const next = i18n.language === 'am' ? 'en' : 'am';
            setLanguage(next);
            // Saved to the profile too, so Telegram messages come in the same language (Day 24).
            void updateMyLanguage(next).then((me) => queryClient.setQueryData(['me'], me)).catch(() => {});
          }}
          className="h-10 rounded-full border border-input px-4 text-sm font-semibold hover:bg-accent"
        >
          {t('layout.language')}
        </button>
      </div>
      <label className="flex min-h-12 items-center gap-3">
        <Moon aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} />
        <span className="flex-1">{t('more.darkMode')}</span>
        <Switch checked={theme === 'dark'} onCheckedChange={(on) => setTheme(on ? 'dark' : 'light')} aria-label={t('more.darkMode')} />
      </label>
    </>
  );
}
