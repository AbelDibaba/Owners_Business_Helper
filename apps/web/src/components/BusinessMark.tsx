import type { CSSProperties } from 'react';
import { Bike, Briefcase, Building2, CupSoda, Factory, Landmark, Store, Truck, type LucideIcon } from 'lucide-react';
import type { BusinessColor, BusinessIcon } from '@obh/shared';
import { cn } from '../lib/utils.ts';

// Business colour and icon (Database_Design.md `business.color` / `.icon`). Colours only tell
// businesses apart; they never show status.

export const BUSINESS_ICON_COMPONENTS: Record<BusinessIcon, LucideIcon> = {
  building: Building2, bajaj: Bike, bottle: CupSoda, bank: Landmark, store: Store, truck: Truck, factory: Factory, briefcase: Briefcase,
};

/** CSS variables for one business colour: use with `bg-[var(--biz)]`, `text-[var(--biz)]`, `bg-[var(--biz-tint)]`. */
export const bizStyle = (color: BusinessColor | undefined): CSSProperties =>
  ({ '--biz': `var(--biz-${color ?? 'slate'})`, '--biz-tint': `var(--biz-${color ?? 'slate'}-tint)` }) as CSSProperties;

export function BusinessDot({ color, className }: { color: BusinessColor | undefined; className?: string }) {
  return <span aria-hidden style={bizStyle(color)} className={cn('inline-block size-2.5 shrink-0 rounded-full bg-[var(--biz)]', className)} />;
}

/** The rounded square with the business's icon on its tint. */
export function BusinessIconTile({ color, icon, size = 'md' }: { color?: BusinessColor; icon?: BusinessIcon; size?: 'sm' | 'md' }) {
  const Icon = BUSINESS_ICON_COMPONENTS[icon ?? 'building'] ?? Building2;
  return (
    <span
      aria-hidden
      style={bizStyle(color)}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[10px] bg-[var(--biz-tint)] text-[var(--biz)]', size === 'sm' ? 'size-6 rounded-md' : 'size-10')}
    >
      <Icon className={size === 'sm' ? 'size-3.5' : 'size-5'} strokeWidth={1.75} />
    </span>
  );
}
