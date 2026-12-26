import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

interface AuthInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  id: string;
  label?: string;
  icon?: ReactNode;
  error?: string | null;
  success?: string | null;
  rightSlot?: ReactNode;
  wrapperClassName?: string;
  allowPasswordToggle?: boolean;
}

export function AuthInput({
  id,
  label,
  icon,
  error,
  success,
  rightSlot,
  wrapperClassName,
  allowPasswordToggle = false,
  type = 'text',
  ...inputProps
}: AuthInputProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState(false);
  const shouldReduce = useReducedMotion();

  const isPassword = type === 'password' && allowPasswordToggle;
  const resolvedType = isPassword ? (showPassword ? 'text' : 'password') : type;
  const hasRightAdornment = isPassword || Boolean(success && !error);

  const borderClass = error
    ? 'border-[#B51F32] focus:border-[#B51F32] focus:ring-[#B51F32]/25'
    : success
      ? 'border-[#D8D8D5] focus:border-[#F2F1ED] focus:ring-[#F2F1ED]/15'
      : 'border-[#24262B] hover:border-[#383B42] focus:border-[#B51F32] focus:ring-[#B51F32]/15';

  return (
    <div className={wrapperClassName}>
      {(label || rightSlot) && (
        <div className="flex items-center justify-between gap-2 mb-1.5">
          {label && (
            <label
              htmlFor={id}
              className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#D8D8D5] transition-colors"
            >
              {label}
            </label>
          )}
          {rightSlot}
        </div>
      )}

      <div className="relative group">
        {icon && (
          <span
            className={cn(
              'absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors duration-150',
              error
                ? 'text-[#B51F32]'
                : focused
                  ? 'text-[#F2F1ED]'
                  : 'text-[#666A73]'
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}

        <input
          {...inputProps}
          id={id}
          type={resolvedType}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-msg` : success ? `${id}-msg` : inputProps['aria-describedby']}
          onFocus={(e) => {
            setFocused(true);
            inputProps.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            inputProps.onBlur?.(e);
          }}
          className={cn(
            'relative w-full h-11 bg-[#0D0E10] border text-sm text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:ring-1 transition-all duration-150',
            icon ? 'pl-10' : 'pl-3.5',
            hasRightAdornment ? 'pr-10' : 'pr-3.5',
            borderClass
          )}
        />

        {isPassword ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 text-[#666A73] hover:text-[#F2F1ED] flex items-center justify-center transition-colors cursor-pointer"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        ) : (
          success &&
          !error && (
            <span
              className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            >
              <CheckCircle2 className="w-4 h-4 text-[#D8D8D5]" />
            </span>
          )
        )}
      </div>

      <div id={`${id}-msg`} aria-live="polite" className="min-h-[18px] mt-1">
        <AnimatePresence mode="wait">
          {error ? (
            <motion.p
              key={`err-${error}`}
              initial={shouldReduce ? false : { opacity: 0, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
              className="flex items-center gap-1.5 font-mono text-[11px] text-[#B51F32]"
            >
              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </motion.p>
          ) : success ? (
            <motion.p
              key={`ok-${success}`}
              initial={shouldReduce ? false : { opacity: 0, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
              className="font-mono text-[11px] text-[#D8D8D5]"
            >
              {success}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
