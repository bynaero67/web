import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/designSystem';

export type BlurRollStyle = 'blur-under' | 'cascade' | 'slot-roll';
export type BlurRollDirection = 'up' | 'auto';

export interface BlurRollNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  useGrouping?: boolean;
  compact?: boolean;
  /** Peak blur radius in pixels while digits emerge from underneath. */
  blurPx?: number;
  /** Duration in seconds for each digit settle. */
  duration?: number;
  /** Delay in seconds between neighboring digits on wave/replay reveals. */
  stagger?: number;
  /** Vertical travel distance as a percentage of digit height. */
  risePercent?: number;
  /** Increment to force a full left-to-right blur-from-under replay. */
  replayKey?: number;
  /** Motion character preset. */
  motionStyle?: BlurRollStyle;
  /** Always emerge from underneath, or flip direction on decrements. */
  direction?: BlurRollDirection;
  /** Soft feathered vertical mask so digits emerge out of a haze. */
  softMask?: boolean;
  className?: string;
  digitClassName?: string;
  affixClassName?: string;
}

const DIGIT_RE = /^[0-9]$/;

interface CharSlot {
  key: string;
  char: string;
  isDigit: boolean;
  orderFromLeft: number;
}

function formatDisplayValue(
  value: number,
  options: {
    decimals: number;
    useGrouping: boolean;
    compact: boolean;
  }
): string {
  const safeValue = Number.isFinite(value) ? value : 0;
  if (options.compact) {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: Math.max(options.decimals, 1),
    }).format(safeValue);
  }
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: options.decimals,
    maximumFractionDigits: options.decimals,
    useGrouping: options.useGrouping,
  }).format(safeValue);
}

export function BlurRollNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  useGrouping = true,
  compact = false,
  blurPx = 10,
  duration = 0.56,
  stagger = 0.036,
  risePercent = 105,
  replayKey = 0,
  motionStyle = 'blur-under',
  direction = 'up',
  softMask = true,
  className,
  digitClassName,
  affixClassName,
}: BlurRollNumberProps) {
  const shouldReduce = useReducedMotion();
  const prevValueRef = useRef<number>(value);
  const prevReplayRef = useRef<number>(replayKey);

  const isReplay = prevReplayRef.current !== replayKey;
  const isDecrement = value < prevValueRef.current;

  useEffect(() => {
    prevValueRef.current = value;
  }, [value]);

  useEffect(() => {
    prevReplayRef.current = replayKey;
  }, [replayKey]);

  const formatted = useMemo(
    () => formatDisplayValue(value, { decimals, useGrouping, compact }),
    [value, decimals, useGrouping, compact]
  );

  // Right-anchored keys so unchanged leading digits remain rock-steady on increments.
  const slots = useMemo<CharSlot[]>(() => {
    const chars = Array.from(formatted);
    const total = chars.length;
    let digitOrder = 0;
    return chars.map((char, idx) => {
      const fromRight = total - 1 - idx;
      const isDigit = DIGIT_RE.test(char);
      const orderFromLeft = isDigit ? digitOrder++ : digitOrder;
      return {
        key: isDigit ? `d-${fromRight}` : `s-${fromRight}-${char}`,
        char,
        isDigit,
        orderFromLeft,
      };
    });
  }, [formatted]);

  const fullText = `${prefix}${formatted}${suffix}`;

  if (shouldReduce) {
    return (
      <span className={cn('inline-flex items-baseline tabular-nums whitespace-nowrap', className)}>
        {prefix && <span className={affixClassName}>{prefix}</span>}
        <span className={digitClassName}>{formatted}</span>
        {suffix && <span className={affixClassName}>{suffix}</span>}
      </span>
    );
  }

  const effectiveBlur = motionStyle === 'slot-roll' ? Math.max(0, blurPx * 0.55) : blurPx;
  const effectiveDuration =
    motionStyle === 'cascade'
      ? Math.min(1.4, duration * 1.2)
      : motionStyle === 'slot-roll'
        ? Math.max(0.2, duration * 0.72)
        : duration;
  const effectiveRise = motionStyle === 'cascade' ? Math.min(140, risePercent * 1.15) : risePercent;
  const effectiveStagger =
    motionStyle === 'cascade'
      ? stagger * 1.45
      : motionStyle === 'slot-roll'
        ? stagger * 0.35
        : stagger;

  const movingDown = direction === 'auto' && isDecrement && !isReplay;
  const enterY = movingDown ? -effectiveRise : effectiveRise;
  const exitY = movingDown ? effectiveRise * 0.72 : -effectiveRise * 0.72;
  const ease =
    motionStyle === 'slot-roll'
      ? ([0.2, 0.9, 0.3, 1] as const)
      : ([0.16, 1, 0.3, 1] as const);

  return (
    <span
      className={cn(
        'inline-flex items-baseline tabular-nums whitespace-nowrap select-text',
        className
      )}
    >
      <span className="sr-only">{fullText}</span>

      {prefix && (
        <span
          aria-hidden="true"
          className={cn('shrink-0', affixClassName)}
        >
          {prefix}
        </span>
      )}

      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-baseline overflow-x-visible overflow-y-hidden py-[0.18em] -my-[0.18em]',
          softMask &&
            '[mask-image:linear-gradient(to_bottom,transparent_0%,#000_20%,#000_82%,transparent_100%)]'
        )}
      >
        {slots.map((slot) => {
          if (!slot.isDigit) {
            return (
              <span
                key={slot.key}
                className={cn('inline-block leading-none', digitClassName)}
              >
                {slot.char}
              </span>
            );
          }

          const digitKey = `${replayKey}-${slot.char}`;
          const delay = slot.orderFromLeft * effectiveStagger;

          return (
            <span
              key={slot.key}
              className="inline-grid items-center justify-items-center leading-none overflow-visible"
            >
              {/* Invisible sizer ensures strict tabular width with zero horizontal jitter */}
              <span
                className={cn(
                  'col-start-1 row-start-1 invisible pointer-events-none select-none leading-none',
                  digitClassName
                )}
              >
                {slot.char}
              </span>

              <AnimatePresence initial mode="sync">
                <motion.span
                  key={digitKey}
                  initial={{
                    y: `${enterY}%`,
                    opacity: 0,
                    filter: effectiveBlur > 0 ? `blur(${effectiveBlur}px)` : 'blur(0px)',
                    scale: motionStyle === 'slot-roll' ? 0.99 : 0.95,
                  }}
                  animate={{
                    y: '0%',
                    opacity: 1,
                    filter: 'blur(0px)',
                    scale: 1,
                  }}
                  exit={{
                    y: `${exitY}%`,
                    opacity: 0,
                    filter: effectiveBlur > 0 ? `blur(${Math.round(effectiveBlur * 0.72)}px)` : 'blur(0px)',
                    scale: motionStyle === 'slot-roll' ? 0.99 : 0.96,
                    transition: {
                      duration: effectiveDuration * 0.62,
                      ease: [0.4, 0, 1, 1],
                    },
                  }}
                  transition={{
                    duration: effectiveDuration,
                    delay,
                    ease,
                  }}
                  className={cn(
                    'col-start-1 row-start-1 will-change-[transform,opacity,filter] leading-none',
                    digitClassName
                  )}
                >
                  {slot.char}
                </motion.span>
              </AnimatePresence>
            </span>
          );
        })}
      </span>

      {suffix && (
        <span
          aria-hidden="true"
          className={cn('shrink-0', affixClassName)}
        >
          {suffix}
        </span>
      )}
    </span>
  );
}
