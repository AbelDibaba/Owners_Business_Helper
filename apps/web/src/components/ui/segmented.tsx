import { cn } from '../../lib/utils.ts';

/**
 * A row of toggle buttons with one chosen (shadcn/ui Toggle Group look) and the "tap pill glide":
 * the white pill slides to the tapped option. Each option is a button with aria-pressed.
 */
export function Segmented<T extends string>({
  label, value, onChange, options, className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string; count?: number; urgent?: boolean }>;
  className?: string;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div role="group" aria-label={label} className={cn('relative flex rounded-full bg-accent p-1', className)}>
      <span
        aria-hidden
        className="absolute top-1 bottom-1 left-1 rounded-full bg-card shadow-sm transition-transform duration-200 ease-out"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="relative z-10 flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold text-foreground"
        >
          {o.label}
          {o.count ? (
            <span className={cn('min-w-5 rounded-full px-1.5 text-xs leading-5', o.urgent ? 'bg-urgent text-white dark:text-background' : 'bg-muted')}>
              {o.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
