import { useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowUpRight, Home } from 'lucide-react';
import { BRAND } from '../../lib/brand';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';
import { NaeroButton } from '../buttons';

interface NotFoundViewProps {
  attemptedPath?: string;
  onNavigate: (tab: AppTab) => void;
}

const QUICK_LINKS: Array<{ tab: AppTab; label: string }> = [
  { tab: 'games', label: 'Games' },
  { tab: 'get-access', label: 'Get Access' },
  { tab: 'loader', label: 'Loader' },
  { tab: 'discord', label: 'Discord' },
];

export function NotFoundView({ attemptedPath, onNavigate }: NotFoundViewProps) {
  const shouldReduce = useReducedMotion();
  const displayPath =
    attemptedPath || (typeof window !== 'undefined' ? window.location.pathname : '/');

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `404 · Page not found — ${BRAND.name}`;
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const handleGoBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    onNavigate('home');
  };

  return (
    <section className="relative flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center overflow-hidden bg-[#08090B] px-5 py-16 sm:px-8">
      {/* Subtle architectural grid with radial vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 68% 62% at 50% 48%, #000 12%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 62% at 50% 48%, #000 12%, transparent 100%)',
        }}
      />

      {/* Restrained ambient spotlight behind the 404 centerpiece */}
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduce
            ? undefined
            : {
                opacity: [0.16, 0.28, 0.16],
                scale: [0.96, 1.05, 0.96],
              }
        }
        transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute h-[460px] w-[460px] rounded-full blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, rgba(163,171,184,0.42) 0%, rgba(11, 11, 13,0) 70%)',
        }}
      />

      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center text-center">
        {/* Sculptural 4 — orbital emblem — 4 centerpiece */}
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, ease: NAERO_TOKENS.ease }}
          className="mb-8 flex select-none items-center justify-center gap-3 sm:gap-5"
          aria-label="404"
        >
          <span
            className="font-display text-[84px] font-bold leading-none tracking-[-0.04em] tabular-nums sm:text-[132px]"
            style={{
              background: 'linear-gradient(180deg, #FFFFFF 0%, #B9C0CC 55%, #383B42 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            4
          </span>

          {/* Orbital ring replacing the 0 */}
          <div className="relative flex h-[78px] w-[78px] shrink-0 items-center justify-center sm:h-[118px] sm:w-[118px]">
            <svg
              aria-hidden="true"
              viewBox="0 0 120 120"
              className="absolute inset-0 h-full w-full"
            >
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="#18191E"
                stroke="#24262B"
                strokeWidth="1.5"
              />
              <circle
                cx="60"
                cy="60"
                r="42"
                fill="none"
                stroke="#D8D8D5"
                strokeOpacity="0.18"
                strokeWidth="1"
                strokeDasharray="3 7"
              />
            </svg>

            {!shouldReduce && (
              <motion.svg
                aria-hidden="true"
                viewBox="0 0 120 120"
                className="absolute inset-0 h-full w-full"
                animate={{ rotate: 360 }}
                transition={{ duration: 11, repeat: Infinity, ease: 'linear' }}
              >
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="#92949A"
                  strokeOpacity="0.65"
                  strokeWidth="1.75"
                  strokeDasharray="58 270"
                  strokeLinecap="round"
                />
              </motion.svg>
            )}

            <motion.div
              animate={shouldReduce ? undefined : { rotate: [0, 3, -3, 0] }}
              transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
              className="relative flex items-center justify-center"
            >
              <img
                src={BRAND.logoSrc}
                alt={`${BRAND.name} emblem`}
                referrerPolicy="no-referrer"
                draggable={false}
                className="h-8 w-11 sm:h-11 sm:w-16 object-contain pointer-events-none"
              />
            </motion.div>
          </div>

          <span
            className="font-display text-[84px] font-bold leading-none tracking-[-0.04em] tabular-nums sm:text-[132px]"
            style={{
              background: 'linear-gradient(180deg, #FFFFFF 0%, #B9C0CC 55%, #383B42 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            4
          </span>
        </motion.div>

        {/* Copy */}
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.06, ease: NAERO_TOKENS.ease }}
          className="space-y-3"
        >
          <h1
            className="font-display text-[clamp(1.75rem,4vw,2.5rem)] font-semibold tracking-tight text-[#F2F1ED]"
            style={{ textWrap: 'balance' }}
          >
            This page drifted off the map.
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-[#D8D8D5] sm:text-[15px]">
            The link may have moved, expired, or had a typo. Head back home or pick a destination
            below.
          </p>
          <p className="pt-1 font-mono text-xs text-[#666A73]">
            <span className="truncate inline-block max-w-full align-bottom">
              Path not found · <span className="text-[#D8D8D5]">{displayPath}</span>
            </span>
          </p>
        </motion.div>

        {/* Actions */}
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.12, ease: NAERO_TOKENS.ease }}
          className="mt-8 flex flex-wrap items-center justify-center gap-3"
        >
          <NaeroButton
            size="lg"
            variant="primary"
            leftIcon={<Home className="h-4 w-4" />}
            onClick={() => onNavigate('home')}
          >
            Back to Home
          </NaeroButton>
          <NaeroButton
            size="lg"
            variant="secondary"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={handleGoBack}
          >
            Go Back
          </NaeroButton>
        </motion.div>

        {/* Quiet unboxed quick links */}
        <motion.div
          initial={shouldReduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2, ease: NAERO_TOKENS.ease }}
          className="mt-12 w-full max-w-md border-t border-[#24262B] pt-6"
        >
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-[#D8D8D5]">
            {QUICK_LINKS.map((item) => (
              <button
                key={item.tab}
                type="button"
                onClick={() => onNavigate(item.tab)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-1.5 text-[#D8D8D5] transition-colors hover:text-[#F2F1ED] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D8D8D5]/60 rounded cursor-pointer"
              >
                <span>{item.label}</span>
                <ArrowUpRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
              </button>
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
