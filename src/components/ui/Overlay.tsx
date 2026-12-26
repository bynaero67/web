import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: DialogProps) {
  const shouldReduce = useReducedMotion();
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    }, 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      prevFocusRef.current?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
            onClick={onClose}
            className="fixed inset-0 bg-[#08090B]/86 backdrop-blur-md"
          />

          <motion.div
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.975, y: 8 }}
            transition={{ duration: NAERO_TOKENS.timing.modal, ease: NAERO_TOKENS.ease }}
            className={cn(
              'relative z-10 w-full max-h-[calc(100dvh-2rem)] flex flex-col rounded-[2px] bg-[#141518] border border-[#383B42] shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)] overflow-hidden',
              maxWidthClass
            )}
          >
            <div className="h-[1px] w-full bg-gradient-to-r from-[#B51F32] via-[#383B42] to-transparent shrink-0" aria-hidden="true" />
            <div className="px-4 sm:px-6 py-4 border-b border-[#24262B] flex items-start justify-between gap-4 shrink-0">
              <div>
                <h2 className="font-display text-lg font-medium tracking-[-0.02em] text-[#F2F1ED]">
                  {title}
                </h2>
                {subtitle && <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">{subtitle}</p>}
              </div>
              <motion.button
                ref={closeBtnRef}
                type="button"
                whileHover={shouldReduce ? undefined : { rotate: 90 }}
                whileTap={shouldReduce ? undefined : { scale: 0.9 }}
                transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
                onClick={onClose}
                aria-label="Close dialog"
                className="w-8 h-8 shrink-0 rounded-[2px] border border-[#24262B] bg-[#0D0E10] text-[#92949A] hover:text-[#F2F1ED] hover:border-[#B51F32] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]"
              >
                <X className="w-3.5 h-3.5" />
              </motion.button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface TooltipProps {
  content: string;
  children: ReactNode;
}

export function Tooltip({ content, children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const shouldReduce = useReducedMotion();

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.div
            role="tooltip"
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 3, scale: 0.96 }}
            transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
            className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-[2px] bg-[#F2F1ED] border border-[#08090B] font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#08090B] whitespace-nowrap z-50"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface TabItem<T extends string> {
  id: T;
  label: string;
}

interface TabsProps<T extends string> {
  items: Array<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  className?: string;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  className,
}: TabsProps<T>) {
  const shouldReduce = useReducedMotion();
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center gap-1 p-1 rounded-[2px] bg-[#0D0E10] border border-[#24262B]',
        className
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <motion.button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            whileTap={shouldReduce ? undefined : { scale: 0.97 }}
            onClick={() => onChange(item.id)}
            className={cn(
              'relative px-4 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] rounded-[1px] whitespace-nowrap shrink-0 transition-colors cursor-pointer',
              active ? 'text-[#F2F1ED]' : 'text-[#666A73] hover:text-[#D8D8D5]'
            )}
          >
            {active && (
              <motion.span
                layoutId={shouldReduce ? undefined : layoutId}
                transition={NAERO_TOKENS.spring.snappy}
                className="absolute inset-0 rounded-[1px] bg-[#1B1D21] border-b border-[#B51F32]"
              />
            )}
            <span className="relative z-10">{item.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
