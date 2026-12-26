import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { AlertCircle, Check, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { NAERO_TOKENS } from '../../lib/designSystem';
import {
  TurnstileWidget,
  useTurnstileConfig,
  type TurnstileWidgetHandle,
} from '../auth/TurnstileWidget';

const STORAGE_KEY = 'naero_browser_checked_v2';
const CHECK_DURATION_MS = 2350;
const REDUCED_DURATION_MS = 750;
const COMPLETE_HOLD_MS = 420;

const LOADER_PARTICLES = [
  { left: '12%', top: '22%', size: 2, delay: 0, duration: 7.5 },
  { left: '24%', top: '76%', size: 1.5, delay: 1.2, duration: 9 },
  { left: '78%', top: '18%', size: 2, delay: 0.6, duration: 8.2 },
  { left: '88%', top: '68%', size: 1.5, delay: 2.0, duration: 10 },
  { left: '38%', top: '14%', size: 1.5, delay: 1.7, duration: 8.8 },
  { left: '66%', top: '84%', size: 2, delay: 0.9, duration: 9.4 },
] as const;

const RADAR_BLIPS = [
  { cx: 74, cy: 30, delay: 0.2 },
  { cx: 28, cy: 64, delay: 1.8 },
  { cx: 68, cy: 76, delay: 3.1 },
] as const;

function hasCompletedSessionCheck(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markSessionCheckCompleted(): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
}

type GatePhase = 'checking' | 'awaiting-turnstile' | 'verifying-server' | 'error' | 'done';

function getStatusMessage(phase: GatePhase, progress: number): string {
  switch (phase) {
    case 'done':
      return 'Access cleared. Opening NAERO...';
    case 'verifying-server':
      return 'Verifying browser token with server...';
    case 'awaiting-turnstile':
      return 'Complete the security check below to continue.';
    case 'error':
      return 'Verification failed — please retry.';
    default:
      if (progress >= 0.72) return 'Finalizing session handshake...';
      if (progress >= 0.34) return 'Inspecting environment...';
      return 'Initializing access gate...';
  }
}

export function BrowserCheckGate() {
  const shouldReduce = Boolean(useReducedMotion());
  const { config: turnstileConfig, loading: configLoading } = useTurnstileConfig();
  const [visible, setVisible] = useState(true);
  const [phase, setPhase] = useState<GatePhase>('checking');
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [serverCookieChecked, setServerCookieChecked] = useState(false);
  const [needsChallenge, setNeedsChallenge] = useState(false);
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);
  const verifyingRef = useRef(false);
  const mountedRef = useRef(true);

  // Subtle cursor-driven 3D tilt for the metallic official logo centerpiece
  const ptrX = useMotionValue(0);
  const ptrY = useMotionValue(0);
  const smoothPtrX = useSpring(ptrX, { stiffness: 90, damping: 20, mass: 0.6 });
  const smoothPtrY = useSpring(ptrY, { stiffness: 90, damping: 20, mass: 0.6 });
  const logoRotateY = useTransform(smoothPtrX, [-1, 1], [-14, 14]);
  const logoRotateX = useTransform(smoothPtrY, [-1, 1], [10, -10]);
  const logoShiftX = useTransform(smoothPtrX, [-1, 1], [-6, 6]);
  const logoShiftY = useTransform(smoothPtrY, [-1, 1], [-5, 5]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!visible || shouldReduce) return;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse) return;

    const onPointerMove = (e: PointerEvent) => {
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      ptrX.set(Math.max(-1, Math.min(1, (e.clientX / vw) * 2 - 1)));
      ptrY.set(Math.max(-1, Math.min(1, (e.clientY / vh) * 2 - 1)));
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [ptrX, ptrY, shouldReduce, visible]);

  const finishAndDismiss = useCallback(() => {
    if (!mountedRef.current) return;
    setProgress(1);
    setErrorMessage(null);
    setPhase('done');
    markSessionCheckCompleted();
    window.setTimeout(() => {
      if (mountedRef.current) setVisible(false);
    }, COMPLETE_HOLD_MS);
  }, []);

  // Lock page scroll while the gate is visible
  useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [visible]);

  // Step 1: Check config & server-verified browser-check cookie
  useEffect(() => {
    if (configLoading || !visible) return;

    let cancelled = false;

    if (!turnstileConfig.enabled) {
      if (hasCompletedSessionCheck()) {
        setVisible(false);
        return;
      }

      const duration = shouldReduce ? REDUCED_DURATION_MS : CHECK_DURATION_MS;
      const start = performance.now();
      let rafId = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        const elapsed = now - start;
        const raw = Math.min(1, elapsed / duration);
        const eased = 1 - Math.pow(1 - raw, 2.35);
        setProgress(eased);

        if (raw < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          finishAndDismiss();
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
      };
    }

    // Turnstile IS enabled: always verify with the backend cookie (never trust sessionStorage alone).
    let rafId = 0;
    const start = performance.now();
    const animateToward = () => {
      if (cancelled) return;
      const raw = Math.min(1, (performance.now() - start) / 1400);
      setProgress(0.68 * (1 - Math.pow(1 - raw, 2)));
      if (raw < 1) {
        rafId = requestAnimationFrame(animateToward);
      }
    };
    rafId = requestAnimationFrame(animateToward);

    void apiFetch<{ verified?: boolean; required?: boolean }>('/api/security/browser-check')
      .then((res) => {
        if (cancelled) return;
        setServerCookieChecked(true);
        if (res.ok && res.data.verified) {
          cancelAnimationFrame(rafId);
          finishAndDismiss();
        } else {
          setNeedsChallenge(true);
          setPhase('awaiting-turnstile');
          setProgress((prev) => Math.max(prev, 0.68));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setServerCookieChecked(true);
        setNeedsChallenge(true);
        setPhase('awaiting-turnstile');
        setProgress((prev) => Math.max(prev, 0.68));
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [configLoading, finishAndDismiss, shouldReduce, turnstileConfig.enabled, visible]);

  const handleTurnstileToken = useCallback(
    async (token: string) => {
      if (!token) return;
      if (verifyingRef.current) return;
      verifyingRef.current = true;
      setErrorMessage(null);
      setPhase('verifying-server');
      setProgress(0.86);

      try {
        const res = await apiFetch<{ verified?: boolean; error?: string }>(
          '/api/security/browser-check',
          {
            method: 'POST',
            body: JSON.stringify({ turnstileToken: token }),
          }
        );

        if (!mountedRef.current) return;

        if (res.ok && res.data.verified) {
          finishAndDismiss();
        } else {
          setPhase('error');
          setProgress(0.68);
          setErrorMessage(
            res.data.error || 'Security verification failed. Please complete the check again.'
          );
          turnstileRef.current?.reset();
        }
      } catch {
        if (!mountedRef.current) return;
        setPhase('error');
        setProgress(0.68);
        setErrorMessage('Could not reach the server to verify your browser. Please retry.');
        turnstileRef.current?.reset();
      } finally {
        verifyingRef.current = false;
      }
    },
    [finishAndDismiss]
  );

  const handleTurnstileError = useCallback((msg: string) => {
    setPhase('error');
    setErrorMessage(msg);
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setPhase('awaiting-turnstile');
    setProgress(0.68);
    setErrorMessage('Security check expired. Please complete it again.');
  }, []);

  const handleManualRetry = useCallback(() => {
    setErrorMessage(null);
    setPhase('awaiting-turnstile');
    setProgress(0.68);
    turnstileRef.current?.reset();
  }, []);

  const done = phase === 'done';
  const percent = Math.round(progress * 100);
  const statusText = getStatusMessage(phase, progress);
  const showTurnstile = turnstileConfig.enabled && serverCookieChecked && needsChallenge && !done;
  const isIndeterminate = phase === 'awaiting-turnstile' || (turnstileConfig.enabled && phase === 'checking');
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';

  const gateStateLabel = done
    ? 'CLEARED'
    : phase === 'error'
      ? 'RETRY'
      : phase === 'verifying-server'
        ? 'VERIFYING'
        : phase === 'awaiting-turnstile'
          ? 'AWAITING'
          : 'ACTIVE';

  const requestStateLabel = done
    ? 'APPROVED'
    : phase === 'error'
      ? 'BLOCKED'
      : 'PROCESSING';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="browser-check-gate"
          role="status"
          aria-live="polite"
          aria-label="Checking your browser"
          initial={{ opacity: 1 }}
          exit={
            shouldReduce
              ? { opacity: 0, transition: { duration: 0.25 } }
              : {
                  opacity: 0,
                  scale: 1.015,
                  transition: { duration: 0.45, ease: NAERO_TOKENS.ease },
                }
          }
          className={`fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overflow-x-hidden bg-[#08090B] px-4 py-8 sm:px-6 ${
            done ? 'pointer-events-none' : ''
          }`}
        >
          {/* Faint technical blueprint grid with radial vignette */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 opacity-[0.22]"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(242,241,237,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(242,241,237,0.05) 1px, transparent 1px)',
              backgroundSize: '44px 44px',
              maskImage: 'radial-gradient(ellipse 68% 64% at 50% 50%, #000 12%, transparent 100%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 68% 64% at 50% 50%, #000 12%, transparent 100%)',
            }}
          />

          {/* Thin geometric construction crosshairs & corner coordinates (desktop/tablet) */}
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 hidden sm:block">
            <div className="absolute left-0 right-0 top-1/2 h-px bg-[#24262B]/45" />
            <div className="absolute bottom-0 top-0 left-1/2 w-px bg-[#24262B]/45" />
            <div className="absolute left-6 top-6 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.22em] text-[#666A73]">
              <span className="h-px w-5 bg-[#B51F32]/70" />
              <span>SEC // GATE-01</span>
            </div>
            <div className="absolute right-6 top-6 font-mono text-[9px] uppercase tracking-[0.22em] text-[#666A73]">
              00.00 : 00.00
            </div>
            <div className="absolute bottom-6 left-6 font-mono text-[9px] uppercase tracking-[0.22em] text-[#666A73]">
              {BRAND.domain}
            </div>
            <div className="absolute bottom-6 right-6 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.22em] text-[#666A73]">
              <span>RESTRICTED</span>
              <span className="h-[4px] w-[4px] bg-[#B51F32]" />
            </div>
          </div>

          {/* Restrained crimson atmospheric backlight */}
          <motion.div
            aria-hidden="true"
            animate={
              shouldReduce
                ? undefined
                : {
                    opacity: done ? 0.28 : phase === 'error' ? 0.24 : [0.16, 0.26, 0.16],
                    scale: done ? 1.08 : [0.97, 1.03, 0.97],
                  }
            }
            transition={{
              duration: done ? 0.4 : 4.2,
              repeat: done ? 0 : Infinity,
              ease: 'easeInOut',
            }}
            className="pointer-events-none fixed h-[min(92vw,520px)] w-[min(92vw,520px)] rounded-full blur-[110px]"
            style={{
              background:
                'radial-gradient(circle, rgba(181,31,50,0.52) 0%, rgba(128,28,43,0.22) 38%, rgba(8,9,11,0) 72%)',
            }}
          />

          {/* Subtle floating dust particles (desktop only) */}
          {!shouldReduce && (
            <div aria-hidden="true" className="pointer-events-none fixed inset-0 hidden md:block">
              {LOADER_PARTICLES.map((p, idx) => (
                <motion.span
                  key={idx}
                  initial={{ opacity: 0.15, y: 0 }}
                  animate={{ opacity: [0.1, 0.35, 0.1], y: [-10, 8, -10] }}
                  transition={{
                    duration: p.duration,
                    delay: p.delay,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                  className="absolute bg-[#F2F1ED]"
                  style={{
                    left: p.left,
                    top: p.top,
                    width: `${p.size}px`,
                    height: `${p.size}px`,
                  }}
                />
              ))}
            </div>
          )}

          {/* Main restricted-access loader panel */}
          <motion.div
            initial={shouldReduce ? false : { opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              shouldReduce
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    y: -10,
                    scale: 0.99,
                    transition: { duration: 0.32, ease: NAERO_TOKENS.ease },
                  }
            }
            transition={{ duration: 0.45, ease: NAERO_TOKENS.ease }}
            className="relative w-full max-w-[468px] overflow-hidden border border-[#24262B] bg-[#0D0E10]/94 px-5 py-7 sm:px-8 sm:py-9 shadow-[0_32px_90px_rgba(0,0,0,0.82)] backdrop-blur-md"
          >
            {/* Sharp square crimson corner brackets */}
            <span aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-3 w-3 border-l border-t border-[#B51F32]" />
            <span aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-3 w-3 border-r border-t border-[#B51F32]" />
            <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b border-l border-[#B51F32]" />
            <span aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b border-r border-[#B51F32]" />

            {/* Subtle top hairline sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#B51F32]/75 to-transparent"
            />

            {/* Smooth crimson scanline sweeping vertically across panel */}
            {!shouldReduce && !done && (
              <motion.div
                aria-hidden="true"
                initial={{ y: '-20%' }}
                animate={{ y: '520%' }}
                transition={{ duration: 4.8, repeat: Infinity, ease: 'linear' }}
                className="pointer-events-none absolute inset-x-0 top-0 h-16"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(181,31,50,0) 0%, rgba(181,31,50,0.06) 76%, rgba(181,31,50,0.34) 100%)',
                }}
              />
            )}

            {/* Header bar */}
            <div className="relative z-10 mb-5 flex items-center justify-between gap-3 border-b border-[#24262B] pb-3 font-mono text-[10px] uppercase tracking-[0.2em]">
              <span className="flex items-center gap-2 text-[#D8D8D5]">
                <span
                  className={`inline-block h-[5px] w-[5px] ${
                    done ? 'bg-[#F2F1ED]' : phase === 'error' ? 'bg-[#B51F32]' : 'bg-[#B51F32]'
                  }`}
                />
                {BRAND.name} // ACCESS GATE
              </span>
              <span className="text-[#666A73]">{gateStateLabel}</span>
            </div>

            {/* Security radar + Floating 3D official NAERO metallic emblem */}
            <div className="relative z-10 mx-auto mb-6 flex h-[176px] w-[176px] sm:h-[196px] sm:w-[196px] items-center justify-center">
              {/* Understated Security Radar behind logo */}
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <circle cx="50" cy="50" r="46" fill="none" stroke="#383B42" strokeWidth="0.5" strokeOpacity="0.6" />
                <circle cx="50" cy="50" r="33" fill="none" stroke="#B51F32" strokeWidth="0.45" strokeOpacity="0.28" strokeDasharray="2 3" />
                <circle cx="50" cy="50" r="20" fill="none" stroke="#383B42" strokeWidth="0.45" strokeOpacity="0.55" />
                <line x1="50" y1="2" x2="50" y2="98" stroke="#24262B" strokeWidth="0.5" />
                <line x1="2" y1="50" x2="98" y2="50" stroke="#24262B" strokeWidth="0.5" />
                {!shouldReduce &&
                  RADAR_BLIPS.map((blip, idx) => (
                    <motion.circle
                      key={idx}
                      cx={blip.cx}
                      cy={blip.cy}
                      r="1.15"
                      fill="#B51F32"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: [0, 0.75, 0] }}
                      transition={{
                        duration: 3.8,
                        delay: blip.delay,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                    />
                  ))}
              </svg>

              {/* Rotating crimson radar scan sweep */}
              {!shouldReduce && !done && (
                <motion.div
                  aria-hidden="true"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 5.2, repeat: Infinity, ease: 'linear' }}
                  className="pointer-events-none absolute inset-[4%] rounded-full"
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(181,31,50,0) 0deg, rgba(181,31,50,0) 292deg, rgba(181,31,50,0.22) 354deg, rgba(181,31,50,0.52) 360deg)',
                    WebkitMaskImage:
                      'radial-gradient(circle, transparent 18%, #000 100%)',
                    maskImage: 'radial-gradient(circle, transparent 18%, #000 100%)',
                  }}
                />
              )}

              {/* Soft ambient shadow floor beneath floating emblem */}
              <motion.div
                aria-hidden="true"
                animate={shouldReduce ? undefined : { scaleX: [0.92, 1.06, 0.92], opacity: [0.42, 0.64, 0.42] }}
                transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute bottom-3 h-3 w-24 rounded-full bg-black/80 blur-md"
              />

              {/* Dimensional 3D layered official NAERO logo (zero redrawing or distortion) */}
              <div
                className="relative flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center"
                style={{ perspective: '760px' }}
              >
                <motion.div
                  animate={
                    shouldReduce
                      ? undefined
                      : {
                          y: [0, -6, 0],
                          rotateZ: [-0.8, 0.8, -0.8],
                        }
                  }
                  transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
                  className="relative h-full w-full"
                  style={{ transformStyle: 'preserve-3d' }}
                >
                  <motion.div
                    style={
                      shouldReduce
                        ? { transformStyle: 'preserve-3d' }
                        : {
                            transformStyle: 'preserve-3d',
                            rotateX: logoRotateX,
                            rotateY: logoRotateY,
                            x: logoShiftX,
                            y: logoShiftY,
                          }
                    }
                    className="relative h-full w-full"
                  >
                    {/* Graphite metallic extrusion depth layers (exact silhouette) */}
                    <img
                      src={BRAND.logoSrc}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain select-none opacity-65 brightness-[0.18] contrast-125"
                      style={{ transform: 'translateZ(-12px) scale(1.01)' }}
                    />
                    <img
                      src={BRAND.logoSrc}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain select-none opacity-75 brightness-[0.28] contrast-125"
                      style={{ transform: 'translateZ(-8px)' }}
                    />
                    <img
                      src={BRAND.logoSrc}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain select-none opacity-60"
                      style={{
                        transform: 'translateZ(-4px)',
                        filter:
                          'brightness(0.65) saturate(1.5) drop-shadow(0 0 12px rgba(181,31,50,0.48))',
                      }}
                    />
                    {/* Front razor-sharp official uploaded crimson emblem */}
                    <img
                      src={BRAND.logoSrc}
                      alt={`${BRAND.name} official logo`}
                      draggable={false}
                      className="relative h-full w-full object-contain select-none"
                      style={{
                        transform: 'translateZ(2px)',
                        filter:
                          done
                            ? 'drop-shadow(0 0 18px rgba(242,241,237,0.38))'
                            : 'drop-shadow(0 8px 18px rgba(0,0,0,0.72)) drop-shadow(0 0 14px rgba(181,31,50,0.36))',
                      }}
                    />
                  </motion.div>
                </motion.div>
              </div>

              {/* Subtle verified badge corner overlay once cleared */}
              <AnimatePresence>
                {done && (
                  <motion.div
                    initial={shouldReduce ? false : { opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
                    className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center border border-[#F2F1ED]/70 bg-[#141518] text-[#F2F1ED]"
                    aria-hidden="true"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Existing primary message */}
            <h1 className="relative z-10 text-center font-display text-[20px] sm:text-[23px] font-semibold leading-snug tracking-[-0.02em] text-[#F2F1ED] text-balance">
              Checking your browser, won&apos;t take long buddy
            </h1>

            {/* Real Cloudflare Turnstile Managed check inside the browser gate */}
            {showTurnstile && (
              <div className="relative z-10 mt-5 space-y-3">
                <TurnstileWidget
                  ref={turnstileRef}
                  action="browser_check"
                  label="Cloudflare Security Check"
                  onToken={(tok) => {
                    if (tok) void handleTurnstileToken(tok);
                  }}
                  onExpire={handleTurnstileExpire}
                  onError={handleTurnstileError}
                />

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-[#B51F32]/45 bg-[#B51F32]/12 px-3.5 py-2.5 text-xs text-[#F2F1ED]"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B51F32]" aria-hidden="true" />
                      <span className="leading-relaxed">{errorMessage}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleManualRetry}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 border border-[#B51F32]/50 bg-[#801C2B]/40 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F2F1ED] hover:bg-[#B51F32] transition-colors cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Loading progress bar — honest determinate or indeterminate crimson bar */}
            <div className="relative z-10 mt-6">
              <div className="relative h-[2px] w-full overflow-hidden bg-[#1B1D21]">
                {isIndeterminate && !shouldReduce ? (
                  <motion.div
                    aria-hidden="true"
                    initial={{ x: '-45%' }}
                    animate={{ x: '245%' }}
                    transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                    className="h-full w-2/5 bg-gradient-to-r from-transparent via-[#B51F32] to-transparent"
                  />
                ) : (
                  <div
                    className="h-full w-full origin-left transition-colors duration-300"
                    style={{
                      transform: `scaleX(${progress})`,
                      backgroundColor: done ? '#F2F1ED' : '#B51F32',
                    }}
                  />
                )}
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] font-mono">
                <span className="flex items-center gap-2 truncate text-[#92949A]">
                  <motion.span
                    aria-hidden="true"
                    animate={shouldReduce || done ? undefined : { opacity: [0.35, 1, 0.35] }}
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                    className={`inline-block h-1.5 w-1.5 shrink-0 ${
                      done ? 'bg-[#F2F1ED]' : 'bg-[#B51F32]'
                    }`}
                  />
                  <span className="truncate">{statusText}</span>
                </span>
                {!isIndeterminate && (
                  <span className="shrink-0 tabular-nums text-[#F2F1ED]">{percent}%</span>
                )}
              </div>
            </div>

            {/* Minimal technical status strip reflecting actual gate state */}
            <div className="relative z-10 mt-5 grid grid-cols-3 gap-2 border-t border-[#24262B] pt-3.5 font-mono text-[9px] uppercase tracking-[0.14em]">
              <div className="min-w-0">
                <span className="block text-[#666A73]">Gate</span>
                <span className={`block truncate ${done ? 'text-[#F2F1ED]' : 'text-[#D8D8D5]'}`}>
                  {gateStateLabel}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[#666A73]">Protocol</span>
                <span className="block truncate text-[#D8D8D5]">{isHttps ? 'HTTPS' : 'HTTP'}</span>
              </div>
              <div className="min-w-0 text-right">
                <span className="block text-[#666A73]">Request</span>
                <span className={`block truncate ${phase === 'error' ? 'text-[#B51F32]' : 'text-[#D8D8D5]'}`}>
                  {requestStateLabel}
                </span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
