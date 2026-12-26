import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CopyCheck,
  Info,
  KeyRound,
  Loader2,
  Shield,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

export type ToastType =
  | 'success'
  | 'error'
  | 'warning'
  | 'info'
  | 'copied'
  | 'loading'
  | 'system'
  | 'security'
  | 'key'
  | 'account'
  | 'admin';

export type ToastPosition = 'top-right' | 'top-center' | 'bottom-right' | 'bottom-center';

export interface ToastInput {
  type: ToastType;
  title: string;
  description?: string;
  duration?: number;
  dedupeKey?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastItem extends ToastInput {
  id: string;
  createdAt: number;
  duration: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => string;
  updateToast: (id: string, patch: Partial<ToastInput>) => void;
  dismissToast: (id: string) => void;
  position: ToastPosition;
  setPosition: (pos: ToastPosition) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}

const TOAST_META: Record<
  ToastType,
  {
    icon: typeof CheckCircle2;
    iconClass: string;
    borderClass: string;
    barClass: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: 'text-[#F2F1ED]',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#F2F1ED]',
  },
  error: {
    icon: XCircle,
    iconClass: 'text-[#B51F32]',
    borderClass: 'border-[#801C2B]',
    barClass: 'bg-[#B51F32]',
  },
  warning: {
    icon: AlertTriangle,
    iconClass: 'text-[#D8D8D5]',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#A8ABB2]',
  },
  info: {
    icon: Info,
    iconClass: 'text-[#A8ABB2]',
    borderClass: 'border-[#24262B]',
    barClass: 'bg-[#666A73]',
  },
  copied: {
    icon: CopyCheck,
    iconClass: 'text-[#F2F1ED]',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#B51F32]',
  },
  loading: {
    icon: Loader2,
    iconClass: 'text-[#D8D8D5] animate-spin',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#A8ABB2]',
  },
  system: {
    icon: Bell,
    iconClass: 'text-[#D8D8D5]',
    borderClass: 'border-[#24262B]',
    barClass: 'bg-[#666A73]',
  },
  security: {
    icon: ShieldAlert,
    iconClass: 'text-[#B51F32]',
    borderClass: 'border-[#801C2B]',
    barClass: 'bg-[#B51F32]',
  },
  key: {
    icon: KeyRound,
    iconClass: 'text-[#F2F1ED]',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#B51F32]',
  },
  account: {
    icon: UserCheck,
    iconClass: 'text-[#F2F1ED]',
    borderClass: 'border-[#383B42]',
    barClass: 'bg-[#A8ABB2]',
  },
  admin: {
    icon: Shield,
    iconClass: 'text-[#B51F32]',
    borderClass: 'border-[#801C2B]',
    barClass: 'bg-[#B51F32]',
  },
};

const POSITION_CONTAINER_CLASS: Record<ToastPosition, string> = {
  'top-right': 'top-4 right-4 left-4 sm:left-auto items-end flex-col',
  'top-center': 'top-4 left-4 right-4 items-center flex-col',
  'bottom-right': 'bottom-4 right-4 left-4 sm:left-auto items-end flex-col-reverse',
  'bottom-center': 'bottom-4 left-4 right-4 items-center flex-col-reverse',
};

function ToastCard({
  item,
  position,
  onDismiss,
  onPauseChange,
}: {
  item: ToastItem;
  position: ToastPosition;
  onDismiss: (id: string) => void;
  onPauseChange: (id: string, paused: boolean) => void;
}) {
  const shouldReduce = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const meta = TOAST_META[item.type] ?? TOAST_META.info;
  const Icon = meta.icon;
  const isTop = position.startsWith('top');
  const yOffset = isTop ? -14 : 16;

  return (
    <motion.div
      layout
      initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: yOffset, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: yOffset * 0.6, scale: 0.97 }}
      transition={{ duration: shouldReduce ? 0.1 : NAERO_TOKENS.timing.toast, ease: NAERO_TOKENS.easing.enter }}
      onMouseEnter={() => {
        setPaused(true);
        onPauseChange(item.id, true);
      }}
      onMouseLeave={() => {
        setPaused(false);
        onPauseChange(item.id, false);
      }}
      role={item.type === 'error' || item.type === 'security' ? 'alert' : 'status'}
      aria-atomic="true"
      className={cn(
        'pointer-events-auto relative w-full sm:w-[356px] rounded-[2px] bg-[#141518]/97 backdrop-blur-md border shadow-[0_22px_56px_-18px_rgba(0,0,0,0.95),0_0_0_1px_rgba(242,241,237,0.03)] overflow-hidden',
        meta.borderClass
      )}
    >
      {/* Subtle left edge state hairline */}
      <span
        aria-hidden="true"
        className={cn('pointer-events-none absolute left-0 top-0 bottom-0 w-[2px]', meta.barClass)}
      />
      <div className="pl-4 pr-3.5 py-3 flex items-start gap-3">
        <div className="mt-0.5 shrink-0 flex items-center justify-center w-[26px] h-[26px] rounded-[2px] bg-[#0D0E10] border border-[#24262B]">
          <Icon className={cn('w-3.5 h-3.5', meta.iconClass)} aria-hidden="true" />
        </div>

        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex items-center gap-2 mb-0.5">
            <span
              className={cn(
                'font-mono text-[8.5px] uppercase tracking-[0.22em]',
                item.type === 'error' || item.type === 'security' || item.type === 'admin'
                  ? 'text-[#B51F32]'
                  : 'text-[#666A73]'
              )}
            >
              {item.type}
            </span>
          </div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#F2F1ED] leading-snug">
            {item.title}
          </p>
          {item.description && (
            <p className="mt-0.5 text-xs text-[#92949A] leading-relaxed break-words">
              {item.description}
            </p>
          )}
          {item.action && (
            <button
              type="button"
              onClick={() => {
                item.action?.onClick();
                onDismiss(item.id);
              }}
              className="mt-2.5 inline-flex items-center px-2.5 py-1 rounded-[2px] font-mono text-[10px] uppercase tracking-[0.12em] bg-[#F2F1ED] text-[#08090B] hover:bg-[#B51F32] hover:text-[#F2F1ED] transition-colors cursor-pointer"
            >
              {item.action.label}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="shrink-0 w-6 h-6 rounded-[2px] text-[#666A73] hover:text-[#F2F1ED] hover:bg-[#1B1D21] flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {item.duration > 0 && item.type !== 'loading' && (
        <div className="h-[1px] w-full bg-[#24262B] overflow-hidden">
          {!paused ? (
            <motion.div
              key={`${item.id}-${item.createdAt}-run`}
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: item.duration / 1000, ease: 'linear' }}
              className={cn('h-full w-full origin-left', meta.barClass)}
            />
          ) : (
            <div className={cn('h-full w-full opacity-40', meta.barClass)} />
          )}
        </div>
      )}
    </motion.div>
  );
}

interface TimerState {
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number;
}

export function ToastProvider({
  children,
  defaultPosition = 'bottom-right',
}: {
  children: ReactNode;
  defaultPosition?: ToastPosition;
}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [position, setPosition] = useState<ToastPosition>(defaultPosition);
  const toastsRef = useRef<ToastItem[]>([]);
  const timersRef = useRef<Map<string, TimerState>>(new Map());

  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }
    timersRef.current.delete(id);
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => {
        const next = prev.filter((t) => t.id !== id);
        toastsRef.current = next;
        return next;
      });
    },
    [clearTimer]
  );

  const scheduleDismiss = useCallback(
    (id: string, duration: number) => {
      clearTimer(id);
      if (duration > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, {
          timer,
          remainingMs: duration,
          startedAt: Date.now(),
        });
      }
    },
    [clearTimer, dismissToast]
  );

  const handlePauseChange = useCallback(
    (id: string, paused: boolean) => {
      const state = timersRef.current.get(id);
      if (!state) return;
      if (paused) {
        if (state.timer) {
          clearTimeout(state.timer);
          const elapsed = Date.now() - state.startedAt;
          timersRef.current.set(id, {
            timer: null,
            remainingMs: Math.max(900, state.remainingMs - elapsed),
            startedAt: Date.now(),
          });
        }
      } else if (!state.timer) {
        const remaining = Math.max(900, state.remainingMs);
        const timer = setTimeout(() => {
          dismissToast(id);
        }, remaining);
        timersRef.current.set(id, {
          timer,
          remainingMs: remaining,
          startedAt: Date.now(),
        });
      }
    },
    [dismissToast]
  );

  const toast = useCallback(
    (input: ToastInput): string => {
      const duration =
        input.duration !== undefined
          ? input.duration
          : input.type === 'loading'
            ? 0
            : input.type === 'copied'
              ? 2400
              : input.type === 'error'
                ? 4800
                : 3600;
      const now = Date.now();

      const effectiveDedupeKey =
        input.dedupeKey ||
        `auto:${input.type}:${input.title.trim().toLowerCase()}:${(input.description || '').trim().toLowerCase()}`;

      const existing = toastsRef.current.find(
        (t) =>
          (input.dedupeKey && t.dedupeKey === input.dedupeKey) ||
          (t.dedupeKey === effectiveDedupeKey && now - t.createdAt < 4000)
      );

      if (existing) {
        const updatedId = existing.id;
        setToasts((prev) => {
          const next = prev.map((t) =>
            t.id === updatedId
              ? { ...t, ...input, dedupeKey: effectiveDedupeKey, duration, createdAt: now }
              : t
          );
          toastsRef.current = next;
          return next;
        });
        scheduleDismiss(updatedId, duration);
        return updatedId;
      }

      const newId = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const nextItem: ToastItem = {
        ...input,
        dedupeKey: effectiveDedupeKey,
        id: newId,
        duration,
        createdAt: now,
      };

      setToasts((prev) => {
        const next = [nextItem, ...prev].slice(0, 4);
        const dropped = prev.slice(3);
        for (const old of dropped) {
          clearTimer(old.id);
        }
        toastsRef.current = next;
        return next;
      });

      scheduleDismiss(newId, duration);
      return newId;
    },
    [clearTimer, scheduleDismiss]
  );

  const updateToast = useCallback(
    (id: string, patch: Partial<ToastInput>) => {
      const nextDuration =
        patch.duration !== undefined
          ? patch.duration
          : patch.type && patch.type !== 'loading'
            ? patch.type === 'error'
              ? 4800
              : 3800
            : 0;
      const now = Date.now();

      setToasts((prev) => {
        const next = prev.map((t) =>
          t.id === id
            ? {
                ...t,
                ...patch,
                duration: patch.type === 'loading' ? 0 : nextDuration || t.duration,
                createdAt: now,
              }
            : t
        );
        toastsRef.current = next;
        return next;
      });

      if (patch.type !== 'loading') {
        scheduleDismiss(id, nextDuration);
      } else {
        clearTimer(id);
      }
    },
    [clearTimer, scheduleDismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const entry of timers.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast, updateToast, dismissToast, position, setPosition }}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className={cn(
          'pointer-events-none fixed z-[100] flex gap-2.5',
          POSITION_CONTAINER_CLASS[position]
        )}
      >
        <AnimatePresence mode="popLayout">
          {toasts.map((item) => (
            <ToastCard
              key={item.id}
              item={item}
              position={position}
              onDismiss={dismissToast}
              onPauseChange={handlePauseChange}
            />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
