import { useTranslation } from 'react-i18next';
import { setLanguage } from '../lib/i18n.ts';

export function LanguageToggle() {
  const { t, i18n } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => setLanguage(i18n.language === 'am' ? 'en' : 'am')}
      className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
    >
      {t('layout.language')}
    </button>
  );
}
