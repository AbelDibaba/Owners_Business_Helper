import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { Button as UiButton } from './ui/button.tsx';
import { Badge as UiBadge } from './ui/badge.tsx';
import { Card as UiCard } from './ui/card.tsx';
import { Input, NativeSelect } from './ui/input.tsx';
import { cn } from '../lib/utils.ts';

// The app's form and layout pieces, built on shadcn/ui (components/ui). Phone-first: 48 px
// controls, full-width primary buttons on narrow screens.

export function Button({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <UiButton size="lg" className={cn('w-full', className)} {...props} />;
}

export function SecondaryButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <UiButton type="button" variant="outline" className={className} {...props} />;
}

export function Field({ label, hint, id, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; id: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <Input id={id} className={className} {...props} />
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function SelectField({
  label, id, options, className, ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; id: string; options: Array<{ value: string; label: string }> }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <NativeSelect id={id} className={className} {...props}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
    </label>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="rounded-[10px] bg-urgent-tint px-3 py-2 text-sm text-urgent">{children}</p> : null;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <UiCard className={className}>{children}</UiCard>;
}

/** A large tap-friendly checkbox row. */
export function CheckRow({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
      <input type="checkbox" className="size-5 shrink-0 accent-primary" {...props} />
      <span className="flex flex-col">
        <span>{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

const TONES = { slate: 'open', amber: 'high', emerald: 'done', red: 'urgent' } as const;

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <UiBadge tone={TONES[tone]}>{children}</UiBadge>;
}
