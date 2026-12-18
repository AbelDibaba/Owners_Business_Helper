import { useTranslation } from 'react-i18next';
import { formatEthiopian } from '@obh/shared';

// Important dates in both calendars (agreed on Day 22): Gregorian first, the Ethiopian date next to it,
// in both languages, e.g. "18 Dec 2026 · Tahsas 9, 2019" / "… · ታኅሣሥ 9 ቀን 2019". Used for Today's
// date, due dates, money days, stage dates and expiry dates; other dates stay Gregorian.
type Opts = { weekday?: boolean; year?: boolean };

export function bothDays(day: string, lang: string, opts: Opts = {}) {
  const year = opts.year ?? true;
  const gregorian = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    ...(opts.weekday ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'short', ...(year ? { year: 'numeric' as const } : {}),
  });
  return `${gregorian} · ${formatEthiopian(day, lang === 'am' ? 'am' : 'en', { withYear: year })}`;
}

/** `day(ymd)` → "18 Dec 2026 · Tahsas 9, 2019" in the current language. */
export function useBothDays() {
  const { i18n } = useTranslation();
  return (day: string, opts?: Opts) => bothDays(day, i18n.language, opts);
}
