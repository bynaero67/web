import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Eye, EyeOff, Globe, Minus, Plus, Search, X } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroInputState } from '../../types/ui-system';

export interface NaeroInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'value' | 'defaultValue' | 'onChange'> {
  label?: string;
  floatingLabel?: boolean;
  value?: string;
  defaultValue?: string;
  onValueChange?: (val: string) => void;
  onChange?: InputHTMLAttributes<HTMLInputElement>['onChange'];
  variant?: 'text' | 'password' | 'search' | 'number' | 'url' | 'copyable' | 'icon';
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  state?: NaeroInputState;
  helperText?: string;
  errorMessage?: string;
  successMessage?: string;
  clearable?: boolean;
  showCount?: boolean;
  step?: number;
  min?: number;
  max?: number;
  containerClassName?: string;
}

export function NaeroInput({
  label,
  floatingLabel = false,
  value,
  defaultValue = '',
  onValueChange,
  onChange,
  variant = 'text',
  type,
  leftIcon,
  rightIcon,
  state = 'default',
  helperText,
  errorMessage,
  successMessage,
  clearable,
  showCount = false,
  maxLength,
  step = 1,
  min,
  max,
  disabled = false,
  readOnly = false,
  placeholder,
  className,
  containerClassName,
  ...rest
}: NaeroInputProps) {
  const [internal, setInternal] = useState(defaultValue);
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const id = useId();

  const isControlled = value !== undefined;
  const val = isControlled ? value : internal;

  const setNextValue = (next: string) => {
    if (!isControlled) setInternal(next);
    onValueChange?.(next);
  };

  // URL auto validation when variant === 'url'
  const urlInvalid =
    variant === 'url' &&
    val.trim().length > 0 &&
    !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(val.trim());

  const resolvedState: NaeroInputState = errorMessage || urlInvalid
    ? 'error'
    : successMessage
      ? 'success'
      : state;

  const effectiveType =
    variant === 'password'
      ? showPassword
        ? 'text'
        : 'password'
      : variant === 'number'
        ? 'number'
        : type || 'text';

  const effectiveLeftIcon =
    leftIcon ??
    (variant === 'search' ? (
      <Search className="w-4 h-4" />
    ) : variant === 'url' ? (
      <Globe className="w-4 h-4" />
    ) : null);

  const showClear = (clearable ?? variant === 'search') && val.length > 0 && !disabled && !readOnly;
  const showCopy = variant === 'copyable';
  const showPwdToggle = variant === 'password';
  const showNumberSteppers = variant === 'number';

  const handleCopy = async () => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard denial
    }
  };

  const adjustNumber = (delta: number) => {
    if (disabled || readOnly) return;
    const currentNum = Number.parseFloat(val || '0');
    const base = Number.isFinite(currentNum) ? currentNum : 0;
    let next = base + delta;
    if (typeof min === 'number') next = Math.max(min, next);
    if (typeof max === 'number') next = Math.min(max, next);
    setNextValue(String(Number(next.toFixed(4))));
  };

  const borderCls =
    resolvedState === 'error'
      ? 'border-[#B51F32]/70 focus-within:border-[#B51F32] focus-within:shadow-[0_0_0_3px_rgba(181, 31, 50,0.12)]'
      : resolvedState === 'success'
        ? 'border-[#B51F32]/70 focus-within:border-[#B51F32] focus-within:shadow-[0_0_0_3px_rgba(200, 255, 53,0.12)]'
        : 'border-[#24262B] hover:border-[#383B42] focus-within:border-[#666A73] focus-within:shadow-[0_0_0_3px_rgba(163,171,184,0.10)]';

  const floatRaised = floatingLabel && (focused || val.length > 0);
  const statusCopy =
    errorMessage ||
    (urlInvalid ? 'Enter a valid http:// or https:// URL' : undefined) ||
    successMessage ||
    helperText;

  return (
    <div className={cn('w-full', containerClassName)}>
      {label && !floatingLabel && (
        <label htmlFor={id} className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
          {label}
        </label>
      )}

      <div
        className={cn(
          'relative flex items-center rounded-[10px] border bg-[#141518] transition-all duration-[180ms]',
          floatingLabel ? 'h-12' : 'h-10',
          disabled && 'opacity-45 cursor-not-allowed',
          borderCls
        )}
      >
        {effectiveLeftIcon && (
          <span
            aria-hidden="true"
            className="pl-3.5 text-[#666A73] inline-flex items-center shrink-0 pointer-events-none"
          >
            {effectiveLeftIcon}
          </span>
        )}

        <div className="relative flex-1 h-full flex items-center">
          {floatingLabel && label && (
            <label
              htmlFor={id}
              className={cn(
                'pointer-events-none absolute left-3.5 transition-all duration-150 select-none',
                floatRaised
                  ? 'top-1.5 text-[10px] font-medium text-[#D8D8D5]'
                  : 'top-1/2 -translate-y-1/2 text-[13px] text-[#666A73]'
              )}
            >
              {label}
            </label>
          )}

          <input
            id={id}
            type={effectiveType}
            value={val}
            disabled={disabled}
            readOnly={readOnly}
            maxLength={maxLength}
            min={min}
            max={max}
            step={step}
            placeholder={floatingLabel && !floatRaised ? '' : placeholder}
            onFocus={(e) => {
              setFocused(true);
              rest.onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              rest.onBlur?.(e);
            }}
            onChange={(e) => {
              setNextValue(e.target.value);
              onChange?.(e);
            }}
            className={cn(
              'naero-ui-control w-full h-full bg-transparent text-[13px] text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none disabled:cursor-not-allowed',
              effectiveLeftIcon ? 'pl-2.5' : 'pl-3.5',
              floatingLabel ? 'pt-4 pb-1' : 'py-2',
              showNumberSteppers && 'naero-number-clean font-mono tabular-nums',
              'pr-2',
              className
            )}
            {...rest}
          />
        </div>

        <div className="flex items-center gap-1 pr-2 shrink-0">
          {rightIcon && <span className="text-[#666A73] px-1">{rightIcon}</span>}

          {showClear && (
            <button
              type="button"
              aria-label="Clear input"
              onClick={() => setNextValue('')}
              className="naero-ui-control p-1 rounded-[6px] text-[#666A73] hover:text-[#F2F1ED] hover:bg-[#24262B] cursor-pointer transition-all active:scale-90"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {showPwdToggle && (
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              disabled={disabled}
              onClick={() => setShowPassword((v) => !v)}
              className="naero-ui-control p-1.5 rounded-[6px] text-[#D8D8D5] hover:text-[#F2F1ED] hover:bg-[#24262B] cursor-pointer transition-all active:scale-90"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}

          {showCopy && (
            <button
              type="button"
              aria-label="Copy value"
              disabled={disabled || !val}
              onClick={() => void handleCopy()}
              className="naero-ui-control inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[#24262B] bg-[#141518] hover:bg-[#24262B] text-[11px] font-medium text-[#F2F1ED] cursor-pointer transition-all active:scale-95 disabled:opacity-40"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-[#F2F1ED]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}

          {showNumberSteppers && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Decrease"
                disabled={disabled || (typeof min === 'number' && Number(val) <= min)}
                onClick={() => adjustNumber(-step)}
                className="naero-ui-control w-6 h-6 rounded-[6px] border border-[#24262B] bg-[#141518] hover:bg-[#24262B] text-[#F2F1ED] inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                aria-label="Increase"
                disabled={disabled || (typeof max === 'number' && Number(val) >= max)}
                onClick={() => adjustNumber(step)}
                className="naero-ui-control w-6 h-6 rounded-[6px] border border-[#24262B] bg-[#141518] hover:bg-[#24262B] text-[#F2F1ED] inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {(statusCopy || showCount) && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] min-h-[16px]">
          <AnimatePresence mode="wait" initial={false}>
            {statusCopy ? (
              <motion.span
                key={`${resolvedState}-${statusCopy}`}
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 2 }}
                transition={{ duration: 0.14, ease: NAERO_TOKENS.easing.standard }}
                className={cn(
                  resolvedState === 'error'
                    ? 'text-[#B51F32]'
                    : resolvedState === 'success'
                      ? 'text-[#F2F1ED]'
                      : 'text-[#666A73]'
                )}
              >
                {statusCopy}
              </motion.span>
            ) : (
              <span key="empty" />
            )}
          </AnimatePresence>
          {showCount && (
            <span className="font-mono text-[#666A73] tabular-nums ml-auto">
              {val.length}
              {maxLength ? `/${maxLength}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export interface NaeroTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'defaultValue' | 'onChange'> {
  label?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (val: string) => void;
  onChange?: TextareaHTMLAttributes<HTMLTextAreaElement>['onChange'];
  state?: NaeroInputState;
  helperText?: string;
  errorMessage?: string;
  successMessage?: string;
  showCount?: boolean;
  copyable?: boolean;
}

export function NaeroTextarea({
  label,
  value,
  defaultValue = '',
  onValueChange,
  onChange,
  state = 'default',
  helperText,
  errorMessage,
  successMessage,
  showCount = true,
  maxLength,
  copyable = false,
  disabled = false,
  rows = 4,
  className,
  ...rest
}: NaeroTextareaProps) {
  const [internal, setInternal] = useState(defaultValue);
  const [copied, setCopied] = useState(false);
  const id = useId();
  const isControlled = value !== undefined;
  const val = isControlled ? value : internal;

  const resolvedState: NaeroInputState = errorMessage
    ? 'error'
    : successMessage
      ? 'success'
      : state;

  const borderCls =
    resolvedState === 'error'
      ? 'border-[#B51F32]/70 focus:border-[#B51F32]'
      : resolvedState === 'success'
        ? 'border-[#B51F32]/70 focus:border-[#B51F32]'
        : 'border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:shadow-[0_0_0_3px_rgba(163,171,184,0.10)]';

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        {label ? (
          <label htmlFor={id} className="text-xs font-medium text-[#D8D8D5]">
            {label}
          </label>
        ) : (
          <span />
        )}
        {copyable && val && (
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(val);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="naero-ui-control inline-flex items-center gap-1 text-[11px] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-[#F2F1ED]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>

      <textarea
        id={id}
        rows={rows}
        value={val}
        disabled={disabled}
        maxLength={maxLength}
        onChange={(e) => {
          if (!isControlled) setInternal(e.target.value);
          onValueChange?.(e.target.value);
          onChange?.(e);
        }}
        className={cn(
          'naero-ui-control naero-ui-scroll w-full rounded-[10px] border bg-[#141518] px-3.5 py-2.5 text-[13px] text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none transition-all duration-[180ms] disabled:opacity-45 disabled:cursor-not-allowed',
          borderCls,
          className
        )}
        {...rest}
      />

      {(errorMessage || successMessage || helperText || showCount) && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] min-h-[16px]">
          <AnimatePresence mode="wait" initial={false}>
            {(errorMessage || successMessage || helperText) ? (
              <motion.span
                key={`${resolvedState}-${errorMessage || successMessage || helperText}`}
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 2 }}
                transition={{ duration: 0.14, ease: NAERO_TOKENS.easing.standard }}
                className={cn(
                  resolvedState === 'error'
                    ? 'text-[#B51F32]'
                    : resolvedState === 'success'
                      ? 'text-[#F2F1ED]'
                      : 'text-[#666A73]'
                )}
              >
                {errorMessage || successMessage || helperText}
              </motion.span>
            ) : (
              <span key="empty" />
            )}
          </AnimatePresence>
          {showCount && (
            <span className="font-mono text-[#666A73] tabular-nums ml-auto">
              {val.length}
              {maxLength ? `/${maxLength}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
