import { motion, useReducedMotion } from 'motion/react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

interface LoaderProps {
  size?: number;
  label?: string;
  className?: string;
}

/**
 * Compact geometric loader for inline operations (graphite + off-white).
 */
export function NaeroMinimalLoader({
  size = 16,
  label = 'Loading',
  className,
}: LoaderProps) {
  const shouldReduce = useReducedMotion();

  return (
    <span
      role="status"
      aria-label={label}
      className={cn('inline-flex items-center justify-center shrink-0', className)}
      style={{ width: size, height: size }}
    >
      <motion.span
        aria-hidden="true"
        animate={shouldReduce ? undefined : { rotate: 360 }}
        transition={
          shouldReduce
            ? undefined
            : { duration: 1.05, repeat: Infinity, ease: 'linear' }
        }
        className="block w-full h-full border border-[#383B42] border-t-[#F2F1ED] border-r-[#92949A]"
      />
    </span>
  );
}

/**
 * Distinctive NAERO-inspired geometric loader with subtle crimson detail.
 * Used for longer operations or centered panel states.
 */
export function NaeroPremiumLoader({
  size = 36,
  label = 'Loading',
  className,
}: LoaderProps) {
  const shouldReduce = useReducedMotion();

  return (
    <span
      role="status"
      aria-label={label}
      className={cn('relative inline-flex items-center justify-center shrink-0', className)}
      style={{ width: size, height: size }}
    >
      <motion.span
        aria-hidden="true"
        animate={shouldReduce ? undefined : { rotate: 360 }}
        transition={
          shouldReduce
            ? undefined
            : { duration: 2.2, repeat: Infinity, ease: 'linear' }
        }
        className="absolute inset-0 border border-[#24262B] border-t-[#F2F1ED]/85"
      />
      <motion.span
        aria-hidden="true"
        animate={shouldReduce ? undefined : { rotate: -360 }}
        transition={
          shouldReduce
            ? undefined
            : { duration: 1.45, repeat: Infinity, ease: 'linear' }
        }
        className="absolute inset-[22%] border border-[#383B42] border-b-[#B51F32]"
      />
      <motion.span
        aria-hidden="true"
        animate={shouldReduce ? undefined : { opacity: [0.45, 1, 0.45], scale: [0.85, 1, 0.85] }}
        transition={
          shouldReduce
            ? undefined
            : { duration: 1.4, repeat: Infinity, ease: NAERO_TOKENS.ease }
        }
        className="block w-[4px] h-[4px] bg-[#B51F32]"
      />
    </span>
  );
}

/**
 * Compact inline loader reserved with fixed width/height to prevent layout shift.
 */
export function NaeroInlineLoader({
  label = 'Loading',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn('inline-flex items-center gap-2 text-xs text-[#92949A]', className)}
    >
      <NaeroMinimalLoader size={12} label={label} />
    </span>
  );
}

export type SkeletonVariant = 'text' | 'image' | 'profile' | 'row' | 'card';

interface NaeroSkeletonProps {
  variant?: SkeletonVariant;
  className?: string;
  lines?: number;
}

/**
 * Unified dark graphite shimmer skeleton placeholder matching NAERO geometry.
 */
export function NaeroSkeleton({
  variant = 'text',
  className,
  lines = 2,
}: NaeroSkeletonProps) {
  if (variant === 'image') {
    return (
      <div
        aria-hidden="true"
        className={cn('naero-skeleton border border-[#24262B] bg-[#141518]', className)}
      />
    );
  }

  if (variant === 'profile') {
    return (
      <div aria-hidden="true" className={cn('flex items-center gap-3', className)}>
        <div className="naero-skeleton h-10 w-10 shrink-0 border border-[#24262B]" />
        <div className="flex-1 space-y-2 min-w-0">
          <div className="naero-skeleton h-3 w-1/3" />
          <div className="naero-skeleton h-2.5 w-1/2" />
        </div>
      </div>
    );
  }

  if (variant === 'row') {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'flex items-center justify-between gap-4 border border-[#24262B] bg-[#0D0E10] px-4 py-3',
          className
        )}
      >
        <div className="naero-skeleton h-3.5 w-1/3" />
        <div className="naero-skeleton h-3 w-16" />
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div
        aria-hidden="true"
        className={cn('naero-skeleton border border-[#24262B] bg-[#141518]', className)}
      />
    );
  }

  return (
    <div aria-hidden="true" className={cn('space-y-2', className)}>
      {Array.from({ length: Math.max(1, lines) }).map((_, i) => (
        <div
          key={i}
          className={cn(
            'naero-skeleton h-3',
            i === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full'
          )}
        />
      ))}
    </div>
  );
}
