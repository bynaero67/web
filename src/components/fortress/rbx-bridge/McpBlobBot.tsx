import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../../lib/designSystem';

export type BlobBotMood =
  | 'idle'
  | 'thinking'
  | 'building'
  | 'testing'
  | 'success'
  | 'error';

interface McpBlobBotProps {
  mood: BlobBotMood;
  size?: number;
  className?: string;
}

const MOOD_VISUAL: Record<
  BlobBotMood,
  {
    rim: string;
    glow: string;
    eyeColor: string;
    label: string;
  }
> = {
  idle: {
    rim: 'rgba(163, 171, 184, 0.35)',
    glow: 'rgba(163, 171, 184, 0.14)',
    eyeColor: '#F2F1ED',
    label: 'Ready',
  },
  thinking: {
    rim: 'rgba(242, 241, 237, 0.55)',
    glow: 'rgba(242, 241, 237, 0.18)',
    eyeColor: '#F2F1ED',
    label: 'Thinking',
  },
  building: {
    rim: 'rgba(181, 31, 50, 0.72)',
    glow: 'rgba(181, 31, 50, 0.24)',
    eyeColor: '#F2F1ED',
    label: 'Building',
  },
  testing: {
    rim: 'rgba(217, 119, 6, 0.72)',
    glow: 'rgba(217, 119, 6, 0.22)',
    eyeColor: '#FEF3C7',
    label: 'Testing',
  },
  success: {
    rim: 'rgba(16, 185, 129, 0.72)',
    glow: 'rgba(16, 185, 129, 0.22)',
    eyeColor: '#ECFDF5',
    label: 'Passed',
  },
  error: {
    rim: 'rgba(244, 63, 94, 0.75)',
    glow: 'rgba(244, 63, 94, 0.24)',
    eyeColor: '#FFE4E6',
    label: 'Needs Fix',
  },
};

export function McpBlobBot({ mood, size = 56, className }: McpBlobBotProps) {
  const shouldReduce = useReducedMotion();
  const [blink, setBlink] = useState(false);
  const visual = MOOD_VISUAL[mood];

  useEffect(() => {
    if (shouldReduce) return;
    let closeTimer: number | null = null;
    const interval = window.setInterval(() => {
      if (mood === 'success' || mood === 'error') return;
      setBlink(true);
      closeTimer = window.setTimeout(() => setBlink(false), 130);
    }, mood === 'thinking' ? 2400 : 3600);
    return () => {
      window.clearInterval(interval);
      if (closeTimer) window.clearTimeout(closeTimer);
    };
  }, [mood, shouldReduce]);

  const bodyAnimate = shouldReduce
    ? {}
    : mood === 'thinking'
      ? {
          y: [0, -5, 0],
          rotate: [-3, 3, -3],
          scaleX: [1, 1.04, 0.97, 1],
          scaleY: [1, 0.96, 1.04, 1],
        }
      : mood === 'building'
        ? {
            y: [0, -6, 0, -3, 0],
            scaleX: [1, 0.94, 1.06, 0.98, 1],
            scaleY: [1, 1.07, 0.93, 1.02, 1],
          }
        : mood === 'testing'
          ? {
              y: [0, -3, 0],
              scale: [1, 1.05, 1],
            }
          : mood === 'success'
            ? {
                y: [0, -9, 0, -4, 0],
                scaleX: [1, 0.93, 1.07, 0.98, 1],
                scaleY: [1, 1.09, 0.93, 1.03, 1],
              }
            : mood === 'error'
              ? {
                  x: [0, -5, 5, -3, 3, 0],
                  rotate: [0, -5, 5, -3, 0],
                }
              : {
                  y: [0, -4, 0],
                  scaleX: [1, 1.025, 1],
                  scaleY: [1, 0.975, 1],
                };

  const bodyTransition =
    mood === 'error'
      ? { duration: 0.55, ease: [0.22, 1, 0.36, 1] as const }
      : mood === 'success'
        ? { duration: 0.85, ease: [0.16, 1, 0.3, 1] as const }
        : {
            duration: mood === 'testing' ? 1.1 : mood === 'building' ? 1.45 : mood === 'thinking' ? 1.8 : 3.2,
            repeat: Infinity,
            ease: 'easeInOut' as const,
          };

  const eyeOffset = shouldReduce
    ? { x: 0, y: 0 }
    : mood === 'thinking'
      ? { x: [0, 3.5, -3.5, 0], y: [-1.5, -1.5, -1.5, -1.5] }
      : mood === 'testing'
        ? { x: [0, 0], y: [2.5, 0.5, 2.5] }
        : mood === 'building'
          ? { x: [-2, 2, -2], y: [1.5, 1.5, 1.5] }
          : { x: 0, y: 0 };

  const eyeTransition =
    mood === 'thinking' || mood === 'testing' || mood === 'building'
      ? { duration: mood === 'testing' ? 1.1 : 1.8, repeat: Infinity, ease: 'easeInOut' as const }
      : { duration: 0.3 };

  return (
    <div
      className={cn('relative inline-flex items-center justify-center shrink-0 select-none', className)}
      style={{ width: size, height: size }}
      aria-label={`AI companion status: ${visual.label}`}
      role="img"
    >
      {/* Ambient aura */}
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduce
            ? { opacity: 0.7 }
            : {
                scale: mood === 'testing' || mood === 'building' ? [0.92, 1.14, 0.92] : [0.96, 1.06, 0.96],
                opacity: [0.55, 0.95, 0.55],
              }
        }
        transition={{ duration: mood === 'testing' ? 1.2 : 2.8, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute inset-0 rounded-full blur-md pointer-events-none"
        style={{ background: visual.glow }}
      />

      {/* Orbiting spark during building/testing */}
      {!shouldReduce && (mood === 'building' || mood === 'testing' || mood === 'thinking') && (
        <motion.div
          aria-hidden="true"
          animate={{ rotate: 360 }}
          transition={{ duration: mood === 'testing' ? 1.6 : 2.8, repeat: Infinity, ease: 'linear' }}
          className="absolute inset-[-4px] rounded-full pointer-events-none"
        >
          <span
            className="absolute top-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: visual.eyeColor, boxShadow: `0 0 8px ${visual.rim}` }}
          />
        </motion.div>
      )}

      {/* Main liquid blob body */}
      <motion.div
        animate={bodyAnimate}
        transition={bodyTransition}
        className="relative w-full h-full flex items-center justify-center"
      >
        <svg viewBox="0 0 64 64" className="w-full h-full overflow-visible">
          <defs>
            <radialGradient id={`blob-core-${mood}`} cx="38%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#343740" />
              <stop offset="52%" stopColor="#181A20" />
              <stop offset="100%" stopColor="#090A0D" />
            </radialGradient>
            <linearGradient id={`blob-gloss-${mood}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>

          {/* Soft organic silhouette */}
          <motion.path
            d="M32 7 C46 7 56 17 55 32 C54 47 45 56 32 56 C18 56 9 47 9 32 C9 17 18 7 32 7 Z"
            fill={`url(#blob-core-${mood})`}
            stroke={visual.rim}
            strokeWidth="1.6"
            animate={
              shouldReduce
                ? undefined
                : {
                    d: [
                      'M32 7 C46 7 56 17 55 32 C54 47 45 56 32 56 C18 56 9 47 9 32 C9 17 18 7 32 7 Z',
                      'M33 8 C47 8 55 19 56 32 C57 46 44 55 31 56 C17 57 8 46 9 31 C10 17 19 8 33 8 Z',
                      'M31 7 C45 6 56 16 54 31 C53 47 46 57 32 56 C19 55 9 48 10 33 C10 18 17 8 31 7 Z',
                      'M32 7 C46 7 56 17 55 32 C54 47 45 56 32 56 C18 56 9 47 9 32 C9 17 18 7 32 7 Z',
                    ],
                  }
            }
            transition={{
              duration: mood === 'building' ? 2.2 : 4.4,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          />

          {/* Top sheen highlight */}
          <ellipse
            cx="28"
            cy="19"
            rx="12"
            ry="5"
            fill={`url(#blob-gloss-${mood})`}
            opacity="0.7"
          />

          {/* Expressive eyes */}
          <motion.g animate={eyeOffset} transition={eyeTransition}>
            {mood === 'success' ? (
              <>
                <path
                  d="M21 31 Q24.5 26 28 31"
                  fill="none"
                  stroke={visual.eyeColor}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M36 31 Q39.5 26 43 31"
                  fill="none"
                  stroke={visual.eyeColor}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </>
            ) : mood === 'error' ? (
              <>
                <path
                  d="M22 27 L27 32 M27 27 L22 32"
                  stroke={visual.eyeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  d="M37 27 L42 32 M42 27 L37 32"
                  stroke={visual.eyeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <rect
                  x="21.5"
                  y={blink ? '30' : '25.5'}
                  width="6"
                  height={blink ? '1.8' : '9'}
                  rx="3"
                  fill={visual.eyeColor}
                  className="transition-all duration-100"
                />
                <rect
                  x="36.5"
                  y={blink ? '30' : '25.5'}
                  width="6"
                  height={blink ? '1.8' : '9'}
                  rx="3"
                  fill={visual.eyeColor}
                  className="transition-all duration-100"
                />
              </>
            )}
          </motion.g>
        </svg>
      </motion.div>
    </div>
  );
}
