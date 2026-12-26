import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BRAND } from '../../lib/brand';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

interface ShatterLogoProps {
  size?: 'xs' | 'sm' | 'lg';
  interactive?: boolean;
  variant?: 'crimson' | 'light' | 'dark';
  className?: string;
}

/**
 * Official NAERO red angular emblem rendered directly from the uploaded
 * transparent PNG source of truth without redrawing or distortion.
 */
export function ShatterLogo({
  size = 'lg',
  interactive = false,
  variant = 'crimson',
  className = '',
}: ShatterLogoProps) {
  const [imgError, setImgError] = useState(false);
  const shouldReduce = useReducedMotion();

  const dimensions =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
        ? 'w-7 h-7'
        : 'w-28 h-28 sm:w-36 sm:h-36';

  if (imgError) {
    return (
      <div
        className={cn(
          'flex items-center justify-center font-display font-bold tracking-tight select-none shrink-0',
          variant === 'light'
            ? 'text-[#F2F1ED]'
            : variant === 'dark'
              ? 'text-[#08090B]'
              : 'text-[#B51F32]',
          dimensions,
          className
        )}
      >
        <span className={size === 'lg' ? 'text-4xl' : 'text-sm'}>N</span>
      </div>
    );
  }

  return (
    <motion.div
      whileHover={interactive && !shouldReduce ? { scale: 1.05, opacity: 0.92 } : undefined}
      transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
      className={cn(
        'relative flex items-center justify-center select-none shrink-0 aspect-square',
        dimensions,
        className
      )}
    >
      <img
        src={BRAND.logoSrc}
        alt={`${BRAND.name} logo`}
        draggable={false}
        decoding="async"
        onError={() => setImgError(true)}
        className={cn(
          'w-full h-full object-contain pointer-events-none select-none transition-opacity duration-200',
          variant === 'light' && 'brightness-0 invert',
          variant === 'dark' && 'brightness-0'
        )}
      />
    </motion.div>
  );
}

/**
 * Clean official emblem presentation kept as export alias for compatibility.
 */
export function ChromeMovingLogo() {
  return (
    <div className="flex items-center justify-center mx-auto mb-6">
      <ShatterLogo size="lg" interactive />
    </div>
  );
}
