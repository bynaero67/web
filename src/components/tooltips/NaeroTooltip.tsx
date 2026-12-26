import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroPlacement } from '../../types/ui-system';

export interface NaeroTooltipProps {
  content: ReactNode;
  children: ReactNode;
  placement?: NaeroPlacement;
  delayMs?: number;
  disabled?: boolean;
  className?: string;
}

const PLACEMENT_CLASSES: Record<NaeroPlacement, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2.5',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2.5',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2.5',
};

const ARROW_CLASSES: Record<NaeroPlacement, string> = {
  top: 'top-full left-1/2 -translate-x-1/2 -mt-px border-[#24262B] border-x-transparent border-b-transparent',
  bottom:
    'bottom-full left-1/2 -translate-x-1/2 -mb-px border-[#24262B] border-x-transparent border-t-transparent',
  left: 'left-full top-1/2 -translate-y-1/2 -ml-px border-[#24262B] border-y-transparent border-r-transparent',
  right:
    'right-full top-1/2 -translate-y-1/2 -mr-px border-[#24262B] border-y-transparent border-l-transparent',
};

const OFFSET_MAP: Record<NaeroPlacement, { x?: number; y?: number }> = {
  top: { y: 4 },
  bottom: { y: -4 },
  left: { x: 4 },
  right: { x: -4 },
};

export function NaeroTooltip({
  content,
  children,
  placement = 'top',
  delayMs = 110,
  disabled = false,
  className,
}: NaeroTooltipProps) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const shouldReduce = useReducedMotion();

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  if (!content || disabled) {
    return <>{children}</>;
  }

  const handleOpen = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => setOpen(true), delayMs);
  };

  const handleClose = () => {
    clearTimer();
    setOpen(false);
  };

  const offset = OFFSET_MAP[placement];

  return (
    <span
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={() => {
        clearTimer();
        setOpen(true);
      }}
      onBlur={handleClose}
      aria-describedby={open ? tooltipId : undefined}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.span
            id={tooltipId}
            role="tooltip"
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, ...offset }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.95, ...offset }}
            transition={{ duration: shouldReduce ? 0 : NAERO_TOKENS.timing.tooltip, ease: NAERO_TOKENS.ease }}
            className={cn(
              'pointer-events-none absolute z-[90] whitespace-nowrap rounded-[8px] border border-[#24262B] bg-[#1B1D24]/98 backdrop-blur-md px-2.5 py-1.5 text-[11px] font-medium text-[#F2F1ED] shadow-[0_14px_32px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.06)]',
              PLACEMENT_CLASSES[placement]
            )}
          >
            {content}
            <span
              aria-hidden="true"
              className={cn('absolute w-0 h-0 border-4', ARROW_CLASSES[placement])}
            />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
