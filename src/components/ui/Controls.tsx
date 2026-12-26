import type { InputHTMLAttributes, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Search, X } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

interface CheckboxProps {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}

export function Checkbox({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  label,
  className,
}: CheckboxProps) {
  const shouldReduce = useReducedMotion();

  return (
    <label
      htmlFor={id}
      className={cn(
        'group inline-flex items-center gap-2.5 text-xs text-[#92949A] hover:text-[#F2F1ED] transition-colors cursor-pointer select-none',
        disabled && 'opacity-45 text-[#666A73] cursor-not-allowed',
        className
      )}
    >
      <motion.button
        id={id}
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={disabled}
        whileTap={shouldReduce || disabled ? undefined : { scale: 0.88 }}
        transition={NAERO_TOKENS.spring.tactile}
        onClick={() => !disabled && onCheckedChange(!checked)}
        className={cn(
          'relative flex h-[17px] w-[17px] shrink-0 items-center justify-center border cursor-pointer',
          'transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#08090B]',
          checked
            ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED] shadow-[inset_0_1px_0_rgba(242,241,237,0.08),0_0_0_1px_rgba(181,31,50,0.16)]'
            : 'bg-[#0D0E10] border-[#383B42] group-hover:border-[#92949A] group-hover:bg-[#141518] shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)]'
        )}
      >
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{ scale: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: shouldReduce ? 0 : 0.16, ease: NAERO_TOKENS.ease }}
          className="pointer-events-none absolute inset-[1px] bg-[#B51F32]"
        />
        <svg viewBox="0 0 12 12" className="relative z-10 w-[10px] h-[10px] fill-none" aria-hidden="true">
          <motion.path
            d="M2.2 6.3L4.8 8.9L9.8 3.2"
            stroke="#F2F1ED"
            strokeWidth="2"
            strokeLinecap="square"
            strokeLinejoin="miter"
            initial={false}
            animate={{
              pathLength: checked ? 1 : 0,
              opacity: checked ? 1 : 0,
            }}
            transition={{
              duration: shouldReduce ? 0 : 0.19,
              ease: NAERO_TOKENS.ease,
            }}
          />
        </svg>
      </motion.button>
      <span className="transition-colors duration-150">{label}</span>
    </label>
  );
}

interface RadioOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

interface RadioGroupProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: Array<RadioOption<T>>;
  name: string;
  className?: string;
}

export function RadioGroup<T extends string>({
  value,
  onChange,
  options,
  name,
  className,
}: RadioGroupProps<T>) {
  const shouldReduce = useReducedMotion();

  return (
    <div role="radiogroup" aria-label={name} className={cn('space-y-2', className)}>
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <motion.button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            whileTap={shouldReduce ? undefined : { scale: 0.992 }}
            transition={NAERO_TOKENS.spring.tactile}
            onClick={() => onChange(opt.value)}
            className={cn(
              'group/radio w-full flex items-start gap-3 border px-3.5 py-2.5 text-left cursor-pointer',
              'transition-[background-color,border-color,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] focus-visible:ring-offset-1 focus-visible:ring-offset-[#08090B]',
              selected
                ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED] shadow-[inset_2px_0_0_#B51F32]'
                : 'bg-[#0D0E10] border-[#24262B] text-[#92949A] hover:border-[#383B42] hover:bg-[#141518] hover:text-[#F2F1ED]'
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border bg-[#08090B]',
                'transition-[border-color,box-shadow] duration-200 shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)]',
                selected
                  ? 'border-[#B51F32] shadow-[0_0_0_2px_rgba(181,31,50,0.14)]'
                  : 'border-[#383B42] group-hover/radio:border-[#92949A]'
              )}
            >
              {selected && (
                <motion.span
                  layoutId={shouldReduce ? undefined : `radio-dot-${name}`}
                  className="h-[7px] w-[7px] rounded-full bg-[#B51F32] ring-1 ring-[#F2F1ED]/25"
                  transition={NAERO_TOKENS.spring.snappy}
                />
              )}
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  'block text-xs font-medium transition-colors duration-150',
                  selected ? 'text-[#F2F1ED]' : 'text-[#D8D8D5] group-hover/radio:text-[#F2F1ED]'
                )}
              >
                {opt.label}
              </span>
              {opt.description && (
                <span className="block text-[11px] text-[#666A73] mt-0.5">{opt.description}</span>
              )}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string | null;
  success?: boolean;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  labelRight?: ReactNode;
}

export function Input({
  id,
  label,
  error,
  success = false,
  leftIcon,
  rightSlot,
  labelRight,
  className,
  ...props
}: InputProps) {
  const shouldReduce = useReducedMotion();

  return (
    <div>
      {(label || labelRight) && (
        <div className="flex items-center justify-between gap-2 mb-1.5">
          {label && (
            <label
              htmlFor={id}
              className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A] transition-colors"
            >
              {label}
            </label>
          )}
          {labelRight}
        </div>
      )}

      <motion.div
        className="ed-input-wrap group"
        animate={
          error && !shouldReduce
            ? { x: [0, -4, 4, -2, 2, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.28, ease: 'easeInOut' }}
      >
        {leftIcon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#666A73] group-focus-within:text-[#F2F1ED] transition-colors duration-200 pointer-events-none">
            {leftIcon}
          </div>
        )}
        <input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          className={cn(
            'w-full h-10 text-sm bg-[#0D0E10] border rounded-[2px] text-[#F2F1ED] placeholder:text-[#666A73]',
            'focus:outline-none focus:bg-[#141518] transition-colors duration-200',
            error
              ? 'border-[#B51F32]'
              : success
                ? 'border-[#D8D8D5]/60'
                : 'border-[#24262B] hover:border-[#383B42] focus:border-[#B51F32]',
            leftIcon ? 'pl-10' : 'pl-3.5',
            rightSlot || success ? 'pr-10' : 'pr-3.5',
            className
          )}
          {...props}
        />
        {(rightSlot || (success && !error)) && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {success && !error && !rightSlot && (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
            )}
            {rightSlot}
          </div>
        )}
      </motion.div>

      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            role="alert"
            initial={shouldReduce ? false : { opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
            className="mt-1.5 font-mono text-[10.5px] text-[#B51F32]"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

interface SearchBarProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
}

export function SearchBar({
  value,
  onChange,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  compact = false,
  className,
}: SearchBarProps) {
  return (
    <div className={cn('ed-input-wrap group', className)}>
      <Search
        className={cn(
          'absolute top-1/2 -translate-y-1/2 text-[#666A73] group-focus-within:text-[#F2F1ED] transition-colors duration-200 pointer-events-none',
          compact ? 'left-2.5 w-3.5 h-3.5' : 'left-3.5 w-4 h-4'
        )}
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={cn(
          'w-full bg-[#0D0E10] border border-[#24262B] hover:border-[#383B42] focus:border-[#B51F32] focus:bg-[#141518] focus:outline-none text-[#F2F1ED] placeholder:text-[#666A73] transition-colors duration-200 rounded-[2px]',
          compact ? 'h-8 pl-8 pr-7 text-xs' : 'h-10 pl-10 pr-9 text-sm'
        )}
      />
      <AnimatePresence>
        {value && (
          <motion.button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            whileTap={{ scale: 0.85 }}
            transition={{ duration: 0.14 }}
            className={cn(
              'absolute top-1/2 -translate-y-1/2 text-[#666A73] hover:text-[#B51F32] transition-colors cursor-pointer',
              compact ? 'right-2' : 'right-3'
            )}
          >
            <X className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

interface ProgressBarProps {
  value: number;
  className?: string;
  colorClass?: string;
}

export function ProgressBar({ value, className, colorClass = 'bg-[#B51F32]' }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={cn('h-[2px] w-full bg-[#24262B] overflow-hidden', className)}>
      <motion.div
        className={cn('h-full origin-left', colorClass)}
        initial={false}
        animate={{ scaleX: clamped / 100 }}
        transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
      />
    </div>
  );
}
