import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/utils.ts';
import { buttonVariants } from './button.tsx';

/**
 * Hold-to-confirm (design: HoldButton). The action runs only after the button is held for
 * `duration` ms with a finger, the mouse, or Enter / Space; letting go earlier cancels. The fill
 * shows progress, and a live message tells screen-reader users to keep holding.
 */
export function HoldButton({
  onConfirm, children, holdingText, hint, duration = 1000, disabled, className, variant = 'default',
}: {
  onConfirm: () => void;
  children: ReactNode;
  holdingText: string;
  hint: string;
  duration?: number;
  disabled?: boolean;
  className?: string;
  variant?: 'default' | 'destructive';
}) {
  const [progress, setProgress] = useState(0);
  const start = useRef<number | null>(null);
  const frame = useRef(0);
  const hintId = useRef(`hold-hint-${Math.random().toString(36).slice(2)}`).current;

  const stop = () => {
    cancelAnimationFrame(frame.current);
    start.current = null;
    setProgress(0);
  };
  const begin = () => {
    if (disabled || start.current !== null) return;
    start.current = performance.now();
    const tick = (now: number) => {
      if (start.current === null) return;
      const p = Math.min(1, (now - start.current) / duration);
      setProgress(p);
      if (p >= 1) {
        start.current = null;
        setProgress(0);
        onConfirm();
      } else frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      if (!ev.repeat) begin();
    }
  };
  const onKeyUp = (ev: KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ') stop();
  };

  const holding = progress > 0;
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-describedby={hintId}
        onPointerDown={(ev) => { ev.currentTarget.setPointerCapture?.(ev.pointerId); begin(); }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={stop}
        onContextMenu={(ev) => ev.preventDefault()}
        className={cn(buttonVariants({ variant, size: 'lg' }), 'relative w-full touch-none overflow-hidden select-none', className)}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 bg-white/25 dark:bg-black/25" style={{ width: `${progress * 100}%` }} />
        <span className="relative">{holding ? holdingText : children}</span>
      </button>
      <span id={hintId} className="sr-only" aria-live="polite">{holding ? holdingText : hint}</span>
    </>
  );
}
