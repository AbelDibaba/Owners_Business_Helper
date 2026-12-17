import * as React from 'react';
import { cn } from '../../lib/utils.ts';

export const inputClass =
  'w-full min-w-0 rounded-[10px] border border-input bg-card px-3 text-base text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:opacity-60 aria-invalid:border-destructive';

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(inputClass, 'h-12', className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(inputClass, 'min-h-24 py-3', className)} {...props} />;
}

/** shadcn/ui NativeSelect: a real <select>, best on phones (native picker). */
export function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return <select data-slot="native-select" className={cn(inputClass, 'h-12 appearance-auto', className)} {...props} />;
}

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label data-slot="label" className={cn('text-sm font-medium text-foreground', className)} {...props} />;
}
