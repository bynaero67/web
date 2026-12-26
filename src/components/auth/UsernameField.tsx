import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, CheckCircle2, Loader2, User, XCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { NAERO_TOKENS } from '../../lib/designSystem';

export type UsernameStatus = 'idle' | 'checking' | 'available' | 'unavailable' | 'invalid';

interface UsernameFieldProps {
  value: string;
  onChange: (value: string) => void;
  onStatusChange?: (status: UsernameStatus) => void;
  externalError?: string | null;
}

export function UsernameField({
  value,
  onChange,
  onStatusChange,
  externalError,
}: UsernameFieldProps) {
  const [status, setStatus] = useState<UsernameStatus>('idle');
  const [message, setMessage] = useState<string>('');
  const shouldReduce = useReducedMotion();

  useEffect(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      setStatus('idle');
      setMessage('');
      onStatusChange?.('idle');
      return;
    }

    if (/\s/.test(trimmed)) {
      setStatus('invalid');
      setMessage('Username cannot contain spaces.');
      onStatusChange?.('invalid');
      return;
    }
    if (trimmed.length < 3 || trimmed.length > 20) {
      setStatus('invalid');
      setMessage('Username must be 3 to 20 characters.');
      onStatusChange?.('invalid');
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(trimmed)) {
      setStatus('invalid');
      setMessage('Use letters, numbers, and underscores only.');
      onStatusChange?.('invalid');
      return;
    }

    setStatus('checking');
    setMessage('Checking availability...');
    onStatusChange?.('checking');

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await apiFetch<{ valid: boolean; available: boolean; reason: string }>(
        `/api/auth/check-username?username=${encodeURIComponent(trimmed)}`,
        { signal: controller.signal }
      );
      if (cancelled) return;

      if (!res.ok) {
        setStatus('idle');
        setMessage('');
        onStatusChange?.('idle');
        return;
      }

      if (!res.data.valid) {
        setStatus('invalid');
        setMessage(res.data.reason || 'Invalid username.');
        onStatusChange?.('invalid');
      } else if (res.data.available) {
        setStatus('available');
        setMessage('Username available');
        onStatusChange?.('available');
      } else {
        setStatus('unavailable');
        setMessage('Username already taken');
        onStatusChange?.('unavailable');
      }
    }, 350);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [value, onStatusChange]);

  const effectiveError = externalError || (status === 'unavailable' || status === 'invalid' ? message : null);

  const borderClass = effectiveError
    ? 'border-[#B51F32] focus:border-[#B51F32] focus:ring-1 focus:ring-[#B51F32]/25'
    : status === 'available'
      ? 'border-[#D8D8D5] focus:border-[#F2F1ED] focus:ring-1 focus:ring-[#F2F1ED]/15'
      : 'border-[#24262B] hover:border-[#383B42] focus:border-[#B51F32] focus:ring-1 focus:ring-[#B51F32]/15';

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label htmlFor="register-username" className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#D8D8D5]">
          Username
        </label>
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#666A73]">3–20 chars · A-Z, 0-9, _</span>
      </div>

      <div className="relative group">
        <User
          className="w-4 h-4 text-[#666A73] group-focus-within:text-[#F2F1ED] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />

        <input
          id="register-username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="naero_member"
          aria-describedby="username-availability-msg"
          aria-invalid={Boolean(effectiveError)}
          className={`w-full h-11 pl-10 pr-10 text-sm bg-[#0D0E10] border text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none transition-all duration-150 ${borderClass}`}
        />

        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
          <AnimatePresence mode="wait">
            {status === 'checking' && (
              <motion.span key="checking" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.14 }} className="block">
                <Loader2 className="w-4 h-4 text-[#92949A] animate-spin" aria-hidden="true" />
              </motion.span>
            )}
            {!externalError && status === 'available' && (
              <motion.span key="available" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }} className="block">
                <CheckCircle2 className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
              </motion.span>
            )}
            {(status === 'unavailable' || Boolean(externalError)) && (
              <motion.span key="unavailable" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }} className="block">
                <XCircle className="w-4 h-4 text-[#B51F32]" aria-hidden="true" />
              </motion.span>
            )}
            {!externalError && status === 'invalid' && (
              <motion.span key="invalid" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }} className="block">
                <AlertCircle className="w-4 h-4 text-[#B51F32]" aria-hidden="true" />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div id="username-availability-msg" aria-live="polite" className="min-h-[18px] mt-1.5">
        <AnimatePresence mode="wait">
          {(effectiveError || (status !== 'idle' && message)) && (
            <motion.p
              key={`${status}-${effectiveError || message}`}
              initial={shouldReduce ? false : { opacity: 0, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
              transition={{ duration: 0.15, ease: NAERO_TOKENS.ease }}
              className={`font-mono text-[11px] ${
                effectiveError
                  ? 'text-[#B51F32]'
                  : status === 'available'
                    ? 'text-[#F2F1ED]'
                    : 'text-[#92949A]'
              }`}
            >
              {effectiveError || message}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
