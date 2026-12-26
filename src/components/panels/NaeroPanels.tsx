import { useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroPlacement } from '../../types/ui-system';

export interface NaeroPanelProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function NaeroPanel({ title, subtitle, actions, children, className }: NaeroPanelProps) {
  return (
    <section
      className={cn(
        'relative rounded-[14px] border border-[#24262B] bg-gradient-to-b from-[#141518]/92 to-[#171920]/96 overflow-hidden shadow-[0_16px_38px_-22px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(241, 239, 233,0.05)]',
        className
      )}
    >
      {(title || subtitle || actions) && (
        <header className="px-5 py-4 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-semibold text-[#F2F1ED] tracking-tight">{title}</h3>}
            {subtitle && <p className="text-xs text-[#D8D8D5] mt-0.5">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export interface NaeroPopoverProps {
  trigger: ReactNode;
  children: ReactNode;
  placement?: Extract<NaeroPlacement, 'top' | 'bottom'>;
  align?: 'start' | 'end';
  className?: string;
}

export function NaeroPopover({
  trigger,
  children,
  placement = 'bottom',
  align = 'start',
  className,
}: NaeroPopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();

  useOutsideClick(wrapRef, open, () => setOpen(false));

  return (
    <div ref={wrapRef} className={cn('relative inline-block', className)}>
      <div
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className="inline-flex"
      >
        {trigger}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            initial={
              shouldReduce
                ? { opacity: 0 }
                : { opacity: 0, y: placement === 'bottom' ? -6 : 6, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              shouldReduce
                ? { opacity: 0 }
                : { opacity: 0, y: placement === 'bottom' ? -4 : 4, scale: 0.98 }
            }
            transition={{ duration: shouldReduce ? 0 : 0.18, ease: NAERO_TOKENS.ease }}
            className={cn(
              'absolute z-[60] min-w-[240px] rounded-[12px] border border-[#24262B] bg-gradient-to-b from-[#23252C]/98 to-[#171920]/98 backdrop-blur-xl p-3.5 shadow-[0_24px_56px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(241, 239, 233,0.06)]',
              placement === 'bottom' ? 'top-full mt-2 origin-top' : 'bottom-full mb-2 origin-bottom',
              align === 'end' ? 'right-0' : 'left-0'
            )}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export interface NaeroContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface NaeroContextMenuProps {
  items: NaeroContextMenuItem[];
  children: ReactNode;
  className?: string;
}

export function NaeroContextMenu({ items, children, className }: NaeroContextMenuProps) {
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();

  useOutsideClick(menuRef, Boolean(coords), () => setCoords(null));

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        const menuW = 210;
        const menuH = items.length * 36 + 16;
        const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
        const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
        setCoords({ x: Math.max(8, x), y: Math.max(8, y) });
      }}
      className={cn('relative', className)}
    >
      {children}

      <AnimatePresence>
        {coords && (
          <motion.div
            ref={menuRef}
            role="menu"
            style={{ left: coords.x, top: coords.y }}
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -2 }}
            transition={{ duration: shouldReduce ? 0 : 0.14, ease: NAERO_TOKENS.ease }}
            className="fixed z-[70] min-w-[205px] origin-top-left rounded-[11px] border border-[#24262B] bg-gradient-to-b from-[#23252C]/98 to-[#171920]/98 backdrop-blur-xl p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(241, 239, 233,0.06)]"
          >
            {items.map((item) => (
              <div key={item.id}>
                {item.dividerBefore && <div className="my-1 h-px bg-[#24262B]" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setCoords(null);
                    item.onSelect();
                  }}
                  className={cn(
                    'naero-ui-control w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-[7px] text-xs transition-colors cursor-pointer',
                    item.danger
                      ? 'text-[#B51F32] hover:bg-[rgba(181, 31, 50,0.12)]'
                      : 'text-[#D8D8D5] hover:bg-[#24262B] hover:text-[#F2F1ED]',
                    item.disabled && 'opacity-35 pointer-events-none'
                  )}
                >
                  <span className="inline-flex items-center gap-2">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.shortcut && (
                    <span className="font-mono text-[10px] text-[#666A73]">{item.shortcut}</span>
                  )}
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
