import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { Check, Copy } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

function isFinePointerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/**
 * Ultra-thin Japanese Crimson reading progress rail pinned at the top edge.
 * Uses GPU scaleX only — zero layout shift.
 */
export function ScrollProgressRail({ className }: { className?: string }) {
  const shouldReduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 34,
    restDelta: 0.001,
  });

  if (shouldReduce) return null;

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className={cn(
        'pointer-events-none fixed top-0 left-0 right-0 h-[1.5px] bg-[#B51F32] origin-left z-[70]',
        className
      )}
    />
  );
}

type CursorKind = 'default' | 'button' | 'link' | 'card' | 'image' | 'grab' | 'text';

const TRAIL_COUNT = 6;
const RIPPLE_COUNT = 4;
const BURST_COUNT = 6;

/**
 * NAERO Custom Cursor 2.0 — layered desktop pointer driven by requestAnimationFrame + DOM refs.
 * - Zero React state churn on pointermove/frame (pure transform + opacity).
 * - Dual-layer inertial physics: responsive core dot + delayed graphite outer ring
 *   with subtle crimson micro-ticks and ambient radial halo.
 * - Click effects: compression, expanding ripple, brief crimson flash, and subtle 6-dot burst.
 * - Hides native cursor strictly via `html.naero-cursor-active` on desktop fine-pointer devices,
 *   restoring it automatically on touchscreens, reduced-motion, or unmount/error.
 */
export function EditorialCursor() {
  const shouldReduce = useReducedMotion();
  const [enabled, setEnabled] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const tickLayerRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const ibeamRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const trailRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rippleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const burstRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (shouldReduce || typeof window === 'undefined') {
      setEnabled(false);
      return;
    }
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setEnabled(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [shouldReduce]);

  useEffect(() => {
    const html = document.documentElement;
    if (!enabled) {
      html.classList.remove('naero-cursor-active');
      return;
    }

    const root = rootRef.current;
    const halo = haloRef.current;
    const dot = dotRef.current;
    const ring = ringRef.current;
    const tickLayer = tickLayerRef.current;
    const label = labelRef.current;
    const ibeam = ibeamRef.current;
    const flash = flashRef.current;

    if (!root || !halo || !dot || !ring || !tickLayer || !label || !ibeam || !flash) {
      html.classList.remove('naero-cursor-active');
      return;
    }

    let rafId = 0;
    let isDisposed = false;
    let visible = false;
    let pressed = false;
    let kind: CursorKind = 'default';
    let lastRippleIdx = 0;
    let lastMoveTime = 0;
    let tickAngle = 0;

    let targetX = -100;
    let targetY = -100;
    let dotX = -100;
    let dotY = -100;
    let ringX = -100;
    let ringY = -100;
    let magX = 0;
    let magY = 0;

    const trailPos = Array.from({ length: TRAIL_COUNT }, () => ({ x: -100, y: -100 }));

    const setNativeHidden = (hidden: boolean) => {
      try {
        html.classList.toggle('naero-cursor-active', hidden);
      } catch {
        // Failsafe: leave native cursor intact if toggle fails.
      }
    };

    const setVisible = (next: boolean) => {
      if (visible === next) return;
      visible = next;
      root.style.opacity = next ? '1' : '0';
    };

    const applyVisualState = (nextKind: CursorKind, nextPressed: boolean) => {
      let ringW = 32;
      let ringH = 32;
      let ringBorder = 'rgba(146, 148, 154, 0.36)';
      let ringBg = 'rgba(20, 21, 24, 0.14)';
      let ringOpacity = '0.92';
      let ringShadow = '0 0 18px rgba(8, 9, 11, 0.45)';

      let dotScale = nextPressed ? 0.62 : 1;
      let dotOpacity = '1';
      let dotBg = '#F2F1ED';
      let dotShadow = '0 0 10px rgba(181, 31, 50, 0.55), 0 0 2px rgba(242, 241, 237, 0.7)';

      let haloOpacity = '0.45';
      let tickOpacity = '0';
      let showText = '';
      let ibeamOpacity = '0';

      if (nextKind === 'button') {
        ringW = nextPressed ? 38 : 50;
        ringH = nextPressed ? 38 : 50;
        ringBorder = 'rgba(181, 31, 50, 0.78)';
        ringBg = 'rgba(181, 31, 50, 0.06)';
        ringShadow = '0 0 24px rgba(181, 31, 50, 0.24)';
        dotScale = nextPressed ? 0.52 : 0.76;
        dotBg = '#F2F1ED';
        haloOpacity = '0.85';
        tickOpacity = '0.9';
      } else if (nextKind === 'link') {
        ringW = nextPressed ? 34 : 44;
        ringH = nextPressed ? 34 : 44;
        ringBorder = 'rgba(242, 241, 237, 0.76)';
        ringBg = 'transparent';
        ringShadow = '0 0 22px rgba(181, 31, 50, 0.26)';
        dotBg = '#B51F32';
        dotScale = nextPressed ? 0.6 : 1.1;
        haloOpacity = '0.72';
        tickOpacity = '0.55';
      } else if (nextKind === 'card') {
        ringW = nextPressed ? 36 : 44;
        ringH = nextPressed ? 36 : 44;
        ringBorder = 'rgba(242, 241, 237, 0.44)';
        ringBg = 'rgba(20, 21, 24, 0.22)';
        ringShadow = '0 0 20px rgba(181, 31, 50, 0.16)';
        dotScale = nextPressed ? 0.66 : 0.9;
        haloOpacity = '0.6';
      } else if (nextKind === 'image') {
        ringW = nextPressed ? 56 : 66;
        ringH = nextPressed ? 56 : 66;
        ringBorder = 'rgba(181, 31, 50, 0.88)';
        ringBg = 'rgba(8, 9, 11, 0.74)';
        ringShadow = '0 0 28px rgba(181, 31, 50, 0.28)';
        dotScale = 0;
        dotOpacity = '0';
        haloOpacity = '0.78';
        tickOpacity = '0.85';
        showText = 'VIEW';
      } else if (nextKind === 'grab') {
        ringW = nextPressed ? 44 : 54;
        ringH = nextPressed ? 44 : 54;
        ringBorder = 'rgba(242, 241, 237, 0.75)';
        ringBg = 'rgba(8, 9, 11, 0.62)';
        dotScale = 0;
        dotOpacity = '0';
        haloOpacity = '0.65';
        tickOpacity = '0.7';
        showText = nextPressed ? 'HOLD' : 'GRAB';
      } else if (nextKind === 'text') {
        ringOpacity = '0';
        dotOpacity = '0';
        dotScale = 0;
        haloOpacity = '0';
        ibeamOpacity = '1';
      } else if (nextPressed) {
        ringW = 22;
        ringH = 22;
        ringBorder = 'rgba(181, 31, 50, 0.88)';
        haloOpacity = '0.9';
      }

      ring.style.width = `${ringW}px`;
      ring.style.height = `${ringH}px`;
      ring.style.borderColor = ringBorder;
      ring.style.backgroundColor = ringBg;
      ring.style.opacity = ringOpacity;
      ring.style.boxShadow = ringShadow;

      dot.style.opacity = dotOpacity;
      dot.style.backgroundColor = dotBg;
      dot.style.boxShadow = dotShadow;
      dot.style.setProperty('--naero-dot-scale', String(dotScale));

      halo.style.opacity = haloOpacity;
      tickLayer.style.opacity = tickOpacity;

      label.textContent = showText;
      label.style.opacity = showText ? '1' : '0';

      ibeam.style.opacity = ibeamOpacity;
      ibeam.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%) scaleY(${nextPressed ? 0.82 : 1})`;
    };

    const resolveTargetKind = (
      target: EventTarget | null
    ): { nextKind: CursorKind; attractEl: HTMLElement | null } => {
      if (!(target instanceof Element)) return { nextKind: 'default', attractEl: null };

      const textEl = target.closest(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="submit"]):not([type="button"]):not([type="color"]), textarea, [contenteditable="true"], [data-cursor="text-select"]'
      );
      if (textEl) return { nextKind: 'text', attractEl: null };

      const grabEl = target.closest('[draggable="true"], [data-cursor="grab"]');
      if (grabEl) return { nextKind: 'grab', attractEl: null };

      const explicitImage = target.closest('[data-cursor="image"]');
      if (explicitImage) return { nextKind: 'image', attractEl: null };

      if (target instanceof HTMLImageElement) {
        const rect = target.getBoundingClientRect();
        if (rect.width >= 96 && rect.height >= 96) {
          return { nextKind: 'image', attractEl: null };
        }
      }

      const btnEl = target.closest(
        'button, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="slider"], [role="combobox"], summary, label, [data-cursor="button"]'
      ) as HTMLElement | null;
      if (btnEl) return { nextKind: 'button', attractEl: btnEl };

      const linkEl = target.closest('a, [data-cursor="accent"], [data-cursor="link"]') as HTMLElement | null;
      if (linkEl) return { nextKind: 'link', attractEl: linkEl };

      const cardEl = target.closest('.ed-card-hover, [data-cursor="card"]') as HTMLElement | null;
      if (cardEl) return { nextKind: 'card', attractEl: cardEl };

      return { nextKind: 'default', attractEl: null };
    };

    const triggerClickEffects = (x: number, y: number) => {
      // Expanding outer ripple
      const ripple = rippleRefs.current[lastRippleIdx];
      lastRippleIdx = (lastRippleIdx + 1) % RIPPLE_COUNT;
      if (ripple) {
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        ripple.classList.remove('naero-cursor-ripple');
        void ripple.offsetWidth;
        ripple.classList.add('naero-cursor-ripple');
      }

      // Brief crimson dot flash
      flash.style.left = `${x}px`;
      flash.style.top = `${y}px`;
      flash.classList.remove('naero-cursor-flash');
      void flash.offsetWidth;
      flash.classList.add('naero-cursor-flash');

      // Subtle radiating micro-particle burst via Web Animations API
      for (let i = 0; i < BURST_COUNT; i += 1) {
        const p = burstRefs.current[i];
        if (!p || typeof p.animate !== 'function') continue;
        const angle = (i / BURST_COUNT) * Math.PI * 2 + (x % 7) * 0.1;
        const dist = 18 + (i % 2) * 12;
        const dx = Math.cos(angle) * dist;
        const dy = Math.sin(angle) * dist;
        p.style.left = `${x}px`;
        p.style.top = `${y}px`;
        p.animate(
          [
            { transform: 'translate(-50%, -50%) scale(1)', opacity: 0.72 },
            { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.2)`, opacity: 0 },
          ],
          {
            duration: 360 + (i % 3) * 45,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards',
          }
        );
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        setVisible(false);
        setNativeHidden(false);
        return;
      }

      setNativeHidden(true);
      lastMoveTime = performance.now();

      if (!visible) {
        dotX = e.clientX;
        dotY = e.clientY;
        ringX = e.clientX;
        ringY = e.clientY;
        for (let i = 0; i < TRAIL_COUNT; i += 1) {
          trailPos[i].x = e.clientX;
          trailPos[i].y = e.clientY;
        }
        setVisible(true);
      }

      targetX = e.clientX;
      targetY = e.clientY;

      const { nextKind, attractEl } = resolveTargetKind(e.target);

      // Subtle magnetic ring attraction toward small buttons/cards without shifting layout
      if (attractEl) {
        const rect = attractEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const strength = nextKind === 'card' ? 0.03 : rect.width < 220 ? 0.075 : 0.03;
        magX = Math.max(-7, Math.min(7, (cx - targetX) * strength));
        magY = Math.max(-7, Math.min(7, (cy - targetY) * strength));
      } else {
        magX = 0;
        magY = 0;
      }

      if (nextKind !== kind) {
        kind = nextKind;
        applyVisualState(kind, pressed);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = true;
      targetX = e.clientX;
      targetY = e.clientY;
      applyVisualState(kind, pressed);
      triggerClickEffects(e.clientX, e.clientY);
    };

    const handlePointerUp = () => {
      pressed = false;
      applyVisualState(kind, pressed);
    };

    const handleMouseLeave = () => setVisible(false);

    const handleMouseEnter = () => {
      if (targetX > -50 && targetY > -50) setVisible(true);
    };

    const handleBlur = () => {
      pressed = false;
      setVisible(false);
    };

    const tick = (now: number) => {
      if (isDisposed) return;

      // Dual-layer inertial smoothing (high-refresh-rate friendly)
      dotX += (targetX - dotX) * 0.68;
      dotY += (targetY - dotY) * 0.68;
      ringX += (targetX + magX - ringX) * 0.15;
      ringY += (targetY + magY - ringY) * 0.15;

      tickAngle = (tickAngle + (kind === 'button' || kind === 'image' ? 0.65 : 0.18)) % 360;

      const dotScale = dot.style.getPropertyValue('--naero-dot-scale') || '1';
      dot.style.transform = `translate3d(${dotX}px, ${dotY}px, 0) translate(-50%, -50%) scale(${dotScale})`;
      ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      halo.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      tickLayer.style.transform = `rotate(${tickAngle}deg)`;

      if (kind === 'text') {
        ibeam.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%) scaleY(${pressed ? 0.82 : 1})`;
      }

      // Smoothly fading tapered motion trail
      const idleMs = now - lastMoveTime;
      const idleFade = idleMs < 70 ? 1 : Math.max(0, 1 - (idleMs - 70) / 340);

      let prevX = dotX;
      let prevY = dotY;
      for (let i = 0; i < TRAIL_COUNT; i += 1) {
        const pt = trailPos[i];
        const follow = 0.3 - i * 0.032;
        pt.x += (prevX - pt.x) * follow;
        pt.y += (prevY - pt.y) * follow;
        prevX = pt.x;
        prevY = pt.y;

        const node = trailRefs.current[i];
        if (node) {
          const dist = Math.hypot(dotX - pt.x, dotY - pt.y);
          const motionAlpha = Math.min(1, dist / 24);
          const baseAlpha = (TRAIL_COUNT - i) / (TRAIL_COUNT * 2.5);
          node.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0) translate(-50%, -50%)`;
          node.style.opacity =
            kind === 'text' || !visible ? '0' : String((baseAlpha * motionAlpha * idleFade).toFixed(3));
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    try {
      applyVisualState('default', false);
      setNativeHidden(true);

      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerdown', handlePointerDown, { passive: true });
      window.addEventListener('pointerup', handlePointerUp, { passive: true });
      document.addEventListener('mouseleave', handleMouseLeave);
      document.addEventListener('mouseenter', handleMouseEnter);
      window.addEventListener('blur', handleBlur);

      rafId = window.requestAnimationFrame(tick);
    } catch {
      setNativeHidden(false);
    }

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
      setNativeHidden(false);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('mouseleave', handleMouseLeave);
      document.removeEventListener('mouseenter', handleMouseEnter);
      window.removeEventListener('blur', handleBlur);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      style={{ opacity: 0 }}
      className="pointer-events-none fixed inset-0 z-[140] overflow-hidden transition-opacity duration-200"
    >
      {/* Subtle ambient glow halo */}
      <div
        ref={haloRef}
        className="fixed top-0 left-0 w-24 h-24 rounded-full will-change-transform transition-opacity duration-200"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle, rgba(181, 31, 50, 0.14) 0%, rgba(242, 241, 237, 0.04) 38%, rgba(8, 9, 11, 0) 70%)',
        }}
      />

      {/* Dynamic tapered motion trail */}
      {Array.from({ length: TRAIL_COUNT }).map((_, i) => (
        <div
          key={`trail-${i}`}
          ref={(el) => {
            trailRefs.current[i] = el;
          }}
          style={{
            width: `${Math.max(1.8, 4.4 - i * 0.48)}px`,
            height: `${Math.max(1.8, 4.4 - i * 0.48)}px`,
            backgroundColor: i === 2 || i === 4 ? '#B51F32' : '#F2F1ED',
            opacity: 0,
          }}
          className="fixed top-0 left-0 rounded-full will-change-transform"
        />
      ))}

      {/* Click ripple ring pool */}
      {Array.from({ length: RIPPLE_COUNT }).map((_, i) => (
        <div
          key={`ripple-${i}`}
          ref={(el) => {
            rippleRefs.current[i] = el;
          }}
          style={{ opacity: 0 }}
          className="fixed top-0 left-0 w-7 h-7 rounded-full border border-[#B51F32]/85 will-change-transform"
        />
      ))}

      {/* Click crimson flash dot */}
      <div
        ref={flashRef}
        style={{ opacity: 0 }}
        className="fixed top-0 left-0 w-3 h-3 rounded-full bg-[#B51F32]/75 will-change-transform"
      />

      {/* Subtle click burst particle pool */}
      {Array.from({ length: BURST_COUNT }).map((_, i) => (
        <div
          key={`burst-${i}`}
          ref={(el) => {
            burstRefs.current[i] = el;
          }}
          style={{
            opacity: 0,
            backgroundColor: i % 2 === 0 ? '#F2F1ED' : '#B51F32',
          }}
          className="fixed top-0 left-0 w-[3px] h-[3px] rounded-full will-change-transform"
        />
      ))}

      {/* Layered graphite outer ring with subtle rotating crimson micro-ticks */}
      <div
        ref={ringRef}
        className="fixed top-0 left-0 flex items-center justify-center border rounded-full will-change-transform"
        style={{
          width: '32px',
          height: '32px',
          borderColor: 'rgba(146, 148, 154, 0.36)',
          transition:
            'width 0.22s cubic-bezier(0.22, 1, 0.36, 1), height 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease, background-color 0.2s ease, opacity 0.18s ease, box-shadow 0.22s ease',
        }}
      >
        <div
          ref={tickLayerRef}
          className="pointer-events-none absolute inset-[-2px] transition-opacity duration-200"
          style={{ opacity: 0 }}
        >
          <span className="absolute top-0 left-1/2 -translate-x-1/2 w-[3px] h-[2px] bg-[#B51F32]" />
          <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[3px] h-[2px] bg-[#B51F32]" />
        </div>
        <span
          ref={labelRef}
          className="relative z-10 font-mono text-[8.5px] font-medium uppercase tracking-[0.22em] text-[#F2F1ED] select-none transition-opacity duration-150"
          style={{ opacity: 0 }}
        />
      </div>

      {/* Slim vertical text-selection cursor */}
      <div
        ref={ibeamRef}
        className="fixed top-0 left-0 will-change-transform transition-opacity duration-150 flex flex-col items-center justify-between h-5"
        style={{ opacity: 0 }}
      >
        <span className="block w-2 h-px bg-[#F2F1ED] shadow-[0_0_6px_rgba(181,31,50,0.6)]" />
        <span className="block w-[1.5px] flex-1 bg-[#F2F1ED] shadow-[0_0_8px_rgba(181,31,50,0.55)]" />
        <span className="block w-2 h-px bg-[#F2F1ED] shadow-[0_0_6px_rgba(181,31,50,0.6)]" />
      </div>

      {/* Crisp central off-white dot */}
      <div
        ref={dotRef}
        className="fixed top-0 left-0 w-[5.5px] h-[5.5px] rounded-full bg-[#F2F1ED] will-change-transform"
        style={{
          transition: 'opacity 0.14s ease, background-color 0.18s ease, box-shadow 0.18s ease',
        }}
      />
    </div>
  );
}

/**
 * Restrained desktop magnetic wrapper for select hero & primary CTA buttons.
 * Disabled automatically on touch devices and prefers-reduced-motion.
 */
export function MagneticSurface({
  children,
  strength = 0.18,
  maxShift = 6,
  disabled = false,
  className,
}: {
  children: ReactNode;
  strength?: number;
  maxShift?: number;
  disabled?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 320, damping: 24, mass: 0.45 });
  const springY = useSpring(y, { stiffness: 320, damping: 24, mass: 0.45 });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (shouldReduce || disabled || !isFinePointerDevice()) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const offsetX = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const offsetY = (e.clientY - (rect.top + rect.height / 2)) * strength;
    x.set(Math.max(-maxShift, Math.min(maxShift, offsetX)));
    y.set(Math.max(-maxShift, Math.min(maxShift, offsetY)));
  };

  const handleLeave = () => {
    x.set(0);
    y.set(0);
  };

  if (shouldReduce || disabled) {
    return <div className={cn('inline-flex', className)}>{children}</div>;
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ x: springX, y: springY }}
      className={cn('inline-flex will-change-transform', className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Editorial scroll-triggered reveal with restrained upward drift.
 */
export function EditorialReveal({
  children,
  delay = 0,
  y = 18,
  className,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const shouldReduce = useReducedMotion();

  if (shouldReduce) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.52, delay, ease: NAERO_TOKENS.ease }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Subtle scroll parallax backdrop container for campaign photography.
 */
export function ParallaxPlate({
  src,
  alt = '',
  shift = 42,
  className,
  imgClassName,
}: {
  src: string;
  alt?: string;
  shift?: number;
  className?: string;
  imgClassName?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-shift, shift]);

  return (
    <div
      ref={containerRef}
      aria-hidden={alt === ''}
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <motion.img
        src={src}
        alt={alt}
        style={shouldReduce ? undefined : { y }}
        className={cn(
          'w-full h-[116%] -mt-[8%] object-cover object-center will-change-transform',
          imgClassName
        )}
      />
    </div>
  );
}

/**
 * Animated copy icon swap that only shows the checkmark when copied=true.
 */
export function AnimatedCopyIcon({
  copied,
  className,
  size = 13,
}: {
  copied: boolean;
  className?: string;
  size?: number;
}) {
  const shouldReduce = useReducedMotion();

  return (
    <span className={cn('relative inline-flex items-center justify-center shrink-0', className)}>
      <AnimatePresence mode="wait" initial={false}>
        {copied ? (
          <motion.span
            key="check"
            initial={shouldReduce ? false : { scale: 0.5, opacity: 0, rotate: -15 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
            transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
            className="inline-flex"
          >
            <Check size={size} strokeWidth={2.2} aria-hidden="true" />
          </motion.span>
        ) : (
          <motion.span
            key="copy"
            initial={shouldReduce ? false : { scale: 0.75, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { scale: 0.75, opacity: 0 }}
            transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
            className="inline-flex"
          >
            <Copy size={size} strokeWidth={1.7} aria-hidden="true" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
