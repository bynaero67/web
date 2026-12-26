import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, setMemorySessionToken } from '../../lib/api';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroUser } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';
import { useToast } from '../ui/Toast';
import {
  TurnstileWidget,
  useTurnstileConfig,
  type TurnstileWidgetHandle,
} from './TurnstileWidget';

interface OtpVerificationViewProps {
  email: string;
  maskedEmail: string;
  emailDelivered: boolean;
  emailDeliveryError?: string;
  previewOtp?: string;
  onVerified: (user: NaeroUser) => void;
  onBack: () => void;
  onChangeEmail?: () => void;
}

type OtpStatus = 'idle' | 'verifying' | 'invalid' | 'expired' | 'network' | 'success';

const RESEND_COOLDOWN_SECONDS = 60;

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function OtpVerificationView({
  email,
  maskedEmail,
  emailDelivered,
  emailDeliveryError,
  previewOtp,
  onVerified,
  onBack,
  onChangeEmail,
}: OtpVerificationViewProps) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [status, setStatus] = useState<OtpStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [resending, setResending] = useState(false);
  const [countdown, setCountdown] = useState(RESEND_COOLDOWN_SECONDS);
  const [currentPreviewOtp, setCurrentPreviewOtp] = useState<string | undefined>(previewOtp);
  const [deliveredViaResend, setDeliveredViaResend] = useState(emailDelivered);
  const [deliveryError, setDeliveryError] = useState<string | undefined>(emailDeliveryError);
  const [turnstileToken, setTurnstileToken] = useState('');

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);
  const submitLockRef = useRef(false);
  const { config: turnstileConfig } = useTurnstileConfig();
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const code = digits.join('');
  const isComplete = code.length === 6 && digits.every((d) => /^\d$/.test(d));
  const isVerifying = status === 'verifying';
  const isSuccess = status === 'success';
  const isErrorState = status === 'invalid' || status === 'expired' || status === 'network';

  const resetTurnstile = useCallback(() => {
    setTurnstileToken('');
    turnstileRef.current?.reset();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 180);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const submitCode = useCallback(
    async (rawCode: string) => {
      if (rawCode.length !== 6 || submitLockRef.current || isSuccess) return;
      if (turnstileConfig.enabled && !turnstileToken) {
        setStatus('invalid');
        setErrorMessage('Please complete the security check before verifying your code.');
        setShakeKey((k) => k + 1);
        return;
      }

      submitLockRef.current = true;
      setStatus('verifying');
      setErrorMessage(null);

      try {
        const res = await apiFetch<{
          verified?: boolean;
          sessionToken?: string;
          user?: NaeroUser;
          error?: string;
        }>('/api/auth/verify-otp', {
          method: 'POST',
          body: JSON.stringify({ email, code: rawCode, turnstileToken }),
        });

        if (res.ok && res.data.verified && res.data.user) {
          if (res.data.sessionToken) {
            setMemorySessionToken(res.data.sessionToken);
          }
          setStatus('success');
          toast({
            type: 'success',
            title: 'Email verified successfully.',
            description: `Redirecting you to your Naero account, ${res.data.user.username}.`,
            dedupeKey: 'otp-verify-success',
          });
          setTimeout(() => {
            onVerified(res.data.user!);
          }, 950);
          return;
        }

        const msg = res.data.error || 'Invalid verification code.';
        const expired = /expired/i.test(msg);
        resetTurnstile();

        if (res.status === 0 || res.status >= 500) {
          setStatus('network');
          setErrorMessage(msg);
          toast({
            type: 'error',
            title: 'Network error',
            description: 'Unable to verify right now. Please check your connection and try again.',
            dedupeKey: 'otp-network-error',
            action: {
              label: 'Retry',
              onClick: () => {
                void submitCode(rawCode);
              },
            },
          });
        } else if (expired) {
          setStatus('expired');
          setErrorMessage('Your verification code has expired. Request a new code.');
          setShakeKey((k) => k + 1);
          toast({
            type: 'warning',
            title: 'Code expired',
            description: 'Your verification code has expired. Request a new code.',
            dedupeKey: 'otp-expired',
          });
        } else {
          setStatus('invalid');
          setErrorMessage(msg);
          setShakeKey((k) => k + 1);
          toast({
            type: 'error',
            title: 'Invalid verification code',
            description: msg,
            dedupeKey: 'otp-invalid',
          });
          requestAnimationFrame(() => {
            inputRefs.current[5]?.focus();
          });
        }
      } catch {
        setStatus('network');
        setErrorMessage('Connection lost while verifying your email. Please try again.');
        resetTurnstile();
        toast({
          type: 'error',
          title: 'Network error',
          description: 'Connection interrupted while verifying your code.',
          dedupeKey: 'otp-network-error',
          action: {
            label: 'Retry',
            onClick: () => {
              void submitCode(rawCode);
            },
          },
        });
      } finally {
        submitLockRef.current = false;
      }
    },
    [email, isSuccess, onVerified, resetTurnstile, toast, turnstileConfig.enabled, turnstileToken]
  );

  const handleDigitChange = (index: number, raw: string) => {
    if (isVerifying || isSuccess) return;
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      if (isErrorState) {
        setStatus('idle');
        setErrorMessage(null);
      }
      return;
    }

    const next = [...digits];
    if (clean.length > 1) {
      const chars = clean.slice(0, 6 - index).split('');
      chars.forEach((ch, offset) => {
        next[index + offset] = ch;
      });
      setDigits(next);
      const nextFocus = Math.min(5, index + chars.length);
      inputRefs.current[nextFocus]?.focus();
    } else {
      next[index] = clean;
      setDigits(next);
      if (index < 5) {
        inputRefs.current[index + 1]?.focus();
      }
    }

    if (isErrorState) {
      setStatus('idle');
      setErrorMessage(null);
    }

    const joined = next.join('');
    if (
      joined.length === 6 &&
      next.every((d) => /^\d$/.test(d)) &&
      (!turnstileConfig.enabled || Boolean(turnstileToken))
    ) {
      void submitCode(joined);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (isVerifying || isSuccess) return;

    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter' && isComplete) {
      e.preventDefault();
      void submitCode(code);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (isVerifying || isSuccess) return;
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setStatus('idle');
    setErrorMessage(null);
    const focusIdx = Math.min(5, pasted.length === 6 ? 5 : pasted.length);
    inputRefs.current[focusIdx]?.focus();
    if (pasted.length === 6 && (!turnstileConfig.enabled || Boolean(turnstileToken))) {
      void submitCode(pasted);
    }
  };

  const handleResend = async () => {
    if (countdown > 0 || resending || isVerifying || isSuccess) return;
    if (turnstileConfig.enabled && !turnstileToken) {
      setStatus('invalid');
      setErrorMessage('Complete the security check before requesting a new code.');
      return;
    }

    setResending(true);
    setErrorMessage(null);
    if (isErrorState) setStatus('idle');

    try {
      const res = await apiFetch<{
        message?: string;
        retryAfter?: number;
        emailDelivered?: boolean;
        emailDeliveryError?: string;
        previewOtp?: string;
        error?: string;
      }>('/api/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email, turnstileToken }),
      });

      resetTurnstile();

      if (res.ok) {
        const nextWait =
          typeof res.data.retryAfter === 'number' && res.data.retryAfter > 0
            ? res.data.retryAfter
            : RESEND_COOLDOWN_SECONDS;
        setCountdown(nextWait);
        setDeliveredViaResend(Boolean(res.data.emailDelivered));
        setDeliveryError(res.data.emailDeliveryError);
        if (res.data.previewOtp) {
          setCurrentPreviewOtp(res.data.previewOtp);
        }
        setDigits(['', '', '', '', '', '']);
        setStatus('idle');
        inputRefs.current[0]?.focus();
        toast({
          type: 'success',
          title: 'New code sent',
          description: res.data.emailDelivered
            ? `A fresh 6-digit code was sent to ${maskedEmail}.`
            : `A fresh verification code was prepared for ${maskedEmail}.`,
          dedupeKey: 'otp-resend-ok',
        });
      } else {
        const msg = res.data.error || 'Could not send a new verification code.';
        setStatus(res.status === 0 || res.status >= 500 ? 'network' : 'invalid');
        setErrorMessage(msg);
        if (typeof res.data.retryAfter === 'number' && res.data.retryAfter > 0) {
          setCountdown(res.data.retryAfter);
        }
        toast({
          type: res.status === 429 ? 'warning' : 'error',
          title: res.status === 429 ? 'Please wait' : 'Resend failed',
          description: msg,
          dedupeKey: 'otp-resend-fail',
          ...(res.status === 0 || res.status >= 500
            ? {
                action: {
                  label: 'Retry',
                  onClick: () => {
                    void handleResend();
                  },
                },
              }
            : {}),
        });
      }
    } catch {
      setStatus('network');
      setErrorMessage('Network error while requesting a new verification code.');
      toast({
        type: 'error',
        title: 'Network error',
        description: 'Could not reach the server to resend your code.',
        dedupeKey: 'otp-resend-net',
        action: {
          label: 'Retry',
          onClick: () => {
            void handleResend();
          },
        },
      });
    } finally {
      setResending(false);
    }
  };

  const stagger = (delay: number) =>
    shouldReduce
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.34, delay, ease: NAERO_TOKENS.ease },
        };

  return (
    <section
      aria-label="Email verification"
      className="relative min-h-[100dvh] w-full flex items-center justify-center overflow-hidden bg-[#08090B] pb-noise px-4 py-8 sm:px-6 sm:py-12"
    >
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 pb-fine-grid opacity-30" />

      <motion.div
        initial={shouldReduce ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.34, ease: NAERO_TOKENS.ease }}
        className="relative z-10 w-full max-w-[468px] border border-[#24262B] bg-[#0D0E10]"
      >
        <div className="h-px w-full bg-gradient-to-r from-transparent via-[#B51F32] to-transparent" aria-hidden="true" />

        <div className="px-6 py-9 sm:px-10 sm:py-11 flex flex-col items-center text-center">
          <motion.div {...stagger(0.04)} className="flex items-center gap-3 mb-6">
            <ShatterLogo size="sm" interactive />
            <span className="font-poster text-lg tracking-[0.22em] uppercase text-[#F2F1ED]">
              Naero
            </span>
          </motion.div>

          <motion.div
            {...stagger(0.08)}
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-[#92949A] mb-4"
          >
            <span aria-hidden="true" className="w-1.5 h-1.5 bg-[#B51F32]" />
            <span>Security Verification</span>
          </motion.div>

          <motion.h1
            {...stagger(0.12)}
            className="font-editorial italic font-normal text-4xl sm:text-5xl text-[#F2F1ED] leading-[0.95]"
          >
            Verify Your Email
          </motion.h1>

          {/* 4. Description */}
          <motion.p
            {...stagger(0.16)}
            className="mt-2.5 text-[14px] leading-relaxed text-[#666A73] max-w-[34ch]"
          >
            We&apos;ve sent a verification code to your email address.
          </motion.p>

          {/* 5. Masked email address */}
          <motion.div
            {...stagger(0.2)}
            className="mt-4 inline-flex items-center gap-2 bg-[#141518] border border-[#24262B] px-3.5 py-2 max-w-full"
          >
            <Mail className="w-3.5 h-3.5 text-[#92949A] shrink-0" aria-hidden="true" />
            <span className="font-mono text-[12px] text-[#D8D8D5] truncate">
              {maskedEmail}
            </span>
          </motion.div>

          {/* Preview OTP / Delivery Fallback Notices */}
          {!deliveredViaResend && currentPreviewOtp && (
            <motion.div
              {...stagger(0.22)}
              className="mt-5 w-full rounded-2xl bg-[#1B1D21] border border-[#383B42] p-3.5 text-left text-xs space-y-2"
            >
              <p className="font-medium text-[#D8D8D5]">Direct Verification Code</p>
              <p className="text-[#666A73] leading-relaxed">
                {deliveryError
                  ? `Email delivery returned an error (${deliveryError}). Use this one-time code to continue:`
                  : 'Email delivery is unavailable right now. Use this one-time code to continue:'}
              </p>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="font-mono text-base font-semibold text-[#F2F1ED] tracking-[0.26em]">
                  {currentPreviewOtp}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const chars = currentPreviewOtp.slice(0, 6).split('');
                    if (chars.length === 6) {
                      setDigits(chars);
                      setStatus('idle');
                      setErrorMessage(null);
                      void submitCode(currentPreviewOtp);
                    }
                  }}
                  className="text-xs font-medium text-[#D8D8D5] hover:text-[#F2F1ED] underline underline-offset-4 transition-colors cursor-pointer shrink-0"
                >
                  Auto-fill &amp; verify
                </button>
              </div>
            </motion.div>
          )}

          {!deliveredViaResend && !currentPreviewOtp && (
            <motion.div
              {...stagger(0.22)}
              role="alert"
              className="mt-5 w-full rounded-2xl bg-[#1B1D21] border border-[#383B42] p-3.5 text-left text-xs text-[#D8D8D5] space-y-1"
            >
              <p className="font-medium text-[#F2F1ED]">Verification email unavailable</p>
              <p className="text-[#666A73] leading-relaxed">
                {deliveryError
                  ? `Email delivery returned: ${deliveryError}. `
                  : 'Outbound email delivery is not configured on this server. '}
                Contact an administrator or try requesting a new code once mail delivery is active.
              </p>
            </motion.div>
          )}

          {/* 6. Six-digit OTP input */}
          <motion.div
            key={shakeKey}
            {...stagger(0.24)}
            animate={
              !shouldReduce && shakeKey > 0 && isErrorState
                ? { x: [0, -9, 9, -6, 6, -3, 3, 0] }
                : { x: 0, opacity: 1, y: 0 }
            }
            transition={
              shakeKey > 0 && isErrorState
                ? { duration: 0.38, ease: 'easeInOut' }
                : { duration: 0.34, delay: 0.24, ease: NAERO_TOKENS.ease }
            }
            role="group"
            aria-label="Six-digit verification code"
            className="mt-7 w-full grid grid-cols-6 gap-2 sm:gap-2.5"
          >
            {digits.map((digit, index) => {
              const isFocused = focusedIndex === index && !isVerifying && !isSuccess;
              const isFilled = digit !== '';

              return (
                <motion.div
                  key={index}
                  animate={
                    shouldReduce
                      ? undefined
                      : isSuccess
                        ? { scale: [1, 1.07, 1], y: [0, -3, 0] }
                        : isFocused
                          ? { scale: 1.04 }
                          : isFilled
                            ? { scale: 1 }
                            : { scale: 1 }
                  }
                  transition={
                    isSuccess
                      ? { duration: 0.36, delay: index * 0.045, ease: NAERO_TOKENS.ease }
                      : { duration: 0.2, ease: NAERO_TOKENS.ease }
                  }
                  className="relative"
                >
                  <input
                    ref={(el) => {
                      inputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    value={digit}
                    disabled={isVerifying || isSuccess}
                    onFocus={(e) => {
                      setFocusedIndex(index);
                      e.target.select();
                    }}
                    onBlur={() => {
                      setFocusedIndex((prev) => (prev === index ? -1 : prev));
                    }}
                    onChange={(e) => handleDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    onPaste={handlePaste}
                    aria-label={`Digit ${index + 1} of 6`}
                    aria-invalid={isErrorState}
                    className={`aspect-square w-full min-h-[48px] sm:min-h-[56px] border text-center font-mono text-[clamp(1.25rem,4vw,1.625rem)] font-medium outline-none transition-all duration-150 disabled:cursor-not-allowed ${
                      isSuccess
                        ? 'bg-[#F2F1ED] border-[#F2F1ED] text-[#08090B]'
                        : isErrorState
                          ? 'bg-[#08090B] border-[#B51F32] text-[#B51F32]'
                          : isFocused
                            ? 'bg-[#08090B] border-[#B51F32] text-[#F2F1ED]'
                            : isFilled
                              ? 'bg-[#141518] border-[#666A73] text-[#F2F1ED]'
                              : 'bg-[#08090B] border-[#24262B] text-[#F2F1ED] hover:border-[#383B42]'
                    }`}
                  />
                </motion.div>
              );
            })}
          </motion.div>

          {/* Optional Turnstile security check */}
          <div className="mt-4 w-full flex justify-center">
            <TurnstileWidget
              ref={turnstileRef}
              action="verify_otp"
              onToken={(tok) => {
                setTurnstileToken(tok);
                if (tok && errorMessage?.toLowerCase().includes('security check')) {
                  setErrorMessage(null);
                  setStatus('idle');
                }
              }}
              onError={(msg) => {
                setStatus('invalid');
                setErrorMessage(msg);
              }}
            />
          </div>

          {/* Animated Status / Feedback Row */}
          <div className="w-full min-h-[28px] mt-3 flex items-center justify-center">
            <AnimatePresence mode="wait">
              {isSuccess ? (
                <motion.div
                  key="success"
                  role="status"
                  aria-live="polite"
                  initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
                  className="inline-flex items-center gap-2 text-[13px] font-medium text-[#F2F1ED]"
                >
                  <motion.span
                    initial={shouldReduce ? false : { scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                    className="w-5 h-5 border border-[#F2F1ED]/40 bg-[#F2F1ED]/10 flex items-center justify-center"
                  >
                    <Check className="w-3 h-3 text-[#F2F1ED]" strokeWidth={2.5} aria-hidden="true" />
                  </motion.span>
                  <span>Email verified successfully.</span>
                </motion.div>
              ) : isVerifying ? (
                <motion.div
                  key="verifying"
                  role="status"
                  aria-live="polite"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="inline-flex items-center gap-2 text-[13px] text-[#D8D8D5]"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D8D8D5]" aria-hidden="true" />
                  <span>Verifying your email...</span>
                </motion.div>
              ) : resending ? (
                <motion.div
                  key="resending"
                  role="status"
                  aria-live="polite"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="inline-flex items-center gap-2 text-[13px] text-[#D8D8D5]"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D8D8D5]" aria-hidden="true" />
                  <span>Sending a new verification code...</span>
                </motion.div>
              ) : errorMessage ? (
                <motion.div
                  key={`error-${errorMessage}`}
                  role="alert"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="w-full flex items-center justify-center gap-2 bg-[#1B1D21] border border-[#B51F32]/50 px-3 py-2 text-[12px] text-[#F2F1ED]"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
                  <span className="text-left leading-snug">{errorMessage}</span>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          {/* 7. Verify Account primary button */}
          <motion.button
            {...stagger(0.28)}
            type="button"
            disabled={!isComplete || isVerifying || isSuccess}
            whileHover={
              shouldReduce || !isComplete || isVerifying || isSuccess
                ? undefined
                : { scale: 1.012 }
            }
            whileTap={
              shouldReduce || !isComplete || isVerifying || isSuccess
                ? undefined
                : { scale: 0.985 }
            }
            transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
            onClick={() => void submitCode(code)}
            className="mt-5 w-full h-12 bg-[#F2F1ED] text-[#08090B] hover:bg-[#B51F32] hover:text-[#F2F1ED] font-mono text-[11px] font-medium uppercase tracking-[0.18em] transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:bg-[#1B1D21] disabled:text-[#666A73] disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]"
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Verifying your email...</span>
              </>
            ) : isSuccess ? (
              <>
                <Check className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
                <span>Verified</span>
              </>
            ) : (
              <span>Verify Account</span>
            )}
          </motion.button>

          {/* 8. Resend code countdown */}
          <motion.div
            {...stagger(0.32)}
            className="mt-6 w-full flex flex-col items-center gap-1.5 text-[13px]"
          >
            <span className="text-[#666A73]">Didn&apos;t receive the code?</span>
            {countdown > 0 ? (
              <span className="font-mono text-[12.5px] text-[#666A73] tabular-nums">
                Resend code in{' '}
                <span className="text-[#D8D8D5]">{formatTimer(countdown)}</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={resending || isVerifying || isSuccess}
                onClick={() => void handleResend()}
                className="inline-flex items-center gap-1.5 font-medium text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#666A73] rounded-md px-2 py-0.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{resending ? 'Sending a new verification code...' : 'Resend code'}</span>
              </button>
            )}
          </motion.div>

          {/* Divider */}
          <div className="mt-6 w-full h-px bg-[#383B42]/55" aria-hidden="true" />

          {/* 9. Change email / Back to login links */}
          <motion.div
            {...stagger(0.36)}
            className="mt-5 flex flex-wrap items-center justify-center gap-4"
          >
            {onChangeEmail && (
              <button
                type="button"
                onClick={onChangeEmail}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#D8D8D5] hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#666A73] rounded-md px-2 py-1"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Change email</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#666A73] hover:text-[#D8D8D5] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#666A73] rounded-md px-2 py-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to login</span>
            </button>
          </motion.div>
        </div>
      </motion.div>
    </section>
  );
}
