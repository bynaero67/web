import { useEffect, useId, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { BRAND } from '../../lib/brand';
import { NAERO_TOKENS } from '../../lib/designSystem';

interface StoneShardDef {
  id: string;
  clipPath: string;
  /** Displaced transform when the stone logo is broken apart */
  broken: {
    x: number;
    y: number;
    z: number;
    rotateX: number;
    rotateY: number;
    rotateZ: number;
  };
  /** Gentle independent drift offset while fractured */
  drift: {
    y: number;
    rotateZ: number;
    duration: number;
    delay: number;
  };
  /** Slight directional rock tint so each fractured face catches light differently */
  shadeFilter: string;
}

const STONE_SHARDS: readonly StoneShardDef[] = [
  {
    id: 'upper-left-horn',
    clipPath: 'polygon(0% 0%, 42% 0%, 48% 36%, 28% 42%, 0% 34%)',
    broken: { x: -34, y: -24, z: 22, rotateX: 16, rotateY: -22, rotateZ: -11 },
    drift: { y: -5, rotateZ: -1.6, duration: 5.4, delay: 0 },
    shadeFilter: 'grayscale(0.92) brightness(0.92) contrast(1.22)',
  },
  {
    id: 'upper-center-crown',
    clipPath: 'polygon(42% 0%, 74% 0%, 66% 38%, 48% 36%)',
    broken: { x: 2, y: -32, z: 36, rotateX: 20, rotateY: 8, rotateZ: 4 },
    drift: { y: -6, rotateZ: 1.2, duration: 6.1, delay: 0.4 },
    shadeFilter: 'grayscale(0.88) brightness(1.02) contrast(1.2)',
  },
  {
    id: 'upper-right-wing',
    clipPath: 'polygon(74% 0%, 100% 0%, 100% 42%, 66% 38%)',
    broken: { x: 38, y: -20, z: 18, rotateX: 14, rotateY: 24, rotateZ: 10 },
    drift: { y: -4, rotateZ: 1.8, duration: 5.8, delay: 0.8 },
    shadeFilter: 'grayscale(0.94) brightness(0.86) contrast(1.26)',
  },
  {
    id: 'mid-left-spine',
    clipPath: 'polygon(0% 34%, 28% 42%, 48% 36%, 44% 64%, 0% 62%)',
    broken: { x: -28, y: 4, z: -12, rotateX: -8, rotateY: -18, rotateZ: -6 },
    drift: { y: 4, rotateZ: -1.1, duration: 6.4, delay: 1.1 },
    shadeFilter: 'grayscale(0.9) brightness(0.78) contrast(1.24)',
  },
  {
    id: 'center-core',
    clipPath: 'polygon(48% 36%, 66% 38%, 74% 62%, 44% 64%)',
    broken: { x: 6, y: 2, z: 42, rotateX: -12, rotateY: 14, rotateZ: -7 },
    drift: { y: -4, rotateZ: 1.4, duration: 4.9, delay: 0.25 },
    shadeFilter: 'grayscale(0.82) brightness(0.96) contrast(1.28)',
  },
  {
    id: 'lower-left-blade',
    clipPath: 'polygon(0% 62%, 44% 64%, 52% 100%, 0% 100%)',
    broken: { x: -30, y: 28, z: 14, rotateX: -18, rotateY: -16, rotateZ: 9 },
    drift: { y: 5, rotateZ: -1.5, duration: 5.9, delay: 0.6 },
    shadeFilter: 'grayscale(0.95) brightness(0.82) contrast(1.25)',
  },
  {
    id: 'lower-right-fang',
    clipPath: 'polygon(66% 38%, 100% 42%, 100% 100%, 52% 100%, 44% 64%, 74% 62%)',
    broken: { x: 32, y: 26, z: -10, rotateX: -14, rotateY: 20, rotateZ: -8 },
    drift: { y: 6, rotateZ: 1.5, duration: 6.6, delay: 1.4 },
    shadeFilter: 'grayscale(0.91) brightness(0.88) contrast(1.22)',
  },
];

const STONE_DUST = [
  { x: -96, y: -56, size: 5, rotate: 24, delay: 0, duration: 5.6 },
  { x: 102, y: -42, size: 4, rotate: -38, delay: 0.7, duration: 6.2 },
  { x: -78, y: 64, size: 6, rotate: 15, delay: 1.3, duration: 5.1 },
  { x: 86, y: 58, size: 4.5, rotate: 42, delay: 0.4, duration: 6.5 },
  { x: 12, y: -88, size: 3.5, rotate: -18, delay: 1.0, duration: 5.8 },
  { x: -24, y: 84, size: 4, rotate: 31, delay: 1.8, duration: 6.0 },
] as const;

const DEPTH_LAYERS = [
  { z: -18, brightness: 0.14, opacity: 0.92 },
  { z: -14, brightness: 0.2, opacity: 0.94 },
  { z: -10, brightness: 0.26, opacity: 0.95 },
  { z: -6, brightness: 0.34, opacity: 0.96 },
  { z: -2, brightness: 0.44, opacity: 0.96 },
] as const;

/**
 * Tileable procedural carved-stone grain (SVG fractal noise encoded as data URI)
 * masked directly onto the official NAERO PNG alpha silhouette.
 */
const STONE_NOISE_DATA_URI =
  'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27220%27 height=%27220%27 viewBox=%270 0 220 220%27%3E%3Cfilter id=%27n%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%270.92%27 numOctaves=%274%27 seed=%2717%27 stitchTiles=%27stitch%27/%3E%3CfeColorMatrix type=%27matrix%27 values=%270.35 0.35 0.35 0 0 0.34 0.34 0.34 0 0 0.38 0.38 0.38 0 0 0 0 0 0.95 0%27/%3E%3C/filter%3E%3Crect width=%27220%27 height=%27220%27 filter=%27url(%23n)%27/%3E%3C/svg%3E")';

/**
 * Interactive 3D fractured stony NAERO logo centerpiece for the bottom CTA.
 * Starts shattered into 7 thick carved-stone 3D shards floating in space.
 * Click (or press Enter/Space) to slam the shards back together into the exact
 * solid official NAERO silhouette; click again to shatter it apart.
 */
export function DimensionalNaeroLogo() {
  const shouldReduce = Boolean(useReducedMotion());
  const hintId = useId();
  const [broken, setBroken] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [impactTick, setImpactTick] = useState(0);

  // Subtle pointer-driven 3D tilt (desktop mouse only)
  const ptrX = useMotionValue(0);
  const ptrY = useMotionValue(0);
  const smoothX = useSpring(ptrX, { stiffness: 75, damping: 20, mass: 0.7 });
  const smoothY = useSpring(ptrY, { stiffness: 75, damping: 20, mass: 0.7 });
  const stageRotateY = useTransform(smoothX, [-1, 1], [-18, 18]);
  const stageRotateX = useTransform(smoothY, [-1, 1], [14, -14]);

  useEffect(() => {
    if (shouldReduce) {
      ptrX.set(0);
      ptrY.set(0);
    }
  }, [ptrX, ptrY, shouldReduce]);

  const handleToggle = () => {
    setBroken((prev) => {
      const next = !prev;
      if (!next) {
        setImpactTick((t) => t + 1);
      }
      return next;
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (shouldReduce || e.pointerType !== 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / (rect.width || 1) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / (rect.height || 1) - 0.5) * 2;
    ptrX.set(Math.max(-1, Math.min(1, nx)));
    ptrY.set(Math.max(-1, Math.min(1, ny)));
  };

  const handlePointerLeave = () => {
    setHovered(false);
    ptrX.set(0);
    ptrY.set(0);
  };

  const maskStyle = {
    WebkitMaskImage: `url(${BRAND.logoSrc})`,
    WebkitMaskSize: 'contain',
    WebkitMaskRepeat: 'no-repeat',
    WebkitMaskPosition: 'center',
    maskImage: `url(${BRAND.logoSrc})`,
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
    maskPosition: 'center',
  } as const;

  return (
    <div className="relative mb-8 sm:mb-10 flex flex-col items-center justify-center select-none">
      {/* Subtle monochrome atmospheric glow behind the fractured stone */}
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduce
            ? { opacity: broken ? 0.24 : 0.42 }
            : {
                opacity: broken ? (hovered ? 0.38 : 0.24) : hovered ? 0.56 : 0.44,
                scale: broken ? 1.12 : 0.96,
              }
        }
        transition={{ duration: 0.55, ease: NAERO_TOKENS.ease }}
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-48 w-48 sm:h-64 sm:w-64 rounded-full blur-[64px]"
        style={{
          background:
            'radial-gradient(circle, rgba(242,241,237,0.14) 0%, rgba(181,31,50,0.18) 38%, rgba(8,9,11,0) 74%)',
        }}
      />

      {/* Snap-together shockwave ring triggered on reassembly */}
      <AnimatePresence>
        {!shouldReduce && impactTick > 0 && !broken && (
          <motion.span
            key={impactTick}
            aria-hidden="true"
            initial={{ opacity: 0.65, scale: 0.55 }}
            animate={{ opacity: 0, scale: 1.55 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.65, ease: NAERO_TOKENS.ease }}
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-40 w-40 sm:h-52 sm:w-52 rounded-full border border-[#F2F1ED]/35"
          />
        )}
      </AnimatePresence>

      {/* Interactive button wrapping the 3D stony fractured emblem */}
      <button
        type="button"
        onClick={handleToggle}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHovered(true);
        }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        aria-pressed={!broken}
        aria-describedby={hintId}
        aria-label={
          broken
            ? 'Reassemble broken stone Naero logo'
            : 'Shatter stone Naero logo'
        }
        data-cursor="accent"
        className="group relative flex h-44 w-44 sm:h-56 sm:w-56 lg:h-64 lg:w-64 items-center justify-center cursor-pointer bg-transparent border-0 p-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F2F1ED]/70 focus-visible:ring-offset-4 focus-visible:ring-offset-[#08090B]"
        style={{ perspective: '950px' }}
      >
        {/* Slow ambient float of the whole stone sculpture */}
        <motion.div
          animate={
            shouldReduce
              ? undefined
              : {
                  y: broken ? [0, -5, 0] : [0, -4, 0],
                }
          }
          transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
          className="relative flex h-full w-full items-center justify-center"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Pointer-tilted 3D stone coordinate space */}
          <motion.div
            style={
              shouldReduce
                ? { transformStyle: 'preserve-3d' }
                : {
                    transformStyle: 'preserve-3d',
                    rotateX: stageRotateX,
                    rotateY: stageRotateY,
                  }
            }
            animate={
              shouldReduce
                ? undefined
                : hovered
                  ? { scale: 1.03 }
                  : { scale: 1 }
            }
            transition={{ duration: 0.35, ease: NAERO_TOKENS.ease }}
            className="relative h-32 w-32 sm:h-40 sm:w-40 lg:h-48 lg:w-48"
          >
            {/* Detached carved-stone fragments floating around when shattered */}
            {!shouldReduce &&
              STONE_DUST.map((crumb, idx) => (
                <motion.span
                  key={idx}
                  aria-hidden="true"
                  initial={false}
                  animate={
                    broken
                      ? {
                          opacity: [0.45, 0.85, 0.45],
                          x: crumb.x,
                          y: [crumb.y - 4, crumb.y + 4, crumb.y - 4],
                          scale: 1,
                          rotate: crumb.rotate,
                        }
                      : {
                          opacity: 0,
                          x: crumb.x * 0.25,
                          y: crumb.y * 0.25,
                          scale: 0.2,
                          rotate: 0,
                        }
                  }
                  transition={
                    broken
                      ? {
                          opacity: { duration: crumb.duration, repeat: Infinity, ease: 'easeInOut', delay: crumb.delay },
                          y: { duration: crumb.duration, repeat: Infinity, ease: 'easeInOut', delay: crumb.delay },
                          x: { type: 'spring', stiffness: 120, damping: 18 },
                          scale: { duration: 0.35 },
                        }
                      : {
                          type: 'spring',
                          stiffness: 260,
                          damping: 26,
                        }
                  }
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border border-[#383B42]/90 bg-[#1B1D21]"
                  style={{
                    width: `${crumb.size}px`,
                    height: `${crumb.size * 0.78}px`,
                    clipPath: 'polygon(14% 0%, 100% 18%, 84% 100%, 0% 78%)',
                    boxShadow: '0 4px 10px rgba(0,0,0,0.8)',
                  }}
                />
              ))}

            {/* 7 Thick 3D fractured stone shards using the exact uploaded PNG silhouette */}
            {STONE_SHARDS.map((shard) => {
              const target = broken
                ? {
                    x: shard.broken.x * (hovered ? 0.82 : 1),
                    y: shard.broken.y * (hovered ? 0.82 : 1),
                    z: shard.broken.z,
                    rotateX: shard.broken.rotateX,
                    rotateY: shard.broken.rotateY,
                    rotateZ: shard.broken.rotateZ,
                  }
                : {
                    x: 0,
                    y: 0,
                    z: 0,
                    rotateX: 0,
                    rotateY: 0,
                    rotateZ: 0,
                  };

              return (
                <motion.div
                  key={shard.id}
                  initial={false}
                  animate={target}
                  transition={
                    shouldReduce
                      ? { duration: 0.25 }
                      : broken
                        ? {
                            type: 'spring',
                            stiffness: 95,
                            damping: 16,
                            mass: 1.05,
                          }
                        : {
                            type: 'spring',
                            stiffness: 220,
                            damping: 22,
                            mass: 0.9,
                          }
                  }
                  className="absolute inset-0 will-change-transform"
                  style={{
                    transformStyle: 'preserve-3d',
                  }}
                >
                  {/* Independent slow micro-float when shattered */}
                  <motion.div
                    animate={
                      shouldReduce || !broken
                        ? { y: 0, rotateZ: 0 }
                        : {
                            y: [0, shard.drift.y, 0],
                            rotateZ: [0, shard.drift.rotateZ, 0],
                          }
                    }
                    transition={
                      broken && !shouldReduce
                        ? {
                            duration: shard.drift.duration,
                            delay: shard.drift.delay,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }
                        : { duration: 0.25 }
                    }
                    className="relative h-full w-full"
                    style={{
                      transformStyle: 'preserve-3d',
                    }}
                  >
                    {/* Thick extruded dark stone slab depth layers */}
                    {DEPTH_LAYERS.map((layer) => (
                      <img
                        key={layer.z}
                        src={BRAND.logoSrc}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        className="pointer-events-none absolute inset-0 h-full w-full object-contain select-none"
                        style={{
                          transform: `translateZ(${layer.z}px)`,
                          opacity: layer.opacity,
                          clipPath: shard.clipPath,
                          filter: `grayscale(1) brightness(${layer.brightness}) contrast(1.3)`,
                        }}
                      />
                    ))}

                    {/* Front carved stone base face */}
                    <img
                      src={BRAND.logoSrc}
                      alt={shard.id === 'center-core' ? `${BRAND.name} official stone logo` : ''}
                      aria-hidden={shard.id !== 'center-core'}
                      draggable={false}
                      decoding="async"
                      className="relative h-full w-full object-contain select-none"
                      style={{
                        transform: 'translateZ(1px)',
                        clipPath: shard.clipPath,
                        filter: `${shard.shadeFilter} drop-shadow(0 10px 18px rgba(0,0,0,0.8))`,
                      }}
                    />

                    {/* Real carved basalt/slate grain & faint mineral shading masked strictly to logo silhouette */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        transform: 'translateZ(2px)',
                        clipPath: shard.clipPath,
                        ...maskStyle,
                        backgroundImage: `${STONE_NOISE_DATA_URI}, linear-gradient(145deg, rgba(242,241,237,0.22) 0%, rgba(146,148,154,0.12) 28%, rgba(27,29,33,0.45) 62%, rgba(8,9,11,0.72) 100%)`,
                        backgroundSize: '150px 150px, 100% 100%',
                        mixBlendMode: 'overlay',
                        opacity: 0.92,
                      }}
                    />

                    {/* Subtle crimson edge mineral hint only faintly visible when fractured */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 transition-opacity duration-500"
                      style={{
                        transform: 'translateZ(2.5px)',
                        clipPath: shard.clipPath,
                        ...maskStyle,
                        background:
                          'linear-gradient(135deg, rgba(181,31,50,0.26) 0%, rgba(128,28,43,0.08) 45%, rgba(242,241,237,0.14) 100%)',
                        opacity: broken ? 0.55 : hovered ? 0.42 : 0.25,
                      }}
                    />
                  </motion.div>
                </motion.div>
              );
            })}
          </motion.div>
        </motion.div>
      </button>

      {/* Grounded ambient shadow resting beneath the floating stone emblem */}
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduce
            ? { opacity: broken ? 0.45 : 0.68, scaleX: broken ? 1.18 : 0.92 }
            : {
                opacity: broken ? [0.38, 0.5, 0.38] : [0.58, 0.74, 0.58],
                scaleX: broken ? [1.14, 1.24, 1.14] : [0.88, 0.96, 0.88],
              }
        }
        transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none mt-1 h-3.5 w-32 sm:w-44 rounded-full bg-black/90 blur-lg"
      />

      {/* Minimal sharp monospace interaction cue */}
      <button
        id={hintId}
        type="button"
        onClick={handleToggle}
        className="mt-4 inline-flex items-center gap-2.5 border border-[#24262B] bg-[#0D0E10]/85 px-3.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#92949A] hover:border-[#383B42] hover:text-[#F2F1ED] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer"
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 transition-colors duration-300 ${
            broken ? 'bg-[#B51F32]' : 'bg-[#F2F1ED]'
          }`}
        />
        <span>{broken ? 'Click stone to assemble' : 'Assembled — click to shatter'}</span>
      </button>
    </div>
  );
}
