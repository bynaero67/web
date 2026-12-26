import { useRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type HTMLMotionProps,
} from 'motion/react';
import { Check, Loader2 } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { RippleLayer, useRipple } from '../motion/Ripple';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'crimson'
  | 'ghost'
  | 'danger'
  | 'icon'
  | 'premium'
  | 'editorial';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
  success?: boolean;
  successText?: string;
  magnetic?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'ed-btn-wipe-crimson bg-[#F2F1ED] text-[#08090B] border border-[#F2F1ED] hover:text-[#F2F1ED] hover:border-[#B51F32] font-medium uppercase tracking-[0.14em]',
  secondary:
    'bg-transparent text-[#F2F1ED] border border-[#383B42] hover:border-[#F2F1ED] hover:bg-[#141518] font-medium uppercase tracking-[0.14em]',
  crimson:
    'bg-[#B51F32] text-[#F2F1ED] border border-[#B51F32] hover:bg-[#C92A3E] hover:border-[#D8D8D5]/40 font-medium uppercase tracking-[0.14em]',
  premium:
    'ed-btn-wipe-light bg-[#B51F32] text-[#F2F1ED] border border-[#B51F32] hover:text-[#08090B] hover:border-[#F2F1ED] font-medium uppercase tracking-[0.14em]',
  ghost:
    'bg-transparent text-[#92949A] border border-transparent hover:text-[#F2F1ED] uppercase tracking-[0.14em] pb-link-underline',
  danger:
    'bg-[#B51F32]/10 text-[#F2F1ED] border border-[#801C2B] hover:bg-[#B51F32] hover:border-[#B51F32] font-medium uppercase tracking-[0.12em]',
  icon:
    'bg-[#141518] text-[#D8D8D5] border border-[#24262B] hover:border-[#B51F32] hover:text-[#F2F1ED] hover:bg-[#1B1D21]',
  editorial:
    'ed-btn-offset bg-[#0D0E10] text-[#F2F1ED] border border-[#F2F1ED] hover:bg-[#F2F1ED] hover:text-[#08090B] font-medium uppercase tracking-[0.16em]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-[10px] font-mono rounded-none gap-1.5',
  md: 'h-10 px-5 text-[10.5px] font-mono rounded-none gap-2',
  lg: 'h-12 px-7 text-[11px] font-mono rounded-none gap-2.5',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 w-8 p-0 rounded-none',
  md: 'h-10 w-10 p-0 rounded-none',
  lg: 'h-11 w-11 p-0 rounded-none',
};

function canHoverFine(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingText,
  success = false,
  successText,
  magnetic = false,
  disabled,
  className,
  children,
  type = 'button',
  onClick,
  onMouseMove,
  onMouseLeave,
  ...props
}: ButtonProps) {
  const shouldReduce = useReducedMotion();
  const isDisabled = Boolean(disabled || loading);
  const { ripples, triggerRipple } = useRipple(isDisabled);
  const rippleTone = variant === 'primary' ? 'dark' : 'light';

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const magX = useMotionValue(0);
  const magY = useMotionValue(0);
  const springX = useSpring(magX, { stiffness: 320, damping: 24, mass: 0.45 });
  const springY = useSpring(magY, { stiffness: 320, damping: 24, mass: 0.45 });

  const handleMouseMove = (e: MouseEvent<HTMLButtonElement>) => {
    if (magnetic && !shouldReduce && !isDisabled && canHoverFine() && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const ox = (e.clientX - (rect.left + rect.width / 2)) * 0.16;
      const oy = (e.clientY - (rect.top + rect.height / 2)) * 0.16;
      magX.set(Math.max(-5, Math.min(5, ox)));
      magY.set(Math.max(-5, Math.min(5, oy)));
    }
    onMouseMove?.(e);
  };

  const handleMouseLeave = (e: MouseEvent<HTMLButtonElement>) => {
    if (magnetic) {
      magX.set(0);
      magY.set(0);
    }
    onMouseLeave?.(e);
  };

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (isDisabled) return;
    triggerRipple(e);
    onClick?.(e);
  };

  const stateKey = loading ? 'loading' : success ? 'success' : 'content';
  const isAccentCursor = variant === 'primary' || variant === 'crimson' || variant === 'premium';

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-cursor={isAccentCursor ? 'accent' : undefined}
      onClick={handleClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={magnetic && !shouldReduce ? { x: springX, y: springY } : undefined}
      whileHover={shouldReduce || isDisabled || variant === 'ghost' ? undefined : { y: -2 }}
      whileTap={shouldReduce || isDisabled ? undefined : { scale: 0.975, y: 0 }}
      transition={shouldReduce ? { duration: 0 } : NAERO_TOKENS.spring.tactile}
      className={cn(
        'group relative inline-flex items-center justify-center whitespace-nowrap shrink-0 select-none cursor-pointer',
        variant !== 'editorial' && variant !== 'ghost' && 'overflow-hidden',
        'transition-[color,background-color,border-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#08090B]',
        'disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        variant === 'icon' ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size],
        className
      )}
      {...(props as HTMLMotionProps<'button'>)}
    >
      {variant !== 'editorial' && variant !== 'ghost' && (
        <RippleLayer ripples={ripples} tone={rippleTone} />
      )}
      <AnimatePresence mode="wait" initial={false}>
        {stateKey === 'loading' ? (
          <motion.span
            key="loading"
            initial={shouldReduce ? false : { opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
            transition={{ duration: NAERO_TOKENS.timing.micro, ease: NAERO_TOKENS.ease }}
            className="relative z-10 inline-flex items-center justify-center gap-2"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
            {loadingText ? <span>{loadingText}</span> : children}
          </motion.span>
        ) : stateKey === 'success' ? (
          <motion.span
            key="success"
            initial={shouldReduce ? false : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
            className="relative z-10 inline-flex items-center justify-center gap-2"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.4] shrink-0" aria-hidden="true" />
            {successText ? <span>{successText}</span> : children}
          </motion.span>
        ) : (
          <motion.span
            key="content"
            initial={shouldReduce ? false : { opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 2 }}
            transition={{ duration: NAERO_TOKENS.timing.micro, ease: NAERO_TOKENS.ease }}
            className="relative z-10 inline-flex items-center justify-center gap-2"
          >
            {children}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
