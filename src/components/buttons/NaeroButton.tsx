import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, Check, Loader2 } from 'lucide-react';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroButtonVariant, NaeroPlacement, NaeroSize } from '../../types/ui-system';
import { NaeroTooltip } from '../tooltips/NaeroTooltip';
import { RippleLayer, useRipple } from '../motion/Ripple';

export interface NaeroButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Exclude<NaeroButtonVariant, 'toggle' | 'split'>;
  size?: NaeroSize;
  loading?: boolean;
  loadingText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  tooltip?: ReactNode;
  tooltipPlacement?: NaeroPlacement;
  fullWidth?: boolean;
}

const SIZE_CLASSES: Record<NaeroSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] gap-1.5 rounded-[7px]',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-[8px]',
  md: 'h-10 px-4 text-[13px] gap-2 rounded-[10px]',
  lg: 'h-11 px-5 text-sm gap-2 rounded-[11px]',
};

const ICON_SIZE_CLASSES: Record<NaeroSize, string> = {
  xs: 'h-7 w-7 p-0 rounded-[7px]',
  sm: 'h-8 w-8 p-0 rounded-[8px]',
  md: 'h-10 w-10 p-0 rounded-[10px]',
  lg: 'h-11 w-11 p-0 rounded-[11px]',
};

const VARIANT_CLASSES: Record<Exclude<NaeroButtonVariant, 'toggle' | 'split'>, string> = {
  primary:
    'naero-shine-btn bg-gradient-to-b from-[#F2F1ED] to-[#D2D7E0] text-[#08090B] border border-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_10px_24px_-14px_rgba(163,171,184,0.42)] hover:from-[#FFFFFF] hover:to-[#E0E4EB] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_30px_-12px_rgba(163,171,184,0.54)] hover:-translate-y-[1px] active:translate-y-0 active:from-[#C0C7D2] active:to-[#D8D8D5]',
  secondary:
    'naero-shine-btn-dark bg-gradient-to-b from-[#25272E] to-[#171920] text-[#F2F1ED] border border-[#24262B] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:from-[#2E3139] hover:to-[#1F2129] hover:border-[#666A73] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_24px_-14px_rgba(0,0,0,0.85)] hover:-translate-y-[1px] active:translate-y-0 active:bg-[#24262B]',
  outline:
    'naero-shine-btn-dark bg-transparent text-[#F2F1ED] border border-[#24262B] hover:bg-[#141518]/90 hover:border-[#666A73] hover:-translate-y-[1px] active:translate-y-0',
  ghost:
    'bg-transparent text-[#D8D8D5] border border-transparent hover:text-[#F2F1ED] hover:bg-[rgba(163,171,184,0.09)] hover:border-[rgba(72,74,81,0.3)]',
  danger:
    'naero-shine-btn-dark bg-[#B51F32]/12 text-[#B51F32] border border-[#B51F32]/32 hover:bg-[rgba(181, 31, 50,0.18)] hover:border-[#B51F32]/58 hover:-translate-y-[1px] active:translate-y-0',
  success:
    'naero-shine-btn-dark bg-[rgba(200, 255, 53,0.12)] text-[#F2F1ED] border border-[#B51F32]/32 hover:bg-[rgba(200, 255, 53,0.20)] hover:border-[#B51F32]/58 hover:-translate-y-[1px] active:translate-y-0',
  icon:
    'bg-[#1B1D23] text-[#D8D8D5] border border-[#24262B] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] hover:bg-[#272A32] hover:text-[#F2F1ED] hover:border-[#666A73] hover:-translate-y-[1px] active:translate-y-0',
  loading:
    'bg-[#1B1D23] text-[#F2F1ED] border border-[#24262B]',
};

function NaeroSpinner({ className }: { className?: string }) {
  return (
    <Loader2
      aria-hidden="true"
      className={cn('w-3.5 h-3.5 animate-spin shrink-0', className)}
    />
  );
}

export function NaeroButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingText,
  leftIcon,
  rightIcon,
  tooltip,
  tooltipPlacement = 'top',
  fullWidth = false,
  disabled,
  className,
  children,
  onClick,
  type = 'button',
  ...rest
}: NaeroButtonProps) {
  const [pulsing, setPulsing] = useState(false);
  const effectiveLoading = loading || variant === 'loading';
  const isDisabled = Boolean(disabled || effectiveLoading);
  const { ripples, triggerRipple } = useRipple(isDisabled);
  const rippleTone = variant === 'primary' ? 'dark' : 'light';

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isDisabled) return;
    triggerRipple(e);
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), 160);
    onClick?.(e);
  };

  const buttonNode = (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={effectiveLoading || undefined}
      onClick={handleClick}
      className={cn(
        'group naero-ui-control naero-ui-focus relative overflow-hidden inline-flex items-center justify-center font-medium select-none cursor-pointer transition-[transform,background-color,border-color,color,box-shadow,filter] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        'active:scale-[0.97] disabled:opacity-45 disabled:text-[#666A73] disabled:pointer-events-none disabled:cursor-not-allowed',
        variant === 'icon' ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        fullWidth && 'w-full',
        pulsing && 'brightness-105',
        className
      )}
      {...rest}
    >
      <RippleLayer ripples={ripples} tone={rippleTone} />
      {effectiveLoading ? (
        <>
          <NaeroSpinner />
          {variant !== 'icon' && <span className="relative z-[2]">{loadingText || children || 'Processing...'}</span>}
        </>
      ) : (
        <>
          {leftIcon && (
            <span className="relative z-[2] inline-flex shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-x-[1px]">
              {leftIcon}
            </span>
          )}
          <span className="relative z-[2] inline-flex items-center gap-inherit">{children}</span>
          {rightIcon && (
            <span className="relative z-[2] inline-flex shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[2px]">
              {rightIcon}
            </span>
          )}
        </>
      )}
    </button>
  );

  if (tooltip) {
    return (
      <NaeroTooltip content={tooltip} placement={tooltipPlacement}>
        {buttonNode}
      </NaeroTooltip>
    );
  }

  return buttonNode;
}

export interface NaeroToggleButtonProps {
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
  size?: NaeroSize;
  disabled?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  tooltip?: ReactNode;
  className?: string;
}

export function NaeroToggleButton({
  pressed,
  defaultPressed = false,
  onPressedChange,
  size = 'md',
  disabled = false,
  icon,
  children,
  tooltip,
  className,
}: NaeroToggleButtonProps) {
  const [internal, setInternal] = useState(defaultPressed);
  const isControlled = pressed !== undefined;
  const isPressed = isControlled ? pressed : internal;
  const { ripples, triggerRipple } = useRipple(disabled);

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    triggerRipple(e);
    const next = !isPressed;
    if (!isControlled) setInternal(next);
    onPressedChange?.(next);
  };

  const btn = (
    <button
      type="button"
      aria-pressed={isPressed}
      disabled={disabled}
      onClick={handleToggle}
      className={cn(
        'naero-ui-control naero-ui-focus relative overflow-hidden inline-flex items-center justify-center font-medium select-none cursor-pointer transition-all duration-[160ms] active:scale-[0.97]',
        'disabled:opacity-45 disabled:pointer-events-none',
        SIZE_CLASSES[size],
        isPressed
          ? 'bg-gradient-to-b from-[#F0F2F6] to-[#CFD5DE] text-[#08090B] border border-[#F2F1ED]/70'
          : 'bg-[#1B1D23] text-[#D8D8D5] border border-[#24262B] hover:bg-[#262830] hover:text-[#F2F1ED] hover:border-[#383B42]',
        className
      )}
    >
      <RippleLayer ripples={ripples} tone={isPressed ? 'dark' : 'light'} />
      {icon && <span className="relative z-[1] inline-flex shrink-0">{icon}</span>}
      <span className="relative z-[1]">{children}</span>
    </button>
  );

  return tooltip ? <NaeroTooltip content={tooltip}>{btn}</NaeroTooltip> : btn;
}

export interface NaeroSplitAction {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

export interface NaeroSplitButtonProps {
  label: string;
  onPrimaryClick: () => void;
  actions: NaeroSplitAction[];
  leftIcon?: ReactNode;
  size?: NaeroSize;
  variant?: 'primary' | 'secondary' | 'outline';
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export function NaeroSplitButton({
  label,
  onPrimaryClick,
  actions,
  leftIcon,
  size = 'md',
  variant = 'secondary',
  disabled = false,
  loading = false,
  className,
}: NaeroSplitButtonProps) {
  const [open, setOpen] = useState(false);
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();

  useOutsideClick(containerRef, open, () => setOpen(false));

  const heightCls =
    size === 'xs'
      ? 'h-7 text-[11px]'
      : size === 'sm'
        ? 'h-8 text-xs'
        : size === 'lg'
          ? 'h-11 text-sm'
          : 'h-10 text-[13px]';

  const baseLook =
    variant === 'primary'
      ? 'bg-[#D8D8D5] text-[#08090B] border-[#D8D8D5] hover:bg-[#B9C0CC]'
      : variant === 'outline'
        ? 'bg-transparent text-[#F2F1ED] border-[#24262B] hover:bg-[#24262B]'
        : 'bg-[#141518] text-[#F2F1ED] border-[#24262B] hover:bg-[#24262B]';

  const dividerCls = variant === 'primary' ? 'border-[#08090B]/20' : 'border-[#24262B]';

  return (
    <div ref={containerRef} className={cn('relative inline-flex', className)}>
      <div
        className={cn(
          'inline-flex items-stretch rounded-[10px] border overflow-hidden transition-colors',
          variant === 'primary'
            ? 'border-[#D8D8D5]'
            : 'border-[#24262B]'
        )}
      >
        <button
          type="button"
          disabled={disabled || loading}
          onClick={onPrimaryClick}
          className={cn(
            'naero-ui-control naero-ui-focus inline-flex items-center gap-2 px-3.5 font-medium cursor-pointer transition-all duration-[180ms] active:brightness-95 disabled:opacity-45 disabled:pointer-events-none',
            heightCls,
            baseLook
          )}
        >
          {loading ? <NaeroSpinner /> : leftIcon}
          <span>{label}</span>
        </button>

        <button
          type="button"
          aria-label="More actions"
          aria-expanded={open}
          aria-haspopup="menu"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          className={cn(
            'naero-ui-control naero-ui-focus inline-flex items-center justify-center px-2.5 border-l cursor-pointer transition-all duration-[180ms] disabled:opacity-45 disabled:pointer-events-none',
            heightCls,
            baseLook,
            dividerCls
          )}
        >
          <ChevronDown
            className={cn('w-3.5 h-3.5 transition-transform duration-150', open && 'rotate-180')}
          />
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            key="naero-split-menu"
            role="menu"
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: shouldReduce ? 0.1 : 0.18, ease: NAERO_TOKENS.easing.enter }}
            className="origin-top-right absolute right-0 top-full mt-1.5 min-w-[196px] rounded-[11px] border border-[#24262B] bg-gradient-to-b from-[#141518]/98 to-[#171920]/98 backdrop-blur-xl p-1 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(241, 239, 233,0.06)] z-50"
          >
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                role="menuitem"
                disabled={action.disabled}
                onClick={() => {
                  setLastSelectedId(action.id);
                  setOpen(false);
                  action.onSelect();
                }}
                className={cn(
                  'naero-ui-control w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[7px] text-xs text-left cursor-pointer transition-colors active:scale-[0.98]',
                  'text-[#D8D8D5] hover:bg-[#24262B] hover:text-[#F2F1ED] disabled:opacity-40 disabled:pointer-events-none'
                )}
              >
                <span className="inline-flex items-center gap-2">
                  {action.icon}
                  <span>{action.label}</span>
                </span>
                {lastSelectedId === action.id && <Check className="w-3 h-3 text-[#F2F1ED]" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
