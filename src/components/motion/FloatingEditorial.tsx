import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setFine(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return fine;
}

interface PointerContextValue {
  x: MotionValue<number>;
  y: MotionValue<number>;
  enabled: boolean;
}

const PointerContext = createContext<PointerContextValue | null>(null);

/**
 * Provides GPU-only normalized pointer coordinates (-0.5..0.5) inside a section
 * with zero React re-renders on mouse movement.
 */
export function FloatingStage({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const shouldReduce = Boolean(useReducedMotion());
  const fine = useFinePointer();
  const enabled = fine && !shouldReduce;
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 90, damping: 24, mass: 0.6 });
  const y = useSpring(rawY, { stiffness: 90, damping: 24, mass: 0.6 });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!enabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    rawX.set((e.clientX - rect.left) / rect.width - 0.5);
    rawY.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <PointerContext.Provider value={{ x, y, enabled }}>
      <div
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        className={cn('relative', className)}
      >
        {children}
      </div>
    </PointerContext.Provider>
  );
}

/**
 * Shifts its child slightly with pointer movement inside a <FloatingStage />
 * according to the given depth multiplier (px).
 */
export function DepthParallaxItem({
  children,
  depth = 20,
  className,
  style,
}: {
  children: ReactNode;
  depth?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ctx = useContext(PointerContext);
  const fallbackX = useMotionValue(0);
  const fallbackY = useMotionValue(0);
  const px = ctx?.x ?? fallbackX;
  const py = ctx?.y ?? fallbackY;

  const tx = useTransform(px, [-0.5, 0.5], [-depth, depth]);
  const ty = useTransform(py, [-0.5, 0.5], [-depth * 0.72, depth * 0.72]);

  if (!ctx?.enabled) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      style={{ x: tx, y: ty, ...style }}
      className={cn('will-change-transform', className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Floating editorial stamp badge with slow drift, subtle rotation, and cursor depth.
 * Strictly decorative, pointer-events-none, automatically hidden on compact viewports.
 */
export function FloatingStamp({
  label,
  sublabel,
  accent = false,
  rotate = -2,
  floatClass = 'ed-float-slow',
  depth = 18,
  className,
}: {
  label: string;
  sublabel?: string;
  accent?: boolean;
  rotate?: number;
  floatClass?: 'ed-float-slow' | 'ed-float-drift' | 'ed-float-bob';
  depth?: number;
  className?: string;
}) {
  return (
    <DepthParallaxItem
      depth={depth}
      className={cn('pointer-events-none select-none', className)}
    >
      <div
        className={cn(
          floatClass,
          'inline-flex flex-col gap-0.5 px-3 py-2 border backdrop-blur-md',
          accent
            ? 'bg-[#B51F32]/12 border-[#B51F32]/45 text-[#F2F1ED]'
            : 'bg-[#0D0E10]/78 border-[#24262B] text-[#D8D8D5]'
        )}
        style={{ transform: `rotate(${rotate}deg)` }}
      >
        <span className="inline-flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.22em] whitespace-nowrap">
          <span
            aria-hidden="true"
            className={cn(
              'w-1 h-1 shrink-0',
              accent ? 'bg-[#B51F32]' : 'bg-[#92949A]'
            )}
          />
          {label}
        </span>
        {sublabel && (
          <span className="font-jp text-[9px] tracking-[0.16em] text-[#666A73] pl-3 whitespace-nowrap">
            {sublabel}
          </span>
        )}
      </div>
    </DepthParallaxItem>
  );
}

/**
 * Minimal architectural orbit graphic with concentric rings, orbiting nodes,
 * and subtle crosshair ticks — zero WebGL overhead.
 */
export function InteractiveOrbit({
  size = 240,
  centerLabel = 'N',
  depth = 26,
  className,
}: {
  size?: number;
  centerLabel?: string;
  depth?: number;
  className?: string;
}) {
  return (
    <DepthParallaxItem
      depth={depth}
      className={cn('pointer-events-none select-none', className)}
    >
      <div
        className="relative flex items-center justify-center"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        {/* Outer rotating hairline ring */}
        <div className="ed-spin-slow absolute inset-0 rounded-full border border-[#24262B]">
          <span className="absolute -top-[3px] left-1/2 -translate-x-1/2 w-1.5 h-1.5 bg-[#B51F32]" />
          <span className="absolute bottom-[10%] right-[10%] w-1 h-1 rounded-full bg-[#A8ABB2]/70" />
        </div>

        {/* Middle counter-rotating dashed orbit */}
        <div className="ed-spin-reverse absolute inset-[18%] rounded-full border border-dashed border-[#383B42]/75">
          <span className="absolute top-1/2 -left-[3px] -translate-y-1/2 w-1.5 h-1.5 border border-[#F2F1ED]/70 bg-[#08090B]" />
        </div>

        {/* Inner ring */}
        <div className="absolute inset-[36%] rounded-full border border-[#24262B]/80" />

        {/* Crosshair lines */}
        <span className="absolute inset-x-[12%] top-1/2 h-px bg-gradient-to-r from-transparent via-[#383B42]/60 to-transparent" />
        <span className="absolute inset-y-[12%] left-1/2 w-px bg-gradient-to-b from-transparent via-[#383B42]/60 to-transparent" />

        {/* Core emblem */}
        <div className="relative z-10 w-9 h-9 bg-[#0D0E10] border border-[#383B42] flex items-center justify-center">
          <span className="font-editorial italic text-sm text-[#F2F1ED] leading-none">
            {centerLabel}
          </span>
        </div>
      </div>
    </DepthParallaxItem>
  );
}

/**
 * Abstract monochrome metallic shard / prism SVG for layered editorial depth.
 */
export function MetallicShard({
  size = 64,
  depth = 30,
  className,
}: {
  size?: number;
  depth?: number;
  className?: string;
}) {
  return (
    <DepthParallaxItem
      depth={depth}
      className={cn('pointer-events-none select-none', className)}
    >
      <div className="ed-float-drift" style={{ width: size, height: size }} aria-hidden="true">
        <svg viewBox="0 0 80 80" fill="none" className="w-full h-full">
          <defs>
            <linearGradient id="naero-shard-grad" x1="0" y1="0" x2="80" y2="80">
              <stop offset="0%" stopColor="#F2F1ED" stopOpacity="0.42" />
              <stop offset="48%" stopColor="#666A73" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#1B1D21" stopOpacity="0.06" />
            </linearGradient>
          </defs>
          <polygon
            points="40,6 70,28 58,72 22,68 10,26"
            fill="url(#naero-shard-grad)"
            stroke="#383B42"
            strokeWidth="0.9"
          />
          <line x1="40" y1="6" x2="40" y2="70" stroke="#92949A" strokeOpacity="0.35" strokeWidth="0.7" />
          <line x1="10" y1="26" x2="70" y2="28" stroke="#F2F1ED" strokeOpacity="0.22" strokeWidth="0.7" />
          <circle cx="40" cy="27" r="2" fill="#B51F32" />
        </svg>
      </div>
    </DepthParallaxItem>
  );
}

/**
 * Small rotating geometric crosshair mark.
 */
export function FloatingCross({
  accent = false,
  size = 18,
  depth = 14,
  className,
}: {
  accent?: boolean;
  size?: number;
  depth?: number;
  className?: string;
}) {
  return (
    <DepthParallaxItem
      depth={depth}
      className={cn('pointer-events-none select-none', className)}
    >
      <div
        className="ed-spin-slow relative flex items-center justify-center"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <span
          className={cn(
            'absolute w-full h-px',
            accent ? 'bg-[#B51F32]/75' : 'bg-[#666A73]/70'
          )}
        />
        <span
          className={cn(
            'absolute h-full w-px',
            accent ? 'bg-[#B51F32]/75' : 'bg-[#666A73]/70'
          )}
        />
      </div>
    </DepthParallaxItem>
  );
}

/**
 * Subtle cursor-following radial atmospheric spotlight for desktop fine-pointer devices.
 * Restrained obsidian/graphite luminescence with a whisper of crimson warmth.
 */
export function AmbientSpotlight({ className }: { className?: string }) {
  const shouldReduce = Boolean(useReducedMotion());
  const fine = useFinePointer();
  const rawX = useMotionValue(-600);
  const rawY = useMotionValue(-600);
  const x = useSpring(rawX, { stiffness: 120, damping: 28, mass: 0.45 });
  const y = useSpring(rawY, { stiffness: 120, damping: 28, mass: 0.45 });

  useEffect(() => {
    if (!fine || shouldReduce) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      rawX.set(e.clientX);
      rawY.set(e.clientY);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [fine, shouldReduce, rawX, rawY]);

  if (!fine || shouldReduce) return null;

  return (
    <motion.div
      aria-hidden="true"
      style={{ x, y }}
      className={cn(
        'pointer-events-none fixed top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px] rounded-full z-[2] will-change-transform',
        'bg-[radial-gradient(circle,rgba(242,241,237,0.042)_0%,rgba(181,31,50,0.025)_34%,transparent_68%)]',
        className
      )}
    />
  );
}

/**
 * Smooth editorial mask reveal for monochrome photography plates.
 */
export function ImageMaskReveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const shouldReduce = useReducedMotion();

  if (shouldReduce) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ clipPath: 'inset(10% 0% 0% 0%)', opacity: 0.25 }}
      whileInView={{ clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: 0.72, delay, ease: NAERO_TOKENS.ease }}
      className={cn('will-change-[clip-path,opacity]', className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Scroll-linked horizontal drifting oversized editorial word.
 */
export function ScrollDriftWord({
  text,
  direction = 1,
  className,
}: {
  text: string;
  direction?: 1 | -1;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const x = useTransform(
    scrollYProgress,
    [0, 1],
    direction === 1 ? [-48, 48] : [48, -48]
  );

  return (
    <div ref={ref} aria-hidden="true" className="overflow-x-clip select-none pointer-events-none">
      <motion.p
        style={shouldReduce ? undefined : { x }}
        className={cn(
          'whitespace-nowrap will-change-transform',
          className
        )}
      >
        {text}
      </motion.p>
    </div>
  );
}

/**
 * Minimal animated vertical scroll cue for the hero bottom edge.
 */
export function FloatingScrollIndicator({
  onClick,
  label = 'Scroll to explore',
  className,
}: {
  onClick?: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group inline-flex items-center gap-3 font-mono text-[9.5px] uppercase tracking-[0.24em] text-[#92949A] hover:text-[#F2F1ED] transition-colors cursor-pointer',
        className
      )}
    >
      <span className="relative w-px h-10 bg-[#24262B] overflow-hidden" aria-hidden="true">
        <span className="ed-scroll-cue absolute top-0 left-0 w-full h-4 bg-[#B51F32]" />
      </span>
      <span>{label}</span>
      <ArrowDown
        size={12}
        className="text-[#666A73] group-hover:text-[#B51F32] group-hover:translate-y-0.5 transition-all"
        aria-hidden="true"
      />
    </button>
  );
}

/**
 * Subtle desktop-only 3D tilt container for editorial cards and image plates.
 */
export function TiltPlate({
  children,
  maxTilt = 4.5,
  className,
}: {
  children: ReactNode;
  maxTilt?: number;
  className?: string;
}) {
  const shouldReduce = Boolean(useReducedMotion());
  const fine = useFinePointer();
  const enabled = fine && !shouldReduce;
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const sRx = useSpring(rx, { stiffness: 260, damping: 24, mass: 0.4 });
  const sRy = useSpring(ry, { stiffness: 260, damping: 24, mass: 0.4 });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!enabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rx.set(-py * maxTilt * 2);
    ry.set(px * maxTilt * 2);
  };

  const handleLeave = () => {
    rx.set(0);
    ry.set(0);
  };

  if (!enabled) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div style={{ perspective: '1000px' }} className={className}>
      <motion.div
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        style={{ rotateX: sRx, rotateY: sRy, transformStyle: 'preserve-3d' }}
        className="h-full will-change-transform"
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Floating editorial image fragment card with subtle rotation and hover zoom.
 */
export function FloatingImageFragment({
  src,
  caption,
  indexLabel,
  rotate = 0,
  depth = 24,
  onClick,
  className,
}: {
  src: string;
  caption: string;
  indexLabel: string;
  rotate?: number;
  depth?: number;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <DepthParallaxItem depth={depth} className={className}>
      <button
        type="button"
        onClick={onClick}
        data-cursor="image"
        style={{ transform: `rotate(${rotate}deg)` }}
        className="group relative block w-full bg-[#0D0E10] border border-[#24262B] hover:border-[#666A73] p-1.5 text-left transition-all duration-300 hover:-translate-y-1 shadow-[0_24px_56px_-24px_rgba(0,0,0,0.92)] cursor-pointer"
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#141518]">
          <img
            src={src}
            alt={caption}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="ed-photo w-full h-full object-cover group-hover:scale-105"
          />
          <span className="absolute top-2 left-2 font-mono text-[8.5px] uppercase tracking-[0.2em] text-[#F2F1ED] bg-[#08090B]/85 px-1.5 py-0.5 border border-[#24262B]">
            {indexLabel}
          </span>
        </div>
        <div className="pt-2 px-1 flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#92949A] group-hover:text-[#F2F1ED] transition-colors truncate">
            {caption}
          </span>
          <ArrowUpRight
            size={11}
            className="text-[#666A73] group-hover:text-[#B51F32] ed-arrow-up shrink-0"
            aria-hidden="true"
          />
        </div>
      </button>
    </DepthParallaxItem>
  );
}
