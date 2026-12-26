import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useReducedMotion } from 'motion/react';
import { cn } from '../../lib/designSystem';

interface RippleItem {
  id: number;
  x: number;
  y: number;
  size: number;
}

/**
 * Leak-free, subtle click ripple hook that spawns radial feedback at pointer coordinates
 * and cleans up automatically after the animation finishes.
 * Automatically disables itself when `prefers-reduced-motion` is enabled.
 */
export function useRipple(disabled = false) {
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const shouldReduce = useReducedMotion();
  const nextIdRef = useRef(0);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const triggerRipple = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      if (disabled || shouldReduce) return;
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2.1;
      const isKeyboardClick = e.clientX === 0 && e.clientY === 0;
      const x = isKeyboardClick ? rect.width / 2 : e.clientX - rect.left;
      const y = isKeyboardClick ? rect.height / 2 : e.clientY - rect.top;
      const id = ++nextIdRef.current;

      setRipples((prev) => [...prev.slice(-2), { id, x, y, size }]);

      const timer = window.setTimeout(() => {
        timersRef.current.delete(timer);
        setRipples((prev) => prev.filter((item) => item.id !== id));
      }, 540);
      timersRef.current.add(timer);
    },
    [disabled, shouldReduce]
  );

  return { ripples, triggerRipple };
}

export function RippleLayer({
  ripples,
  tone = 'light',
}: {
  ripples: RippleItem[];
  tone?: 'light' | 'dark';
}) {
  if (ripples.length === 0) return null;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {ripples.map((r) => (
        <span
          key={r.id}
          className={cn('naero-ripple-span', tone === 'dark' && 'naero-ripple-dark')}
          style={{
            left: r.x,
            top: r.y,
            width: r.size,
            height: r.size,
          }}
        />
      ))}
    </span>
  );
}
