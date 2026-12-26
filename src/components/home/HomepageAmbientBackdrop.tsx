import { useEffect } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';

const AMBIENT_PARTICLES = [
  { left: '8%', top: '18%', size: 3, blur: 1.5, opacity: 0.22, duration: 15, delay: 0, dx: 12, dy: -18 },
  { left: '16%', top: '72%', size: 2.5, blur: 1, opacity: 0.18, duration: 18, delay: 1.8, dx: -10, dy: -14 },
  { left: '28%', top: '12%', size: 2, blur: 1, opacity: 0.16, duration: 16, delay: 3.1, dx: 8, dy: 12 },
  { left: '44%', top: '86%', size: 3.5, blur: 2, opacity: 0.14, duration: 20, delay: 0.9, dx: 14, dy: -16 },
  { left: '62%', top: '14%', size: 2.5, blur: 1.5, opacity: 0.2, duration: 17, delay: 2.4, dx: -12, dy: 14 },
  { left: '74%', top: '78%', size: 2, blur: 1, opacity: 0.17, duration: 19, delay: 4.0, dx: 10, dy: -12 },
  { left: '86%', top: '24%', size: 4, blur: 2.5, opacity: 0.16, duration: 21, delay: 1.1, dx: -14, dy: 16 },
  { left: '92%', top: '62%', size: 2.5, blur: 1.5, opacity: 0.2, duration: 16.5, delay: 2.9, dx: -8, dy: -15 },
  { left: '12%', top: '46%', size: 2, blur: 1, opacity: 0.12, duration: 22, delay: 3.6, dx: 9, dy: 11 },
  { left: '80%', top: '48%', size: 3, blur: 2, opacity: 0.13, duration: 18.5, delay: 0.4, dx: -10, dy: -13 },
] as const;

/**
 * Minimal, cinematic monochrome atmospheric backdrop for the NAERO homepage.
 * Layered depth, restrained ambient light planes, drifting blurred particles,
 * and subtle desktop cursor parallax with full reduced-motion support.
 */
export function HomepageAmbientBackdrop() {
  const shouldReduce = Boolean(useReducedMotion());
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const smoothX = useSpring(rawX, { stiffness: 32, damping: 28, mass: 1.1 });
  const smoothY = useSpring(rawY, { stiffness: 32, damping: 28, mass: 1.1 });

  const farX = useTransform(smoothX, [-1, 1], [-18, 18]);
  const farY = useTransform(smoothY, [-1, 1], [-14, 14]);
  const midX = useTransform(smoothX, [-1, 1], [14, -14]);
  const midY = useTransform(smoothY, [-1, 1], [10, -10]);
  const particleX = useTransform(smoothX, [-1, 1], [-8, 8]);
  const particleY = useTransform(smoothY, [-1, 1], [-6, 6]);

  useEffect(() => {
    if (shouldReduce || typeof window === 'undefined') return;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse) return;

    const handleMove = (e: PointerEvent) => {
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const nx = Math.max(-1, Math.min(1, (e.clientX / vw - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, (e.clientY / vh - 0.5) * 2));
      rawX.set(nx);
      rawY.set(ny);
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [rawX, rawY, shouldReduce]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#08090B]"
    >
      {/* Base vertical monochrome gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, #0D0E10 0%, #08090B 48%, #0D0E10 100%)',
        }}
      />

      {/* Far ambient light plane — upper left/top wash */}
      <motion.div
        style={shouldReduce ? undefined : { x: farX, y: farY }}
        className="absolute -left-[12%] -top-[18%] h-[min(90vw,820px)] w-[min(90vw,820px)] rounded-full will-change-transform"
      >
        <motion.div
          animate={
            shouldReduce
              ? undefined
              : {
                  opacity: [0.42, 0.62, 0.42],
                  scale: [1, 1.04, 1],
                }
          }
          transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
          className="h-full w-full rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(242,241,237,0.065) 0%, rgba(146,148,154,0.032) 34%, rgba(8,9,11,0) 70%)',
          }}
        />
      </motion.div>

      {/* Mid-depth soft graphite illumination — right side, keeps center clean */}
      <motion.div
        style={shouldReduce ? undefined : { x: midX, y: midY }}
        className="absolute -right-[14%] top-[14%] h-[min(86vw,780px)] w-[min(86vw,780px)] rounded-full will-change-transform"
      >
        <motion.div
          animate={
            shouldReduce
              ? undefined
              : {
                  opacity: [0.36, 0.56, 0.36],
                  scale: [1.02, 0.98, 1.02],
                }
          }
          transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
          className="h-full w-full rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(216,216,213,0.055) 0%, rgba(56,59,66,0.075) 36%, rgba(8,9,11,0) 72%)',
          }}
        />
      </motion.div>

      {/* Subtle layered horizon sheen near bottom */}
      <div
        className="absolute inset-x-0 bottom-0 h-[55%]"
        style={{
          background:
            'radial-gradient(ellipse 68% 58% at 50% 100%, rgba(36,38,43,0.28) 0%, rgba(8,9,11,0) 75%)',
        }}
      />

      {/* Restrained drifting blurred light particles (desktop only) */}
      {!shouldReduce && (
        <motion.div
          style={{ x: particleX, y: particleY }}
          className="hidden md:block absolute inset-0"
        >
          {AMBIENT_PARTICLES.map((p, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: p.opacity * 0.65, x: 0, y: 0 }}
              animate={{
                opacity: [p.opacity * 0.35, p.opacity, p.opacity * 0.35],
                x: [0, p.dx, 0],
                y: [0, p.dy, 0],
              }}
              transition={{
                duration: p.duration,
                delay: p.delay,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              className="absolute rounded-full bg-[#F2F1ED]"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                filter: `blur(${p.blur}px)`,
              }}
            />
          ))}
        </motion.div>
      )}

      {/* Subtle center vignette keeping text and cards effortlessly readable */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 56% 52% at 50% 48%, rgba(8,9,11,0.34) 0%, rgba(8,9,11,0.08) 65%, rgba(8,9,11,0.6) 100%)',
        }}
      />

      {/* Smooth transition into subsequent homepage sections */}
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#08090B] via-[#08090B]/70 to-transparent" />
    </div>
  );
}
