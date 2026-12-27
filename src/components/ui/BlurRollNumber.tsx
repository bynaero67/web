import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/designSystem';

export type BlurRollStyle = 'blur-under' | 'odometer' | 'cascade' | 'slot-roll';
export type BlurRollDirection = 'up' | 'auto';
export type BlurRollUpdateMode = 'all' | 'changed';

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
  /** Delay in seconds between neighboring digits. */
  stagger?: number;
  /** Vertical travel distance as a percentage of digit height. */
  risePercent?: number;
  /** Increment to force a full left-to-right replay. */
  replayKey?: number;
  /** Motion character preset. */
  motionStyle?: BlurRollStyle;
  /** Always emerge from underneath, or flip direction on decrements. */
  direction?: BlurRollDirection;
  /** Animate every digit on every value change, or only digits that changed. */
  updateMode?: BlurRollUpdateMode;
  /** Soft feathered vertical mask so digits emerge out of a haze. */
  softMask?: boolean;
  /** Subtle focus-snap sheen as digits settle onto the baseline. */
  focusFlash?: boolean;
  className?: string;
  digitClassName?: string;
  affixClassName?: string;
}

const DIGIT_RE = /^[0-9]$/;

interface CharSlot {
  key: string;
  char: string;
  isDigit: boolean;
  digitValue: number;
  orderFromLeft: number;
  placeFromRight: number;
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

/**
 * Builds a short vertical sequence of digits ending at `targetDigit`
 * so odometer/blur-under jumps feel like a weighted mechanical reel
 * accelerating through blur and snapping crisp into place.
 */
function buildDigitReel(
  targetDigit: number,
  steps: number,
  movingDown: boolean,
  offsetSeed: number
): number[] {
  const reel: number[] = [];
  for (let i = steps; i >= 1; i--) {
    const raw = movingDown
      ? (targetDigit + i + offsetSeed) % 10
      : (targetDigit - i - offsetSeed + 100) % 10;
    reel.push(raw);
  }
  reel.push(targetDigit);
  return reel;
}

interface ReelDigitProps {
  char: string;
  digitValue: number;
  animKey: string;
  blurPx: number;
  duration: number;
  delay: number;
  risePercent: number;
  movingDown: boolean;
  motionStyle: BlurRollStyle;
  reelSteps: number;
  placeFromRight: number;
  digitClassName?: string;
  focusFlash: boolean;
}

function ReelDigit({
  char,
  digitValue,
  animKey,
  blurPx,
  duration,
  delay,
  risePercent,
  movingDown,
  motionStyle,
  reelSteps,
  placeFromRight,
  digitClassName,
  focusFlash,
}: ReelDigitProps) {
  const effectiveBlur =
    motionStyle === 'slot-roll'
      ? Math.max(0, blurPx * 0.55)
      : motionStyle === 'odometer'
        ? Math.max(0, blurPx * 0.9)
        : blurPx;

  const effectiveDuration =
    motionStyle === 'cascade'
      ? Math.min(1.5, duration * 1.2)
      : motionStyle === 'odometer'
        ? Math.min(1.6, duration * 1.28)
        : motionStyle === 'slot-roll'
          ? Math.max(0.22, duration * 0.72)
          : duration;

  const effectiveRise =
    motionStyle === 'cascade' ? Math.min(145, risePercent * 1.16) : risePercent;

  const enterY = movingDown ? -effectiveRise : effectiveRise;
  const exitY = movingDown ? effectiveRise * 0.78 : -effectiveRise * 0.78;
  const ease =
    motionStyle === 'odometer'
      ? ([0.12, 0.98, 0.22, 1] as const)
      : motionStyle === 'slot-roll'
        ? ([0.2, 0.9, 0.3, 1] as const)
        : ([0.16, 1, 0.3, 1] as const);

  // Use a multi-digit vertical strip for odometer and larger blur-under jumps
  const showReel = reelSteps >= 2 && (motionStyle === 'odometer' || motionStyle === 'blur-under' || motionStyle === 'cascade');

  const reelDigits = useMemo(() => {
    if (!showReel) return null;
    const rawSteps =
      motionStyle === 'odometer'
        ? Math.min(7, reelSteps + Math.min(2, placeFromRight))
        : motionStyle === 'cascade'
          ? Math.min(4, Math.max(2, reelSteps - 1))
          : Math.min(4, reelSteps);
    return buildDigitReel(digitValue, rawSteps, movingDown, placeFromRight % 3);
  }, [showReel, motionStyle, reelSteps, placeFromRight, digitValue, movingDown]);

  const orderedReel = useMemo(() => {
    if (!reelDigits) return null;
    return movingDown ? [...reelDigits].reverse() : reelDigits;
  }, [reelDigits, movingDown]);

  return (
    <span className="inline-grid items-center justify-items-center leading-none overflow-visible relative">
      {/* Invisible sizer ensures exact tabular cell width with zero horizontal jitter */}
      <span
        className={cn(
          'col-start-1 row-start-1 invisible pointer-events-none select-none leading-none',
          digitClassName
        )}
      >
        {char}
      </span>

      <AnimatePresence initial mode="sync">
        {orderedReel ? (
          <motion.span
            key={animKey}
            initial={{
              y: movingDown
                ? `-${((orderedReel.length - 1) / orderedReel.length) * 100}%`
                : '8%',
              opacity: 0,
              filter: effectiveBlur > 0 ? `blur(${effectiveBlur}px)` : 'blur(0px)',
              scale: 0.95,
            }}
            animate={{
              y: movingDown
                ? '0%'
                : `-${((orderedReel.length - 1) / orderedReel.length) * 100}%`,
              opacity: 1,
              filter: 'blur(0px)',
              scale: 1,
            }}
            exit={{
              y: movingDown
                ? '18%'
                : `-${((orderedReel.length - 1) / orderedReel.length) * 100 + 22}%`,
              opacity: 0,
              filter: effectiveBlur > 0 ? `blur(${Math.round(effectiveBlur * 0.8)}px)` : 'blur(0px)',
              scale: 0.95,
              transition: {
                duration: effectiveDuration * 0.38,
                ease: [0.4, 0, 1, 1],
              },
            }}
            transition={{
              y: { duration: effectiveDuration, delay, ease },
              opacity: { duration: effectiveDuration * 0.45, delay, ease: [0.22, 1, 0.36, 1] },
              filter: { duration: effectiveDuration * 0.9, delay: delay + 0.03, ease: [0.16, 1, 0.3, 1] },
              scale: { duration: effectiveDuration * 0.82, delay, ease },
            }}
            className={cn(
              'absolute top-0 left-0 right-0 flex flex-col items-center will-change-[transform,opacity,filter] leading-none',
              digitClassName
            )}
          >
            {orderedReel.map((d, idx) => {
              const isTarget = movingDown ? idx === 0 : idx === orderedReel.length - 1;
              return (
                <span
                  key={idx}
                  className={cn(
                    'leading-none h-[1em] flex items-center justify-center',
                    !isTarget && 'opacity-55'
                  )}
                >
                  {d}
                </span>
              );
            })}
          </motion.span>
        ) : (
          <motion.span
            key={animKey}
            initial={{
              y: `${enterY}%`,
              opacity: 0,
              filter: effectiveBlur > 0 ? `blur(${effectiveBlur}px)` : 'blur(0px)',
              scale: motionStyle === 'slot-roll' ? 0.99 : 0.94,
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
              scale: motionStyle === 'slot-roll' ? 0.99 : 0.95,
              transition: {
                duration: effectiveDuration * 0.54,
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
            {char}
          </motion.span>
        )}
      </AnimatePresence>

      {/* Subtle vertical light veil as digit settles into sharp focus */}
      {focusFlash && (
        <motion.span
          key={`flash-${animKey}`}
          aria-hidden="true"
          initial={{ opacity: 0.45, scaleY: 0.6 }}
          animate={{ opacity: 0, scaleY: 1.15 }}
          transition={{ duration: effectiveDuration * 0.85, delay: delay + effectiveDuration * 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="col-start-1 row-start-1 pointer-events-none w-[1.15em] h-[0.95em] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(242,241,237,0.28),transparent_72%)] will-change-[transform,opacity]"
        />
      )}
    </span>
  );
}

export function BlurRollNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  useGrouping = true,
  compact = false,
  blurPx = 11,
  duration = 0.62,
  stagger = 0.04,
  risePercent = 110,
  replayKey = 0,
  motionStyle = 'blur-under',
  direction = 'up',
  updateMode = 'all',
  softMask = true,
  focusFlash = true,
  className,
  digitClassName,
  affixClassName,
}: BlurRollNumberProps) {
  const shouldReduce = useReducedMotion();
  const prevValueRef = useRef<number>(value);
  const prevReplayRef = useRef<number>(replayKey);
  const [changeSeq, setChangeSeq] = useState<number>(0);

  const isReplay = prevReplayRef.current !== replayKey;
  const isDecrement = value < prevValueRef.current;
  const deltaMagnitude = Math.abs(value - prevValueRef.current);

  useEffect(() => {
    if (prevValueRef.current !== value) {
      setChangeSeq((s) => s + 1);
      prevValueRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    prevReplayRef.current = replayKey;
  }, [replayKey]);

  const formatted = useMemo(
    () => formatDisplayValue(value, { decimals, useGrouping, compact }),
    [value, decimals, useGrouping, compact]
  );

  // Determine reel intensity based on jump magnitude (e.g. 1 -> 1,001 feels grander than +1!)
  const reelSteps = useMemo(() => {
    if (motionStyle === 'slot-roll') return 1;
    if (motionStyle === 'odometer') {
      if (deltaMagnitude >= 1000 || isReplay) return 5;
      if (deltaMagnitude >= 100) return 4;
      if (deltaMagnitude >= 10) return 3;
      return 3;
    }
    if (isReplay) return 3;
    if (deltaMagnitude >= 500) return 4;
    if (deltaMagnitude >= 25) return 3;
    return 1;
  }, [deltaMagnitude, isReplay, motionStyle]);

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
        digitValue: isDigit ? Number(char) : -1,
        orderFromLeft,
        placeFromRight: fromRight,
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

  const effectiveStagger =
    motionStyle === 'cascade'
      ? stagger * 1.45
      : motionStyle === 'odometer'
        ? stagger * 1.15
        : motionStyle === 'slot-roll'
          ? stagger * 0.35
          : stagger;

  const movingDown = direction === 'auto' && isDecrement && !isReplay;
  const waveToken = updateMode === 'all' ? `${replayKey}-${changeSeq}` : `${replayKey}`;

  return (
    <motion.span
      layout
      transition={{ layout: { duration: 0.34, ease: [0.22, 1, 0.36, 1] } }}
      className={cn(
        'inline-flex items-baseline tabular-nums whitespace-nowrap select-text',
        className
      )}
    >
      <span className="sr-only">{fullText}</span>

      {prefix && (
        <motion.span
          layout="position"
          aria-hidden="true"
          className={cn('shrink-0', affixClassName)}
        >
          {prefix}
        </motion.span>
      )}

      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-center overflow-x-visible overflow-y-hidden h-[1.18em] py-[0.09em]',
          softMask &&
            '[mask-image:linear-gradient(to_bottom,transparent_0%,#000_18%,#000_84%,transparent_100%)]'
        )}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {slots.map((slot) => {
            const delay = slot.orderFromLeft * effectiveStagger;

            if (!slot.isDigit) {
              return (
                <motion.span
                  key={slot.key}
                  layout="position"
                  initial={{
                    opacity: 0,
                    y: movingDown ? '-65%' : '65%',
                    filter: blurPx > 0 ? `blur(${Math.round(blurPx * 0.6)}px)` : 'blur(0px)',
                  }}
                  animate={{
                    opacity: 1,
                    y: '0%',
                    filter: 'blur(0px)',
                  }}
                  exit={{
                    opacity: 0,
                    y: movingDown ? '45%' : '-45%',
                    filter: blurPx > 0 ? `blur(${Math.round(blurPx * 0.5)}px)` : 'blur(0px)',
                    transition: { duration: 0.2 },
                  }}
                  transition={{
                    duration: Math.max(0.28, duration * 0.72),
                    delay: Math.max(0, delay - 0.02),
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className={cn('inline-block leading-none will-change-[transform,opacity,filter]', digitClassName)}
                >
                  {slot.char}
                </motion.span>
              );
            }

            const animKey = `${waveToken}-${slot.char}`;

            return (
              <motion.span
                key={slot.key}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.18 } }}
                transition={{ layout: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
                className="inline-flex items-center h-[1em] overflow-visible"
              >
                <ReelDigit
                  char={slot.char}
                  digitValue={slot.digitValue}
                  animKey={animKey}
                  blurPx={blurPx}
                  duration={duration}
                  delay={delay}
                  risePercent={risePercent}
                  movingDown={movingDown}
                  motionStyle={motionStyle}
                  reelSteps={reelSteps}
                  placeFromRight={slot.placeFromRight}
                  digitClassName={digitClassName}
                  focusFlash={focusFlash}
                />
              </motion.span>
            );
          })}
        </AnimatePresence>
      </span>

      {suffix && (
        <motion.span
          layout="position"
          aria-hidden="true"
          className={cn('shrink-0', affixClassName)}
        >
          {suffix}
        </motion.span>
      )}
    </motion.span>
  );
}
