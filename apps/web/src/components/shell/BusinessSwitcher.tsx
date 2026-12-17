import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import type { MeResponse } from '@obh/shared';
import { useSelectedBusiness } from '../../lib/selected-business.ts';
import { useBusinessLooks } from '../../lib/businesses.ts';
import { BusinessDot } from '../BusinessMark.tsx';
import { cn } from '../../lib/utils.ts';

/**
 * Business switcher: a pill with the business colour dot(s) and name; "All businesses" is the
 * default. A native <select> underneath, so phones show their own picker and screen readers
 * announce it as a list box.
 */
export function BusinessSwitcher({ me, className }: { me: MeResponse; className?: string }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useSelectedBusiness();
  const looks = useBusinessLooks();
  const current = me.memberships.find((m) => m.businessId === selected);
  const dots = current ? [looks.get(current.businessId)?.color] : me.memberships.slice(0, 3).map((m) => looks.get(m.businessId)?.color);

  return (
    <label className={cn('relative flex h-11 min-w-0 items-center gap-2 rounded-full border bg-card pr-3 pl-3 text-sm font-semibold focus-within:ring-[3px] focus-within:ring-ring/40', className)}>
      <span className="flex gap-0.5">{dots.map((c, i) => <BusinessDot key={i} color={c} />)}</span>
      <span className="truncate">{current?.businessName ?? t('layout.allBusinesses')}</span>
      <ChevronDown aria-hidden className="ml-auto size-4 shrink-0" />
      <select
        aria-label={t('layout.business')}
        className="absolute inset-0 cursor-pointer opacity-0"
        value={selected ?? ''}
        onChange={(e) => setSelected(e.target.value || null)}
      >
        <option value="">{t('layout.allBusinesses')}</option>
        {me.memberships.map((m) => <option key={m.businessId} value={m.businessId}>{m.businessName}</option>)}
      </select>
    </label>
  );
}
