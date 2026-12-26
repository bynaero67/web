import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Minus } from 'lucide-react';
import { usePersistentState } from '../../hooks/usePersistentState';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { GlobalToggleStyle } from '../../lib/toggleStyles';
import type { NaeroToggleVariant } from '../../types/ui-system';
import { useToggleStyle } from './ToggleStyleContext';

export interface NaeroToggleProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  variant?: NaeroToggleVariant;
  label?: string;
  description?: string;
  disabled?: boolean;
  onIcon?: ReactNode;
  offIcon?: ReactNode;
  persistKey?: string;
  className?: string;
  styleOverride?: GlobalToggleStyle;
  'aria-label'?: string;
}

const TRACK_DIMENSIONS: Record<
  NaeroToggleVariant,
  { track: string; thumb: string; dot: string; translateX: number }
> = {
  compact: { track: 'w-9 h-5', thumb: 'w-3.5 h-3.5', dot: 'w-1 h-1', translateX: 16 },
  standard: { track: 'w-11 h-6', thumb: 'w-[18px] h-[18px]', dot: 'w-1.5 h-1.5', translateX: 20 },
  large: { track: 'w-14 h-8', thumb: 'w-6 h-6', dot: 'w-2 h-2', translateX: 24 },
  icon: { track: 'w-12 h-[26px]', thumb: 'w-5 h-5', dot: 'w-1.5 h-1.5', translateX: 22 },
  settings: { track: 'w-11 h-6', thumb: 'w-[18px] h-[18px]', dot: 'w-1.5 h-1.5', translateX: 20 },
};

const SPRING_BY_STYLE: Record<GlobalToggleStyle, { type: 'spring'; stiffness: number; damping: number; mass: number }> = {
  minimal: { type: 'spring', stiffness: 420, damping: 32, mass: 0.65 },
  glass: { type: 'spring', stiffness: 400, damping: 30, mass: 0.7 },
  neon_crimson: { type: 'spring', stiffness: 440, damping: 30, mass: 0.65 },
  mechanical: { type: 'spring', stiffness: 560, damping: 36, mass: 0.55 },
  magnetic: { type: 'spring', stiffness: 380, damping: 22, mass: 0.72 },
};

export function NaeroToggle({
  checked,
  defaultChecked = false,
  onCheckedChange,
  variant = 'standard',
  label,
  description,
  disabled = false,
  onIcon,
  offIcon,
  persistKey,
  className,
  styleOverride,
  'aria-label': ariaLabel,
}: NaeroToggleProps) {
  const [persisted, setPersisted] = usePersistentState<boolean>(defaultChecked, persistKey);
  const { toggleStyle } = useToggleStyle();
  const activeStyle: GlobalToggleStyle = styleOverride ?? toggleStyle;
  const isControlled = checked !== undefined;
  const isOn = isControlled ? checked : persisted;
  const id = useId();
  const shouldReduce = useReducedMotion();

  const handleToggle = () => {
    if (disabled) return;
    const next = !isOn;
    if (!isControlled) setPersisted(next);
    onCheckedChange?.(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleToggle();
    }
  };

  const dims = TRACK_DIMENSIONS[variant];
  const isMechanical = activeStyle === 'mechanical';
  const radiusClass = isMechanical ? 'rounded-none' : 'rounded-full';

  const trackClass =
    activeStyle === 'minimal'
      ? isOn
        ? 'bg-[#F2F1ED] border-[#F2F1ED]'
        : 'bg-transparent border-[#383B42] hover:border-[#92949A]'
      : activeStyle === 'glass'
        ? isOn
          ? 'bg-[#B51F32]/28 border-[#F2F1ED]/30 backdrop-blur-md shadow-[inset_0_1px_0_rgba(242,241,237,0.28),0_4px_14px_-4px_rgba(0,0,0,0.65)]'
          : 'bg-[#1B1D21]/55 border-[#F2F1ED]/12 hover:border-[#F2F1ED]/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(242,241,237,0.12)]'
        : activeStyle === 'neon_crimson'
          ? isOn
            ? 'bg-[#B51F32] border-[#B51F32] shadow-[0_0_14px_-1px_rgba(181,31,50,0.6),inset_0_1px_0_rgba(255,255,255,0.22)]'
            : 'bg-[#141518] border-[#383B42] hover:border-[#801C2B] shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)]'
          : activeStyle === 'mechanical'
            ? isOn
              ? 'bg-[#1B1D21] border-[#B51F32] shadow-[inset_0_1px_4px_rgba(0,0,0,0.75)]'
              : 'bg-[#0D0E10] border-[#383B42] hover:border-[#666A73] shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]'
            : isOn
              ? 'bg-[#1B1D21] border-[#F2F1ED]/70 shadow-[0_4px_16px_-6px_rgba(181,31,50,0.45)]'
              : 'bg-[#0D0E10] border-[#383B42] hover:border-[#666A73]';

  const thumbClass =
    activeStyle === 'minimal'
      ? isOn
        ? 'bg-[#08090B] text-[#F2F1ED]'
        : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5] text-[#08090B]'
      : activeStyle === 'glass'
        ? isOn
          ? 'bg-[#F2F1ED]/95 border border-white/60 text-[#08090B] shadow-[0_2px_8px_rgba(0,0,0,0.45)]'
          : 'bg-[#92949A]/55 border border-[#F2F1ED]/20 group-hover/switch:bg-[#D8D8D5]/75 text-[#08090B]'
        : activeStyle === 'neon_crimson'
          ? isOn
            ? 'bg-[#F2F1ED] text-[#B51F32] shadow-[0_0_8px_rgba(242,241,237,0.5)]'
            : 'bg-[#383B42] group-hover/switch:bg-[#666A73] text-[#F2F1ED]'
          : activeStyle === 'mechanical'
            ? isOn
              ? 'bg-[#F2F1ED] text-[#08090B] shadow-[0_1px_3px_rgba(0,0,0,0.65)]'
              : 'bg-[#24262B] border border-[#383B42] group-hover/switch:bg-[#383B42] text-[#D8D8D5]'
            : isOn
              ? 'bg-[#F2F1ED] text-[#08090B] shadow-[0_2px_8px_rgba(0,0,0,0.5)]'
              : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5] text-[#08090B]';

  const switchEl = (
    <motion.button
      id={id}
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={ariaLabel || label || 'Toggle'}
      data-toggle-style={activeStyle}
      disabled={disabled}
      whileHover={
        !shouldReduce && !disabled && activeStyle === 'magnetic' ? { scale: 1.04 } : undefined
      }
      whileTap={shouldReduce || disabled ? undefined : { scale: 0.93 }}
      transition={
        activeStyle === 'magnetic' && !shouldReduce
          ? SPRING_BY_STYLE.magnetic
          : { duration: 0.1, ease: NAERO_TOKENS.ease }
      }
      onClick={handleToggle}
      onKeyDown={handleKeyDown}
      className={cn(
        'group/switch naero-ui-control naero-ui-focus relative inline-flex shrink-0 items-center border p-[2px] cursor-pointer select-none',
        activeStyle === 'neon_crimson' ? 'overflow-visible' : 'overflow-hidden',
        'transition-[background-color,border-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        radiusClass,
        dims.track,
        trackClass
      )}
    >
      {activeStyle === 'glass' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-[1px] h-px bg-gradient-to-r from-transparent via-[#F2F1ED]/45 to-transparent"
        />
      )}

      {(activeStyle === 'magnetic' || activeStyle === 'mechanical') && (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{ scaleX: isOn ? 1 : 0, opacity: isOn ? 1 : 0 }}
          transition={
            shouldReduce
              ? { duration: 0 }
              : activeStyle === 'magnetic'
                ? SPRING_BY_STYLE.magnetic
                : { duration: 0.2, ease: NAERO_TOKENS.ease }
          }
          className={cn(
            'pointer-events-none absolute inset-0 origin-left',
            radiusClass,
            activeStyle === 'magnetic'
              ? 'bg-[#B51F32]'
              : 'bg-gradient-to-r from-[#801C2B]/45 via-[#B51F32]/28 to-transparent'
          )}
        />
      )}

      {variant === 'icon' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-between px-1.5 text-[10px]"
        >
          <span
            className={cn(
              'transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              isOn
                ? activeStyle === 'minimal'
                  ? 'opacity-90 scale-100 text-[#08090B]'
                  : 'opacity-90 scale-100 text-[#F2F1ED]'
                : 'opacity-0 scale-75'
            )}
          >
            {onIcon || <Check className="w-2.5 h-2.5" />}
          </span>
          <span
            className={cn(
              'transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              !isOn ? 'opacity-70 scale-100 text-[#D8D8D5]' : 'opacity-0 scale-75'
            )}
          >
            {offIcon || <Minus className="w-2.5 h-2.5" />}
          </span>
        </span>
      )}

      <motion.span
        aria-hidden="true"
        initial={false}
        animate={{
          x: isOn ? dims.translateX : 0,
          scale:
            activeStyle === 'magnetic'
              ? isOn
                ? 1.04
                : 0.94
              : isOn
                ? 1
                : 0.94,
        }}
        whileTap={
          shouldReduce || disabled
            ? undefined
            : activeStyle === 'magnetic'
              ? { scaleX: 1.24, scaleY: 0.86 }
              : { scaleX: 1.08, scaleY: 0.94 }
        }
        transition={shouldReduce ? { duration: 0 } : SPRING_BY_STYLE[activeStyle]}
        className={cn(
          'relative z-10 inline-flex items-center justify-center',
          'transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
          radiusClass,
          dims.thumb,
          thumbClass
        )}
      >
        {variant === 'icon' ? (
          <motion.span
            initial={false}
            animate={{ rotate: isOn ? 0 : -90, scale: isOn ? 0.8 : 0.72 }}
            transition={shouldReduce ? { duration: 0 } : { duration: 0.2, ease: NAERO_TOKENS.ease }}
            className="inline-flex items-center justify-center"
          >
            {isOn ? (onIcon || <Check className="w-3 h-3" />) : (offIcon || <Minus className="w-3 h-3" />)}
          </motion.span>
        ) : activeStyle === 'mechanical' ? (
          <span
            className={cn(
              'block h-[6px] w-[1.5px] transition-colors duration-150',
              isOn ? 'bg-[#B51F32]' : 'bg-[#666A73] group-hover/switch:bg-[#D8D8D5]'
            )}
          />
        ) : activeStyle === 'minimal' ? null : (
          <span
            className={cn(
              'rounded-full transition-all duration-200',
              dims.dot,
              isOn
                ? activeStyle === 'neon_crimson' || activeStyle === 'magnetic'
                  ? 'bg-[#B51F32] scale-100'
                  : 'bg-[#F2F1ED]/85 scale-100'
                : 'bg-[#08090B]/45 scale-75'
            )}
          />
        )}
      </motion.span>
    </motion.button>
  );

  if (variant === 'settings') {
    return (
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          handleToggle();
        }}
        className={cn(
          'relative flex items-center justify-between gap-4 rounded-[2px] border px-4 py-3.5 transition-all duration-200 overflow-hidden',
          isOn ? 'border-[#801C2B] bg-[#1B1D21]' : 'border-[#24262B] bg-[#0D0E10]',
          !disabled && 'hover:bg-[#141518] hover:border-[#383B42] cursor-pointer',
          disabled && 'opacity-50 cursor-not-allowed',
          className
        )}
      >
        <div className="min-w-0">
          {label && (
            <label
              htmlFor={id}
              className="block text-[13px] font-medium text-[#F2F1ED] cursor-pointer select-none"
            >
              {label}
            </label>
          )}
          {description && (
            <p className="mt-0.5 text-xs text-[#D8D8D5] leading-relaxed">{description}</p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span
            className={cn(
              'font-mono text-[10px] uppercase tracking-wider tabular-nums transition-colors duration-200',
              isOn ? 'text-[#F2F1ED]' : 'text-[#666A73]'
            )}
          >
            {isOn ? 'ON' : 'OFF'}
          </span>
          {switchEl}
        </div>
      </div>
    );
  }

  if (label || description) {
    return (
      <div className={cn('inline-flex items-center gap-3', className)}>
        {switchEl}
        <div>
          {label && (
            <label
              htmlFor={id}
              className={cn(
                'block text-[13px] font-medium text-[#F2F1ED] select-none',
                disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              )}
            >
              {label}
            </label>
          )}
          {description && <p className="text-[11px] text-[#666A73]">{description}</p>}
        </div>
      </div>
    );
  }

  return <span className={cn('inline-flex items-center', className)}>{switchEl}</span>;
}
