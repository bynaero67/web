import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  Loader2,
  Minus,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  hexToHsl,
  hexToRgb,
  hexToRgba,
  hslToHex,
  NAERO_SWATCHES,
  rgbToHex,
  SEASONAL_SWATCHES,
  type CustomSliderStyle,
  type CustomToggleStyle,
} from '../../lib/profileCustomization';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { Switch } from '../ui/Switch';

function roundToStep(val: number, step: number): number {
  const decimals = (step.toString().split('.')[1] || '').length;
  return Number((Math.round(val / step) * step).toFixed(decimals));
}

/* -------------------------------------------------------------------------- */
/*  CustomSlider — 7 unique designs + floating tooltip while dragging         */
/* -------------------------------------------------------------------------- */
interface CustomSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  accentColor?: string;
  secondaryColor?: string;
  styleVariant?: CustomSliderStyle;
  showNumericInput?: boolean;
  onChange: (value: number) => void;
}

export function CustomSlider({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  accentColor = '#D8D8D5',
  secondaryColor = '#383B42',
  styleVariant = 'phantom',
  showNumericInput = true,
  onChange,
}: CustomSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [inputDraft, setInputDraft] = useState(String(value));
  const [editingInput, setEditingInput] = useState(false);

  const clamped = Math.min(max, Math.max(min, value));
  const pct = max === min ? 0 : ((clamped - min) / (max - min)) * 100;

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const next = roundToStep(min + ratio * (max - min), step);
      onChange(Math.min(max, Math.max(min, next)));
    },
    [max, min, onChange, step]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => setDragging(false);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const bigStep = step * 10;
    let next = clamped;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = clamped + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = clamped - step;
    else if (e.key === 'PageUp') next = clamped + bigStep;
    else if (e.key === 'PageDown') next = clamped - bigStep;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    else return;
    e.preventDefault();
    onChange(Math.min(max, Math.max(min, roundToStep(next, step))));
  };

  const railClass = cn(
    'relative w-full overflow-hidden',
    styleVariant === 'pixel'
      ? 'h-2.5 rounded-none bg-[#18191E] border border-[#383B42]'
      : styleVariant === 'compact'
        ? 'h-1 rounded-full bg-[#24262B]'
        : styleVariant === 'glass'
          ? 'h-2 rounded-full bg-white/10 border border-white/15 backdrop-blur-md'
          : styleVariant === 'minimal'
            ? 'h-1.5 rounded-full bg-[#24262B]'
            : 'h-2 rounded-full bg-[#08090B] border border-[#24262B] shadow-inner'
  );

  const fillBackground =
    styleVariant === 'gradient'
      ? `linear-gradient(90deg, ${secondaryColor}, ${accentColor})`
      : styleVariant === 'glass'
        ? `linear-gradient(90deg, rgba(255,255,255,0.45), ${hexToRgba(accentColor, 0.85)})`
        : styleVariant === 'neon'
          ? accentColor
          : `linear-gradient(90deg, ${hexToRgba(accentColor, 0.65)}, ${accentColor})`;

  const fillGlow =
    styleVariant === 'neon'
      ? `0 0 12px ${hexToRgba(accentColor, dragging ? 0.85 : 0.55)}`
      : dragging || hovering
        ? `0 0 10px ${hexToRgba(accentColor, 0.45)}`
        : 'none';

  const thumbSize = styleVariant === 'compact' ? (dragging ? 14 : 12) : dragging ? 20 : hovering ? 18 : 16;

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#D8D8D5] truncate">{label}</span>
        {showNumericInput ? (
          <div className="inline-flex items-center rounded-lg bg-[#08090B] border border-[#24262B] focus-within:border-[#D8D8D5] transition-colors shrink-0">
            <input
              type="text"
              inputMode="decimal"
              aria-label={`${label} value`}
              value={editingInput ? inputDraft : String(clamped)}
              onFocus={() => {
                setEditingInput(true);
                setInputDraft(String(clamped));
              }}
              onBlur={() => {
                setEditingInput(false);
                const parsed = Number(inputDraft);
                if (Number.isFinite(parsed)) {
                  onChange(Math.min(max, Math.max(min, roundToStep(parsed, step))));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              onChange={(e) => setInputDraft(e.target.value)}
              className="w-11 bg-transparent px-1.5 py-0.5 text-right font-mono text-[11px] text-[#F2F1ED] tabular-nums focus:outline-none"
            />
            {suffix && <span className="pr-1.5 font-mono text-[10px] text-[#666A73]">{suffix}</span>}
          </div>
        ) : (
          <span className="font-mono text-[11px] text-[#666A73] tabular-nums">
            {clamped}
            {suffix}
          </span>
        )}
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerEnter={() => setHovering(true)}
        onPointerLeave={() => setHovering(false)}
        onKeyDown={handleKeyDown}
        className="relative h-8 flex items-center cursor-pointer touch-none group focus:outline-none"
      >
        <div className={railClass}>
          <div
            className="absolute inset-y-0 left-0 transition-[box-shadow] duration-150"
            style={{
              width: `${pct}%`,
              borderRadius: styleVariant === 'pixel' ? '0px' : '9999px',
              background: fillBackground,
              boxShadow: fillGlow,
            }}
          />
        </div>

        {/* Floating Value Tooltip while dragging */}
        <AnimatePresence>
          {dragging && (
            <motion.div
              initial={{ opacity: 0, y: 4, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.9 }}
              transition={{ duration: 0.12 }}
              className="pointer-events-none absolute -top-6 -translate-x-1/2 z-30 rounded-md bg-[#08090B] border border-[#666A73] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F2F1ED] shadow-lg whitespace-nowrap tabular-nums"
              style={{ left: `${pct}%` }}
            >
              {clamped}
              {suffix}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Custom Thumb */}
        <div
          className={cn(
            'absolute top-1/2 -translate-y-1/2 -translate-x-1/2 border-2 transition-transform duration-150 group-focus-visible:ring-2 group-focus-visible:ring-[#D8D8D5]',
            styleVariant === 'pixel' ? 'rounded-none' : 'rounded-full'
          )}
          style={{
            left: `${pct}%`,
            width: thumbSize,
            height: thumbSize,
            backgroundColor: styleVariant === 'glass' ? 'rgba(255,255,255,0.92)' : '#F2F1ED',
            borderColor: styleVariant === 'minimal' ? '#D8D8D5' : accentColor,
            boxShadow:
              styleVariant === 'neon' || dragging
                ? `0 0 0 4px ${hexToRgba(accentColor, 0.24)}, 0 4px 14px rgba(0,0,0,0.65)`
                : '0 2px 8px rgba(0,0,0,0.6)',
          }}
        >
          {styleVariant !== 'minimal' && styleVariant !== 'compact' && (
            <span
              className={cn(
                'absolute inset-[3px]',
                styleVariant === 'pixel' ? 'rounded-none' : 'rounded-full'
              )}
              style={{ backgroundColor: dragging ? accentColor : '#141518' }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  CustomToggle — 7 unique designs + legacy alias support                    */
/* -------------------------------------------------------------------------- */
interface CustomToggleProps {
  label: string;
  description?: string;
  checked: boolean;
  styleVariant?: CustomToggleStyle;
  accentColor?: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function CustomToggle({
  label,
  description,
  checked,
  styleVariant,
  accentColor = '#D8D8D5',
  disabled = false,
  onChange,
}: CustomToggleProps) {
  if (!styleVariant) {
    return (
      <Switch
        label={label}
        description={description}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        className="w-full min-h-[44px] rounded-xl bg-[#08090B]/80 border-[#24262B] px-3 py-2"
      />
    );
  }

  const variant =
    styleVariant === 'pill'
      ? 'minimal'
      : styleVariant === 'circle'
        ? 'phantom'
        : styleVariant === 'segmented'
          ? 'futuristic'
          : styleVariant;

  const renderSwitch = () => {
    if (variant === 'futuristic') {
      return (
        <span className="inline-flex rounded-lg border border-[#383B42] bg-[#08090B] p-0.5 shrink-0">
          <span
            className={cn(
              'px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all duration-150',
              !checked ? 'bg-[#24262B] text-[#F2F1ED]' : 'text-[#666A73]'
            )}
          >
            OFF
          </span>
          <span
            className="px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all duration-150"
            style={{
              backgroundColor: checked ? accentColor : 'transparent',
              color: checked ? '#08090B' : '#666A73',
              boxShadow: checked ? `0 0 10px ${hexToRgba(accentColor, 0.4)}` : 'none',
            }}
          >
            ON
          </span>
        </span>
      );
    }

    if (variant === 'pixel') {
      return (
        <span
          className="relative inline-flex h-6 w-11 shrink-0 border-2 p-[2px] transition-colors duration-150"
          style={{
            borderColor: checked ? accentColor : '#383B42',
            backgroundColor: checked ? hexToRgba(accentColor, 0.2) : '#18191E',
            boxShadow: checked ? `2px 2px 0 ${hexToRgba(accentColor, 0.45)}` : 'none',
          }}
        >
          <span
            className="block h-full w-4 transition-transform duration-150"
            style={{
              backgroundColor: checked ? accentColor : '#666A73',
              transform: checked ? 'translateX(19px)' : 'translateX(0px)',
            }}
          />
        </span>
      );
    }

    if (variant === 'neon') {
      return (
        <span
          className="relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-all duration-200"
          style={{
            borderColor: checked ? accentColor : '#383B42',
            backgroundColor: checked ? hexToRgba(accentColor, 0.22) : '#14151B',
            boxShadow: checked
              ? `0 0 14px ${hexToRgba(accentColor, 0.58)}, inset 0 0 8px ${hexToRgba(accentColor, 0.25)}`
              : 'none',
          }}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className="block h-4 w-4 rounded-full my-auto"
            style={{
              marginLeft: checked ? 23 : 3,
              backgroundColor: checked ? '#FFFFFF' : '#666A73',
              boxShadow: checked ? `0 0 10px ${accentColor}` : 'none',
            }}
          />
        </span>
      );
    }

    if (variant === 'glass') {
      return (
        <span
          className="relative inline-flex h-6 w-11 shrink-0 rounded-full border backdrop-blur-md transition-all duration-200"
          style={{
            borderColor: checked ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)',
            background: checked
              ? `linear-gradient(135deg, ${hexToRgba(accentColor, 0.58)}, rgba(255,255,255,0.18))`
              : 'rgba(255,255,255,0.06)',
          }}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 460, damping: 30 }}
            className="block h-4 w-4 rounded-full my-auto bg-white/95 shadow-sm"
            style={{ marginLeft: checked ? 23 : 3 }}
          />
        </span>
      );
    }

    if (variant === 'compact') {
      return (
        <span
          className="relative inline-flex h-4 w-8 shrink-0 rounded-full border transition-colors duration-150"
          style={{
            borderColor: checked ? accentColor : '#383B42',
            backgroundColor: checked ? accentColor : '#24262B',
          }}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 560, damping: 34 }}
            className="block h-2.5 w-2.5 rounded-full my-auto"
            style={{
              marginLeft: checked ? 17 : 2,
              backgroundColor: checked ? '#08090B' : '#D8D8D5',
            }}
          />
        </span>
      );
    }

    if (variant === 'minimal') {
      return (
        <span
          className="relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-all duration-200"
          style={{
            borderColor: checked ? accentColor : '#383B42',
            backgroundColor: checked ? accentColor : '#24262B',
          }}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
            className="block h-4 w-4 rounded-full my-auto shadow-sm"
            style={{
              marginLeft: checked ? 23 : 3,
              backgroundColor: checked ? '#08090B' : '#D8D8D5',
            }}
          />
        </span>
      );
    }

    // Default: Phantom toggle
    return (
      <span
        className="relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors duration-200"
        style={{
          borderColor: checked ? accentColor : '#383B42',
          backgroundColor: '#08090B',
          boxShadow: checked ? `inset 0 0 10px ${hexToRgba(accentColor, 0.25)}` : 'inset 0 2px 4px rgba(0,0,0,0.6)',
        }}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 480, damping: 30 }}
          className="flex items-center justify-center h-5 w-5 rounded-full my-auto shadow-md"
          style={{
            marginLeft: checked ? 20 : 1,
            backgroundColor: checked ? accentColor : '#383B42',
          }}
        >
          {checked && <Check className="w-3 h-3 text-[#08090B]" />}
        </motion.span>
      </span>
    );
  };

  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-checked={checked}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'w-full min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#08090B]/80 border border-[#24262B] hover:border-[#383B42] active:scale-[0.99] px-3 py-2 text-left transition-all duration-150 focus:outline-none focus-visible:border-[#D8D8D5]',
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      )}
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#F2F1ED]">{label}</p>
        {description && <p className="text-[11px] text-[#666A73] mt-0.5 leading-snug">{description}</p>}
      </div>
      {renderSwitch()}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  CustomSelect — smooth fade/slide/scale, searchable, keyboard-navigable    */
/* -------------------------------------------------------------------------- */
export interface SelectOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  group?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface CustomSelectProps<T extends string> {
  label: string;
  value: T;
  options: SelectOption<T>[];
  searchable?: boolean;
  clearable?: boolean;
  onClear?: () => void;
  onChange: (value: T) => void;
}

export function CustomSelect<T extends string>({
  label,
  value,
  options,
  searchable = false,
  clearable = false,
  onClear,
  onChange,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
    openUp: boolean;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.description?.toLowerCase().includes(q) ||
        o.group?.toLowerCase().includes(q)
    );
  }, [options, query]);

  const updateMenuPos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const searchExtra = searchable ? 48 : 0;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(110, Math.min(224, (openUp ? spaceAbove : spaceBelow) - searchExtra));
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    setMenuPos(
      openUp
        ? { bottom: window.innerHeight - rect.top + gap, left, width, maxHeight, openUp: true }
        : { top: rect.bottom + gap, left, width, maxHeight, openUp: false }
    );
  }, [searchable]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPos();
    const onResize = () => updateMenuPos();
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      updateMenuPos();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updateMenuPos, filtered.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const idx = filtered.findIndex((o) => o.value === value);
    setHighlightIndex(idx >= 0 ? idx : 0);
    if (searchable) setTimeout(() => searchRef.current?.focus(), 40);

    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, searchable]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleListKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        updateMenuPos();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightIndex];
      if (target && !target.disabled) {
        onChange(target.value);
        setOpen(false);
      }
    }
  };

  const menuStyle: CSSProperties | undefined = menuPos
    ? {
        position: 'fixed',
        top: menuPos.top,
        bottom: menuPos.bottom,
        left: menuPos.left,
        width: menuPos.width,
        zIndex: 9999,
      }
    : undefined;

  const menuPortal = (
    <AnimatePresence>
      {open && menuPos && (
        <motion.div
          ref={menuRef}
          role="listbox"
          onKeyDown={handleListKeyDown}
          style={menuStyle}
          initial={{ opacity: 0, y: menuPos.openUp ? 6 : -6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: menuPos.openUp ? 4 : -4, scale: 0.97 }}
          transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
          className={cn(
            'rounded-xl bg-[#141518]/98 backdrop-blur-2xl border border-[#383B42] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.94)] overflow-hidden',
            menuPos.openUp ? 'origin-bottom' : 'origin-top'
          )}
        >
          {searchable && (
            <div className="p-2 border-b border-[#24262B]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#666A73] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIndex(0);
                  }}
                  placeholder="Search..."
                  className="w-full h-8 rounded-lg bg-[#08090B] border border-[#24262B] pl-8 pr-2.5 text-xs text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#D8D8D5]"
                />
              </div>
            </div>
          )}

          <div style={{ maxHeight: menuPos.maxHeight }} className="p-1 overflow-y-auto">
            {filtered.map((opt, idx) => {
              const active = opt.value === value;
              const highlighted = idx === highlightIndex;
              return (
                <motion.button
                  key={opt.value}
                  type="button"
                  role="option"
                  disabled={opt.disabled}
                  aria-selected={active}
                  initial={{ opacity: 0, y: -2 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, delay: Math.min(idx * 0.018, 0.14) }}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors',
                    opt.disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : 'cursor-pointer',
                    active
                      ? 'bg-[#24262B] text-[#F2F1ED]'
                      : highlighted
                        ? 'bg-[#24262B]/65 text-[#F2F1ED]'
                        : 'text-[#D8D8D5]'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {opt.icon}
                    <div className="min-w-0">
                      <p className="truncate font-medium">{opt.label}</p>
                      {opt.description && <p className="text-[10.5px] text-[#666A73] truncate">{opt.description}</p>}
                    </div>
                  </div>
                  {active && (
                    <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ duration: 0.15 }}>
                      <Check className="w-3.5 h-3.5 text-[#D8D8D5] shrink-0" />
                    </motion.span>
                  )}
                </motion.button>
              );
            })}
            {filtered.length === 0 && (
              <p className="text-center text-xs text-[#666A73] py-4">No matching options.</p>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={rootRef} className="relative space-y-1.5" onKeyDown={handleListKeyDown}>
      <span className="text-xs font-medium text-[#D8D8D5] block">{label}</span>
      <div className="flex items-center gap-1.5">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => {
            if (!open) updateMenuPos();
            setOpen((v) => !v);
          }}
          className={cn(
            'flex-1 h-10 rounded-xl bg-[#08090B] border px-3 flex items-center justify-between gap-2 text-xs text-[#F2F1ED] transition-all duration-150 cursor-pointer',
            open ? 'border-[#D8D8D5] shadow-[0_0_0_3px_rgba(163,171,184,0.12)]' : 'border-[#24262B] hover:border-[#666A73]'
          )}
        >
          <span className="flex items-center gap-2 min-w-0">
            {selected?.icon}
            <span className="truncate">{selected?.label}</span>
          </span>
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 text-[#666A73] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0',
              open && 'rotate-180 text-[#F2F1ED]'
            )}
          />
        </button>
        {clearable && onClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label={`Clear ${label}`}
            className="w-10 h-10 rounded-xl bg-[#08090B] border border-[#24262B] hover:border-[#666A73] text-[#666A73] hover:text-[#F2F1ED] flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {typeof document !== 'undefined' ? createPortal(menuPortal, document.body) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  CustomNumberInput — stepper                                               */
/* -------------------------------------------------------------------------- */
export function CustomNumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-[#08090B]/80 border border-[#24262B] px-3 py-2">
      <span className="text-xs font-medium text-[#D8D8D5]">{label}</span>
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, roundToStep(value - step, step)))}
          disabled={value <= min}
          className="w-7 h-7 rounded-lg bg-[#24262B] hover:bg-[#24262B] disabled:opacity-40 text-[#F2F1ED] flex items-center justify-center cursor-pointer transition-colors"
          aria-label={`Decrease ${label}`}
        >
          <Minus className="w-3 h-3" />
        </button>
        <span className="min-w-[44px] text-center font-mono text-xs text-[#F2F1ED] tabular-nums">
          {value}
          {suffix}
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, roundToStep(value + step, step)))}
          disabled={value >= max}
          className="w-7 h-7 rounded-lg bg-[#24262B] hover:bg-[#24262B] disabled:opacity-40 text-[#F2F1ED] flex items-center justify-center cursor-pointer transition-colors"
          aria-label={`Increase ${label}`}
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  CustomColorPicker — HEX / RGB / HSL + Hue Wheel Bar + Saved Colors        */
/* -------------------------------------------------------------------------- */
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

interface CustomColorPickerProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  showSeasonalSwatches?: boolean;
  savedColors?: string[];
  onSaveColor?: (hex: string) => void;
}

export function CustomColorPicker({
  label,
  value,
  onChange,
  showSeasonalSwatches = false,
  savedColors = [],
  onSaveColor,
}: CustomColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'hex' | 'rgb' | 'hsl'>('hex');
  const [draftHex, setDraftHex] = useState(value);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftHex(value);
  }, [value]);

  const updatePopoverPos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const width = Math.min(256, window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin));
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;
    setPopoverPos(
      openUp
        ? { bottom: window.innerHeight - rect.top + gap, left, width, openUp: true }
        : { top: rect.bottom + gap, left, width, openUp: false }
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePopoverPos();
    const onResize = () => updatePopoverPos();
    const onScroll = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) return;
      updatePopoverPos();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePopoverPos]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const rgb = hexToRgb(value);
  const hsl = hexToHsl(value);
  const swatches = showSeasonalSwatches ? SEASONAL_SWATCHES : NAERO_SWATCHES;

  const popoverStyle: CSSProperties | undefined = popoverPos
    ? {
        position: 'fixed',
        top: popoverPos.top,
        bottom: popoverPos.bottom,
        left: popoverPos.left,
        width: popoverPos.width,
        zIndex: 9999,
      }
    : undefined;

  const popoverPortal = (
    <AnimatePresence>
      {open && popoverPos && (
        <motion.div
          ref={popoverRef}
          style={popoverStyle}
          initial={{ opacity: 0, y: popoverPos.openUp ? 4 : -4, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: popoverPos.openUp ? 3 : -3, scale: 0.97 }}
          transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
          className={cn(
            'rounded-2xl bg-[#141518]/98 backdrop-blur-2xl border border-[#383B42] p-3.5 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.95)] space-y-3',
            popoverPos.openUp ? 'origin-bottom' : 'origin-top'
          )}
        >
          {/* Spectrum + Mode tabs */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-[#08090B] border border-[#24262B] p-0.5">
              {(['hex', 'rgb', 'hsl'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase cursor-pointer transition-colors',
                    mode === m ? 'bg-[#24262B] text-[#F2F1ED]' : 'text-[#666A73] hover:text-[#D8D8D5]'
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
            {onSaveColor && (
              <button
                type="button"
                onClick={() => onSaveColor(value)}
                className="inline-flex items-center gap-1 text-[10.5px] text-[#D8D8D5] hover:text-white cursor-pointer"
                title="Save color"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save
              </button>
            )}
          </div>

          {/* Hue bar */}
          <div className="space-y-1">
            <div
              className="relative h-3 w-full rounded-full cursor-pointer border border-white/10"
              style={{
                background: 'linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
              }}
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                onChange(hslToHex(ratio * 360, Math.max(40, hsl.s), Math.min(72, Math.max(35, hsl.l))));
              }}
            >
              <span
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-md pointer-events-none"
                style={{ left: `${(hsl.h / 360) * 100}%`, backgroundColor: value }}
              />
            </div>
          </div>

          {/* Mode Inputs */}
          {mode === 'hex' && (
            <div className="flex items-center gap-2">
              <label className="relative w-8 h-8 rounded-lg border border-[#383B42] overflow-hidden cursor-pointer shrink-0">
                <input
                  type="color"
                  value={HEX_RE.test(value) ? value : '#141518'}
                  onChange={(e) => onChange(e.target.value.toUpperCase())}
                  className="absolute -inset-2 w-12 h-12 cursor-pointer"
                  aria-label={`Color wheel for ${label}`}
                />
              </label>
              <input
                type="text"
                maxLength={7}
                value={draftHex}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setDraftHex(val);
                  if (HEX_RE.test(val.trim())) onChange(val.trim());
                }}
                onBlur={() => {
                  if (HEX_RE.test(draftHex.trim())) onChange(draftHex.trim().toUpperCase());
                  else setDraftHex(value);
                }}
                className="flex-1 h-8 rounded-lg bg-[#08090B] border border-[#24262B] px-2 font-mono text-xs text-[#F2F1ED] focus:outline-none focus:border-[#D8D8D5]"
              />
            </div>
          )}

          {mode === 'rgb' && (
            <div className="grid grid-cols-3 gap-1.5">
              {(['r', 'g', 'b'] as const).map((ch) => (
                <label key={ch} className="space-y-0.5">
                  <span className="text-[9.5px] uppercase text-[#666A73] font-mono block text-center">{ch}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={rgb[ch]}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) {
                        const next = { ...rgb, [ch]: Math.min(255, Math.max(0, n)) };
                        onChange(rgbToHex(next.r, next.g, next.b));
                      }
                    }}
                    className="w-full h-7 rounded-md bg-[#08090B] border border-[#24262B] text-center font-mono text-[11px] text-[#F2F1ED] focus:outline-none focus:border-[#D8D8D5]"
                  />
                </label>
              ))}
            </div>
          )}

          {mode === 'hsl' && (
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { k: 'h', max: 360 },
                { k: 's', max: 100 },
                { k: 'l', max: 100 },
              ] as const).map(({ k, max }) => (
                <label key={k} className="space-y-0.5">
                  <span className="text-[9.5px] uppercase text-[#666A73] font-mono block text-center">{k}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={hsl[k]}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) {
                        const next = { ...hsl, [k]: Math.min(max, Math.max(0, n)) };
                        onChange(hslToHex(next.h, next.s, next.l));
                      }
                    }}
                    className="w-full h-7 rounded-md bg-[#08090B] border border-[#24262B] text-center font-mono text-[11px] text-[#F2F1ED] focus:outline-none focus:border-[#D8D8D5]"
                  />
                </label>
              ))}
            </div>
          )}

          {/* Swatches */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-6 gap-1.5">
              {swatches.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChange(hex)}
                  aria-label={`Color ${hex}`}
                  className={cn(
                    'w-6 h-6 rounded-md border transition-transform hover:scale-110 cursor-pointer',
                    value.toUpperCase() === hex ? 'border-white scale-110' : 'border-[#383B42]'
                  )}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            {savedColors.length > 0 && (
              <div className="pt-1.5 border-t border-[#24262B]">
                <span className="text-[10px] text-[#666A73] block mb-1">Saved</span>
                <div className="flex flex-wrap gap-1.5">
                  {savedColors.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChange(hex)}
                      className="w-5 h-5 rounded-sm border border-[#383B42] hover:scale-110 transition-transform cursor-pointer"
                      style={{ backgroundColor: hex }}
                      aria-label={`Saved color ${hex}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={rootRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#D8D8D5] truncate">{label}</span>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            if (!open) updatePopoverPos();
            setOpen((v) => !v);
          }}
          className={cn(
            'inline-flex items-center gap-2 h-8 rounded-lg bg-[#08090B] border px-2 transition-all cursor-pointer shrink-0',
            open ? 'border-[#D8D8D5]' : 'border-[#24262B] hover:border-[#666A73]'
          )}
        >
          <span className="w-4 h-4 rounded-sm border border-white/20" style={{ backgroundColor: value }} />
          <span className="font-mono text-[11px] text-[#F2F1ED]">{value}</span>
        </button>
      </div>

      {typeof document !== 'undefined' ? createPortal(popoverPortal, document.body) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  CustomUploadButton & CustomTooltip                                        */
/* -------------------------------------------------------------------------- */
export function CustomUploadButton({
  label,
  loading = false,
  onClick,
}: {
  label: string;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={loading}
      onClick={onClick}
      className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-xl bg-[#24262B] hover:bg-[#24262B] active:scale-[0.98] border border-[#383B42] hover:border-[#D8D8D5]/70 text-xs font-medium text-[#F2F1ED] transition-all duration-150 cursor-pointer disabled:opacity-50"
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D8D8D5]" /> : <Upload className="w-3.5 h-3.5 text-[#D8D8D5]" />}
      <span>{loading ? 'Uploading...' : label}</span>
    </button>
  );
}

export function CustomTooltip({ text, children }: { text: string; children: ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
      onFocus={() => setShow(true)}
      onBlur={() => setShow(false)}
    >
      {children}
      <AnimatePresence>
        {show && (
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, y: 3, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.96 }}
            transition={{ duration: 0.13 }}
            className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 whitespace-nowrap rounded-lg bg-[#08090B] border border-[#383B42] px-2 py-1 text-[10.5px] font-medium text-[#F2F1ED] shadow-lg"
          >
            {text}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
