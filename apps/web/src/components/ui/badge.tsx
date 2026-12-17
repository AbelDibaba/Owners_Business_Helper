import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils.ts';

// Status colours carry meaning only (style guide); a badge always says its meaning in words too.
export const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap', {
  variants: {
    tone: {
      open: 'bg-open-tint text-open',
      urgent: 'bg-urgent-tint text-urgent',
      high: 'bg-high-tint text-high',
      done: 'bg-done-tint text-done',
      pending: 'border border-dashed border-pending text-muted-foreground',
    },
  },
  defaultVariants: { tone: 'open' },
});

export function Badge({ className, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}
