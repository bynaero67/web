import { motion, useReducedMotion } from 'motion/react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { GlobalToggleStyle } from '../../lib/toggleStyles';
import { useToggleStyle } from '../toggles/ToggleStyleContext';

interface SwitchProps {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  className?: string;
  styleOverride?: GlobalToggleStyle;
  'aria-label'?: string;
}

const SPRING_MECHANICAL = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 36,
  mass: 0.55,
};

const SPRING_SMOOTH = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.65,
};

const SPRING_MAGNETIC = {
  type: 'spring' as const,
  stiffness: 390,
  damping: 22,
  mass: 0.72,
};

export function Switch({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  label,
  description,
  className,
  styleOverride,
  'aria-label': ariaLabel,
}: SwitchProps) {
  const shouldReduce = useReducedMotion();
  const { toggleStyle } = useToggleStyle();
  const activeStyle: GlobalToggleStyle = styleOverride ?? toggleStyle;

  const renderToggleButton = () => {
    const commonProps = {
      id,
      type: 'button' as const,
      role: 'switch' as const,
      'aria-checked': checked,
      'aria-label': ariaLabel || label || undefined,
      disabled,
      onClick: () => !disabled && onCheckedChange(!checked),
      'data-toggle-style': activeStyle,
    };

    const focusRing =
      'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#08090B] disabled:opacity-45 disabled:cursor-not-allowed';

    if (activeStyle === 'minimal') {
      return (
        <motion.button
          {...commonProps}
          whileTap={shouldReduce || disabled ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.12, ease: NAERO_TOKENS.ease }}
          className={cn(
            'group/switch relative inline-flex h-[20px] w-[38px] shrink-0 items-center rounded-full border p-[2px] cursor-pointer',
            'transition-[background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
            focusRing,
            checked
              ? 'bg-[#F2F1ED] border-[#F2F1ED]'
              : 'bg-transparent border-[#383B42] hover:border-[#92949A]'
          )}
        >
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: checked ? 18 : 0 }}
            transition={shouldReduce ? { duration: 0 } : SPRING_SMOOTH}
            className={cn(
              'pointer-events-none block h-[14px] w-[14px] rounded-full transition-colors duration-200',
              checked
                ? 'bg-[#08090B]'
                : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5]'
            )}
          />
        </motion.button>
      );
    }

    if (activeStyle === 'glass') {
      return (
        <motion.button
          {...commonProps}
          whileTap={shouldReduce || disabled ? undefined : { scale: 0.95 }}
          transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
          className={cn(
            'group/switch relative inline-flex h-[24px] w-[46px] shrink-0 items-center rounded-full border p-[3px] cursor-pointer overflow-hidden backdrop-blur-md',
            'transition-[background-color,border-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            focusRing,
            checked
              ? 'bg-[#B51F32]/28 border-[#F2F1ED]/30 shadow-[inset_0_1px_0_rgba(242,241,237,0.28),0_4px_14px_-4px_rgba(0,0,0,0.65)]'
              : 'bg-[#1B1D21]/55 border-[#F2F1ED]/12 hover:border-[#F2F1ED]/25 shadow-[inset_0_1px_0_rgba(242,241,237,0.12),inset_0_-1px_4px_rgba(0,0,0,0.5)]'
          )}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-2 top-[1px] h-px bg-gradient-to-r from-transparent via-[#F2F1ED]/45 to-transparent"
          />
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ opacity: checked ? 1 : 0 }}
            transition={shouldReduce ? { duration: 0 } : { duration: 0.22 }}
            className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-r from-[#801C2B]/40 via-[#B51F32]/25 to-transparent"
          />
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: checked ? 22 : 0 }}
            transition={shouldReduce ? { duration: 0 } : SPRING_SMOOTH}
            className={cn(
              'pointer-events-none relative z-10 block h-[16px] w-[16px] rounded-full border backdrop-blur-sm transition-colors duration-200',
              checked
                ? 'bg-[#F2F1ED]/95 border-white/60 shadow-[0_2px_8px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.9)]'
                : 'bg-[#92949A]/55 border-[#F2F1ED]/20 group-hover/switch:bg-[#D8D8D5]/75 shadow-[0_2px_6px_rgba(0,0,0,0.4)]'
            )}
          />
        </motion.button>
      );
    }

    if (activeStyle === 'neon_crimson') {
      return (
        <motion.button
          {...commonProps}
          whileTap={shouldReduce || disabled ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.12, ease: NAERO_TOKENS.ease }}
          className={cn(
            'group/switch relative inline-flex h-[22px] w-[44px] shrink-0 items-center rounded-full border p-[2px] cursor-pointer overflow-visible',
            'transition-[background-color,border-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            focusRing,
            checked
              ? 'bg-[#B51F32] border-[#B51F32] shadow-[0_0_14px_-1px_rgba(181,31,50,0.6),inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'bg-[#141518] border-[#383B42] hover:border-[#801C2B] shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)]'
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0 rounded-full transition-opacity duration-250',
              checked
                ? 'opacity-100 bg-[radial-gradient(circle_at_75%_50%,rgba(242,241,237,0.18),transparent_60%)]'
                : 'opacity-0'
            )}
          />
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: checked ? 22 : 0 }}
            transition={shouldReduce ? { duration: 0 } : SPRING_SMOOTH}
            className={cn(
              'pointer-events-none relative z-10 inline-flex items-center justify-center h-[16px] w-[16px] rounded-full transition-[background-color,box-shadow] duration-200',
              checked
                ? 'bg-[#F2F1ED] shadow-[0_0_8px_rgba(242,241,237,0.5),0_1px_3px_rgba(0,0,0,0.6)]'
                : 'bg-[#383B42] group-hover/switch:bg-[#666A73] shadow-[0_1px_2px_rgba(0,0,0,0.7)]'
            )}
          >
            <span
              className={cn(
                'block h-[5px] w-[5px] rounded-full transition-colors duration-200',
                checked ? 'bg-[#B51F32]' : 'bg-[#1B1D21]'
              )}
            />
          </motion.span>
        </motion.button>
      );
    }

    if (activeStyle === 'magnetic') {
      return (
        <motion.button
          {...commonProps}
          whileHover={shouldReduce || disabled ? undefined : { scale: 1.04 }}
          whileTap={shouldReduce || disabled ? undefined : { scale: 0.92 }}
          transition={shouldReduce ? { duration: 0 } : SPRING_MAGNETIC}
          className={cn(
            'group/switch relative inline-flex h-[24px] w-[46px] shrink-0 items-center rounded-full border p-[3px] cursor-pointer overflow-hidden',
            'transition-[background-color,border-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            focusRing,
            checked
              ? 'bg-[#1B1D21] border-[#F2F1ED]/70 shadow-[0_4px_16px_-6px_rgba(181,31,50,0.45)]'
              : 'bg-[#0D0E10] border-[#383B42] hover:border-[#666A73]'
          )}
        >
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ scaleX: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
            transition={shouldReduce ? { duration: 0 } : SPRING_MAGNETIC}
            className="pointer-events-none absolute inset-0 origin-left bg-[#B51F32]"
          />
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{
              x: checked ? 22 : 0,
              scale: checked ? 1.06 : 0.94,
            }}
            whileTap={shouldReduce || disabled ? undefined : { scaleX: 1.28, scaleY: 0.84 }}
            transition={shouldReduce ? { duration: 0 } : SPRING_MAGNETIC}
            className={cn(
              'pointer-events-none relative z-10 inline-flex items-center justify-center h-[16px] w-[16px] rounded-full transition-colors duration-200',
              checked
                ? 'bg-[#F2F1ED] shadow-[0_2px_8px_rgba(0,0,0,0.5)]'
                : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5] shadow-[0_2px_5px_rgba(0,0,0,0.65)]'
            )}
          >
            <span
              className={cn(
                'block rounded-full transition-all duration-200',
                checked ? 'h-[4px] w-[4px] bg-[#B51F32]' : 'h-[3px] w-[3px] bg-[#08090B]/60'
              )}
            />
          </motion.span>
        </motion.button>
      );
    }

    // Default: 'mechanical' (sharp industrial hardware switch)
    return (
      <motion.button
        {...commonProps}
        whileTap={shouldReduce || disabled ? undefined : { scale: 0.94 }}
        transition={{ duration: 0.1, ease: NAERO_TOKENS.ease }}
        className={cn(
          'group/switch relative inline-flex h-[22px] w-[44px] shrink-0 items-center rounded-none border p-[2px] overflow-hidden cursor-pointer',
          'transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
          focusRing,
          checked
            ? 'bg-[#1B1D21] border-[#B51F32] shadow-[inset_0_1px_4px_rgba(0,0,0,0.75),0_0_0_1px_rgba(181,31,50,0.18)]'
            : 'bg-[#0D0E10] border-[#383B42] hover:border-[#666A73] shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]'
        )}
      >
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{ scaleX: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={shouldReduce ? { duration: 0 } : { duration: 0.22, ease: NAERO_TOKENS.ease }}
          className="pointer-events-none absolute inset-y-0 left-0 w-full origin-left bg-gradient-to-r from-[#801C2B]/45 via-[#B51F32]/28 to-transparent"
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-[7px] h-[5px] w-[1.5px] transition-opacity duration-200',
            checked ? 'bg-[#B51F32] opacity-90' : 'bg-[#383B42] opacity-0'
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute right-[6px] h-[4px] w-[4px] border transition-opacity duration-200',
            checked ? 'border-transparent opacity-0' : 'border-[#666A73] opacity-75'
          )}
        />
        <motion.span
          aria-hidden="true"
          initial={false}
          transition={shouldReduce ? { duration: 0 } : SPRING_MECHANICAL}
          animate={{ x: checked ? 22 : 0 }}
          className={cn(
            'pointer-events-none relative z-10 inline-flex items-center justify-center h-[16px] w-[16px] rounded-none',
            'transition-[background-color,box-shadow,border-color] duration-150',
            checked
              ? 'bg-[#F2F1ED] shadow-[0_1px_3px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.8)]'
              : 'bg-[#24262B] border border-[#383B42] group-hover/switch:bg-[#383B42] group-hover/switch:border-[#666A73] shadow-[0_1px_2px_rgba(0,0,0,0.75)]'
          )}
        >
          <span
            className={cn(
              'block h-[6px] w-[1.5px] transition-colors duration-150',
              checked ? 'bg-[#B51F32]' : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5]'
            )}
          />
        </motion.span>
      </motion.button>
    );
  };

  const toggleButton = renderToggleButton();

  if (!label) {
    return toggleButton;
  }

  return (
    <div
      onClick={() => !disabled && onCheckedChange(!checked)}
      className={cn(
        'group flex items-center justify-between gap-4 border px-4 py-3 cursor-pointer',
        'transition-[background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        checked
          ? 'bg-[#141518] border-[#801C2B]/90'
          : 'bg-[#0D0E10] border-[#24262B] hover:border-[#383B42] hover:bg-[#141518]/60',
        disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      <div className="min-w-0">
        <span
          className={cn(
            'block text-sm font-medium transition-colors duration-150',
            checked ? 'text-[#F2F1ED]' : 'text-[#D8D8D5] group-hover:text-[#F2F1ED]'
          )}
        >
          {label}
        </span>
        {description && (
          <span className="block text-xs text-[#666A73] mt-0.5">{description}</span>
        )}
      </div>
      <div onClick={(e) => e.stopPropagation()}>{toggleButton}</div>
    </div>
  );
}
