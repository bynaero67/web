import { useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, ArrowUpRight, Eye, FolderTree, Gamepad2, Loader2 } from 'lucide-react';
import { getLocalGameIcon } from '../../lib/defaultGames';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroGame } from '../../types/naero';

export type GameLoadPhase = 'idle' | 'loading-label' | 'loading-game' | 'error';

interface GameCardProps {
  game: NaeroGame;
  phase: GameLoadPhase;
  compact?: boolean;
  onSelect: (game: NaeroGame) => void;
}

function formatCompactCount(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K`;
  return String(num);
}

export function GameCard({ game, phase, compact = false, onSelect }: GameCardProps) {
  const [hovered, setHovered] = useState(false);
  const [touchRevealed, setTouchRevealed] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [iconSrc, setIconSrc] = useState<string>(() => game.iconUrl || getLocalGameIcon(game.id));
  const [iconBroken, setIconBroken] = useState(false);
  const [dotCount, setDotCount] = useState(1);
  const shouldReduce = useReducedMotion();

  const isLoading = phase === 'loading-label' || phase === 'loading-game';
  const isError = phase === 'error';
  const isLevitated = hovered || touchRevealed || isLoading;

  useEffect(() => {
    setIconSrc(game.iconUrl || getLocalGameIcon(game.id));
    setIconBroken(false);
  }, [game.iconUrl, game.id]);

  useEffect(() => {
    if (!isLoading) {
      setDotCount(1);
      return;
    }
    const interval = setInterval(() => {
      setDotCount((d) => (d % 3) + 1);
    }, 320);
    return () => clearInterval(interval);
  }, [isLoading]);

  const handleMouseMove = (e: MouseEvent<HTMLButtonElement>) => {
    if (shouldReduce || isLoading) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: -py * 4,
      ry: px * 4,
    });
  };

  const handleClick = () => {
    if (isLoading) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(hover: none)').matches &&
      !touchRevealed
    ) {
      setTouchRevealed(true);
      onSelect(game);
      return;
    }
    onSelect(game);
  };

  const dots = '.'.repeat(dotCount);

  return (
    <div style={{ perspective: '900px' }} className="w-full">
      <motion.button
        type="button"
        disabled={isLoading}
        onClick={handleClick}
        data-cursor="accent"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          setTilt({ rx: 0, ry: 0 });
        }}
        onMouseMove={handleMouseMove}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        animate={
          shouldReduce
            ? undefined
            : isLevitated
              ? {
                  y: -4,
                  rotateX: isLoading ? 0 : tilt.rx,
                  rotateY: isLoading ? 0 : tilt.ry,
                }
              : { y: 0, rotateX: 0, rotateY: 0 }
        }
        whileTap={shouldReduce || isLoading ? undefined : { scale: 0.98 }}
        transition={NAERO_TOKENS.spring.levitate}
        className={cn(
          'group relative w-full aspect-square overflow-hidden text-left transition-colors duration-300 select-none cursor-pointer',
          'bg-[#0D0E10] border',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#08090B]',
          isError
            ? 'border-[#B51F32]'
            : isLevitated
              ? 'border-[#666A73]'
              : 'border-[#24262B] hover:border-[#666A73]',
          isLoading && 'cursor-wait'
        )}
        aria-busy={isLoading}
        aria-label={`Load ${game.name}`}
      >
        {/* Background artwork or minimalist monochrome Tool plate */}
        <div className="absolute inset-0 overflow-hidden bg-[#141518]">
          {game.category !== 'Tools' && iconSrc && !iconBroken ? (
            <img
              src={iconSrc}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => {
                const fallback = getLocalGameIcon(game.id);
                if (iconSrc !== fallback) {
                  setIconSrc(fallback);
                } else {
                  setIconBroken(true);
                }
              }}
              className={cn(
                'w-full h-full object-cover will-change-[transform,opacity,filter]',
                'transition-[transform,opacity,filter] duration-500 ease-out',
                isLevitated
                  ? 'opacity-100 grayscale-0 contrast-[1.03] scale-105'
                  : 'opacity-80 grayscale-[85%] contrast-[1.08] scale-100'
              )}
            />
          ) : (
            <div
              className={cn(
                'w-full h-full flex items-center justify-center bg-[#141518] pb-fine-grid',
                'transition-transform duration-500 ease-out',
                isLevitated ? 'scale-105' : 'scale-100'
              )}
            >
              {game.id === 'naero-explorer' ? (
                <FolderTree
                  className={cn(
                    'w-12 h-12 sm:w-14 sm:h-14 stroke-[1.35] transition-colors duration-300',
                    isLevitated ? 'text-[#F2F1ED]' : 'text-[#A8ABB2]'
                  )}
                  aria-hidden="true"
                />
              ) : game.id === 'naero-spy' ? (
                <Eye
                  className={cn(
                    'w-12 h-12 sm:w-14 sm:h-14 stroke-[1.35] transition-colors duration-300',
                    isLevitated ? 'text-[#F2F1ED]' : 'text-[#A8ABB2]'
                  )}
                  aria-hidden="true"
                />
              ) : (
                <Gamepad2 className="w-9 h-9 text-[#A8ABB2] stroke-[1.4]" aria-hidden="true" />
              )}
            </div>
          )}

          {/* Soft dark editorial bottom scrim */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#08090B] via-[#08090B]/35 to-transparent pointer-events-none"
          />
        </div>

        {/* Foreground Content */}
        <div
          className={cn(
            'relative z-10 h-full flex flex-col justify-between',
            compact ? 'p-3' : 'p-4'
          )}
        >
          {/* Top quiet mono metadata label */}
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.18em] px-2 py-0.5 bg-[#08090B]/85 border border-[#24262B] text-[#D8D8D5]">
              {game.category === 'Tools' && (
                <span aria-hidden="true" className="w-1 h-1 bg-[#B51F32]" />
              )}
              {game.category === 'Tools' ? game.accentTag : formatCompactCount(game.playing)}
            </span>

            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 text-[#F2F1ED] animate-spin shrink-0" aria-hidden="true" />
            ) : isError ? (
              <AlertCircle className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
            ) : (
              <ArrowUpRight
                className={cn(
                  'w-3.5 h-3.5 shrink-0 ed-arrow-up transition-all duration-200',
                  isLevitated
                    ? 'opacity-100 text-[#B51F32]'
                    : 'opacity-0 text-[#92949A]'
                )}
                aria-hidden="true"
              />
            )}
          </div>

          {/* Bottom title */}
          <div className="min-w-0">
            <AnimatePresence mode="wait">
              {phase === 'loading-label' ? (
                <motion.div
                  key="loading-label"
                  initial={shouldReduce ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  className="space-y-1.5"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#F2F1ED] truncate tabular-nums">
                    Loading{dots}
                  </p>
                  <div className="h-px w-full bg-[#24262B] overflow-hidden">
                    <motion.div
                      initial={{ x: '-100%' }}
                      animate={{ x: '100%' }}
                      transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}
                      className="h-full w-1/2 bg-[#B51F32]"
                    />
                  </div>
                </motion.div>
              ) : phase === 'loading-game' ? (
                <motion.div
                  key="loading-game"
                  initial={shouldReduce ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
                  className="space-y-1.5"
                >
                  <p className="font-poster text-base uppercase tracking-[0.03em] text-[#F2F1ED] truncate">
                    {game.name}
                  </p>
                  <div className="h-px w-full bg-[#24262B] overflow-hidden">
                    <motion.div
                      initial={{ scaleX: 0.35 }}
                      animate={{ scaleX: 0.92 }}
                      transition={{ duration: 0.45, ease: NAERO_TOKENS.ease }}
                      className="h-full w-full bg-[#F2F1ED] origin-left"
                    />
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="idle-name"
                  initial={shouldReduce ? false : { opacity: 0, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                >
                  <p
                    className={cn(
                      'font-poster uppercase text-[#F2F1ED] font-medium tracking-[0.03em] leading-tight truncate',
                      compact ? 'text-sm' : 'text-base sm:text-lg'
                    )}
                  >
                    {game.name}
                  </p>
                  <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#92949A] truncate mt-1">
                    {game.category}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.button>
    </div>
  );
}
