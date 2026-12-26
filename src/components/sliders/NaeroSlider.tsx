import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroSliderMark } from '../../types/ui-system';

function clampAndStep(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, raw));
  const steps = Math.round((clamped - min) / step);
  const precision = (step.toString().split('.')[1] || '').length;
  return Number((min + steps * step).toFixed(precision));
}

function percentOf(val: number, min: number, max: number): number {
  if (max === min) return 0;
  return Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100));
}

interface MultiThumbEngineProps {
  values: number[];
  onChange: (next: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  marks?: NaeroSliderMark[];
  label?: string;
  formatValue?: (val: number, thumbIndex: number) => string;
  showTooltip?: boolean;
  disabled?: boolean;
  thumbLabels?: string[];
  className?: string;
}

function NaeroSliderCore({
  values,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  marks,
  label,
  formatValue = (v) => String(v),
  showTooltip = true,
  disabled = false,
  thumbLabels,
  className,
}: MultiThumbEngineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);
  const [trackHovered, setTrackHovered] = useState(false);
  const shouldReduce = useReducedMotion();

  const clientXToValue = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return min;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return clampAndStep(min + ratio * (max - min), min, max, step);
    },
    [max, min, step]
  );

  const findNearestThumb = useCallback(
    (targetVal: number) => {
      let nearestIdx = 0;
      let bestDist = Infinity;
      values.forEach((v, i) => {
        const d = Math.abs(v - targetVal);
        if (d < bestDist) {
          bestDist = d;
          nearestIdx = i;
        }
      });
      return nearestIdx;
    },
    [values]
  );

  const commitThumbValue = useCallback(
    (index: number, rawNext: number) => {
      const next = [...values];
      const lowerBound = index > 0 ? next[index - 1] : min;
      const upperBound = index < next.length - 1 ? next[index + 1] : max;
      const bounded = Math.min(
        upperBound,
        Math.max(lowerBound, clampAndStep(rawNext, min, max, step))
      );
      next[index] = bounded;
      onChange(next);
    },
    [max, min, onChange, step, values]
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const targetVal = clientXToValue(e.clientX);
    const nearestIdx = findNearestThumb(targetVal);
    setDraggingIdx(nearestIdx);
    commitThumbValue(nearestIdx, targetVal);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || draggingIdx === null) return;
    commitThumbValue(draggingIdx, clientXToValue(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx !== null) {
      setDraggingIdx(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleThumbKeyDown = (idx: number, e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const coarse = Math.max(step, (max - min) / 10);
    let handled = true;
    const current = values[idx];
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        commitThumbValue(idx, current + (e.shiftKey ? coarse : step));
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        commitThumbValue(idx, current - (e.shiftKey ? coarse : step));
        break;
      case 'PageUp':
        commitThumbValue(idx, current + coarse);
        break;
      case 'PageDown':
        commitThumbValue(idx, current - coarse);
        break;
      case 'Home':
        commitThumbValue(idx, min);
        break;
      case 'End':
        commitThumbValue(idx, max);
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  };

  const isSingle = values.length === 1;
  const fillLeft = isSingle ? 0 : percentOf(values[0], min, max);
  const fillRight = isSingle
    ? percentOf(values[0], min, max)
    : percentOf(values[values.length - 1], min, max);
  const isInteracting = draggingIdx !== null || hoveredIdx !== null || focusedIdx !== null || trackHovered;

  return (
    <div className={cn('w-full select-none', disabled && 'opacity-45 cursor-not-allowed', className)}>
      {(label || values.length > 0) && (
        <div className="flex items-center justify-between gap-2 mb-2.5">
          {label ? (
            <span className="text-xs font-medium text-[#D8D8D5]">{label}</span>
          ) : (
            <span />
          )}
          <span className="rounded-md bg-[#141518] border border-[#24262B] px-2 py-0.5 font-mono text-[11px] font-medium text-[#F2F1ED] tabular-nums">
            {values.map((v, i) => formatValue(v, i)).join(' – ')}
          </span>
        </div>
      )}

      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerEnter={() => setTrackHovered(true)}
        onPointerLeave={() => setTrackHovered(false)}
        className={cn(
          'relative h-8 flex items-center touch-none',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer'
        )}
      >
        <div
          className={cn(
            'relative w-full h-[3px] bg-[#24262B] transition-colors duration-200 overflow-hidden',
            isInteracting && !disabled ? 'bg-[#383B42]' : 'bg-[#24262B]'
          )}
        >
          <div
            style={{
              left: `${fillLeft}%`,
              width: `${Math.max(0, fillRight - fillLeft)}%`,
            }}
            className={cn(
              'absolute inset-y-0 bg-[#B51F32]',
              draggingIdx !== null
                ? 'transition-none bg-[#C92A3E]'
                : 'transition-[left,width,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              isInteracting && draggingIdx === null && 'bg-[#C92A3E]'
            )}
          />
        </div>

        {marks &&
          marks.map((mark) => {
            const leftPct = percentOf(mark.value, min, max);
            const inRange = leftPct >= fillLeft && leftPct <= fillRight;
            return (
              <span
                key={mark.value}
                aria-hidden="true"
                style={{ left: `${leftPct}%` }}
                className={cn(
                  'pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 rounded-full transition-colors duration-150',
                  inRange ? 'bg-[#08090B]/65' : 'bg-[#666A73]'
                )}
              />
            );
          })}

        {/* Thumbs */}
        {values.map((val, idx) => {
          const pct = percentOf(val, min, max);
          const isDragging = draggingIdx === idx;
          const isActive = isDragging || hoveredIdx === idx || focusedIdx === idx;
          return (
            <div
              key={idx}
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label={thumbLabels?.[idx] || label || `Value ${idx + 1}`}
              aria-valuemin={idx > 0 ? values[idx - 1] : min}
              aria-valuemax={idx < values.length - 1 ? values[idx + 1] : max}
              aria-valuenow={val}
              aria-disabled={disabled}
              style={{ left: `${pct}%` }}
              onPointerDown={(e) => {
                if (disabled) return;
                e.stopPropagation();
                setDraggingIdx(idx);
                trackRef.current?.setPointerCapture(e.pointerId);
              }}
              onPointerEnter={() => setHoveredIdx(idx)}
              onPointerLeave={() => setHoveredIdx(null)}
              onFocus={() => setFocusedIdx(idx)}
              onBlur={() => setFocusedIdx((prev) => (prev === idx ? null : prev))}
              onKeyDown={(e) => handleThumbKeyDown(idx, e)}
              className={cn(
                'naero-ui-focus absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full bg-[#F2F1ED] border-2 border-[#08090B] flex items-center justify-center',
                draggingIdx !== null
                  ? 'transition-transform duration-100'
                  : 'transition-[left,transform,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                !disabled && 'hover:scale-110 hover:ring-4 hover:ring-[rgba(163,171,184,0.18)]',
                isDragging
                  ? 'scale-115 ring-[5px] ring-[rgba(163,171,184,0.24)] shadow-[0_4px_12px_rgba(0,0,0,0.65)]'
                  : 'shadow-[0_2px_8px_rgba(0,0,0,0.55)]'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'w-1.5 h-1.5 rounded-full bg-[#08090B] transition-transform duration-150',
                  isDragging ? 'scale-110' : 'scale-100'
                )}
              />

              <AnimatePresence>
                {showTooltip && isActive && (
                  <motion.div
                    initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 3, scale: 0.92 }}
                    transition={{ duration: 0.14, ease: NAERO_TOKENS.ease }}
                    className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 rounded-[2px] border border-[#383B42] bg-[#141518] px-2 py-0.5 font-mono text-[10px] font-medium text-[#F2F1ED] whitespace-nowrap shadow-[0_10px_24px_rgba(0,0,0,0.65)] tabular-nums"
                  >
                    {formatValue(val, idx)}
                    <span
                      aria-hidden="true"
                      className="absolute left-1/2 -translate-x-1/2 top-full -mt-1 w-2 h-2 rotate-45 bg-[#141518] border-r border-b border-[#383B42]"
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Clickable Mark Labels */}
      {marks && marks.some((m) => m.label) && (
        <div className="relative h-4 mt-0.5">
          {marks.map((mark) =>
            mark.label ? (
              <button
                key={mark.value}
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  const idx = findNearestThumb(mark.value);
                  commitThumbValue(idx, mark.value);
                }}
                style={{ left: `${percentOf(mark.value, min, max)}%` }}
                className={cn(
                  'absolute -translate-x-1/2 font-mono text-[10px] tabular-nums transition-colors',
                  disabled
                    ? 'text-[#666A73] cursor-not-allowed'
                    : 'text-[#666A73] hover:text-[#F2F1ED] cursor-pointer'
                )}
              >
                {mark.label}
              </button>
            ) : null
          )}
        </div>
      )}
    </div>
  );
}

export interface StandardSliderProps {
  value?: number;
  defaultValue?: number;
  onChange?: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  marks?: NaeroSliderMark[];
  label?: string;
  unit?: string;
  disabled?: boolean;
  showTooltip?: boolean;
  className?: string;
}

export function StandardSlider({
  value,
  defaultValue = 50,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  marks,
  label,
  unit = '',
  disabled = false,
  showTooltip = true,
  className,
}: StandardSliderProps) {
  const [internal, setInternal] = useState(defaultValue);
  const current = value !== undefined ? value : internal;

  return (
    <NaeroSliderCore
      values={[current]}
      onChange={([next]) => {
        if (value === undefined) setInternal(next);
        onChange?.(next);
      }}
      min={min}
      max={max}
      step={step}
      marks={marks}
      label={label}
      formatValue={(v) => `${v}${unit}`}
      showTooltip={showTooltip}
      disabled={disabled}
      className={className}
    />
  );
}

export interface RangeSliderProps {
  value?: [number, number];
  defaultValue?: [number, number];
  onChange?: (val: [number, number]) => void;
  min?: number;
  max?: number;
  step?: number;
  marks?: NaeroSliderMark[];
  label?: string;
  unit?: string;
  disabled?: boolean;
  className?: string;
}

export function RangeSlider({
  value,
  defaultValue = [20, 80],
  onChange,
  min = 0,
  max = 100,
  step = 1,
  marks,
  label,
  unit = '',
  disabled = false,
  className,
}: RangeSliderProps) {
  const [internal, setInternal] = useState<[number, number]>(defaultValue);
  const current = value ?? internal;

  return (
    <NaeroSliderCore
      values={current}
      onChange={(next) => {
        const tuple: [number, number] = [next[0], next[1]];
        if (value === undefined) setInternal(tuple);
        onChange?.(tuple);
      }}
      min={min}
      max={max}
      step={step}
      marks={marks}
      label={label}
      thumbLabels={['Minimum value', 'Maximum value']}
      formatValue={(v) => `${v}${unit}`}
      disabled={disabled}
      className={className}
    />
  );
}

export interface VolumeSliderProps {
  value?: number;
  defaultValue?: number;
  onChange?: (val: number) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function VolumeSlider({
  value,
  defaultValue = 65,
  onChange,
  label = 'Audio Gain',
  disabled = false,
  className,
}: VolumeSliderProps) {
  const [internal, setInternal] = useState(defaultValue);
  const [lastNonZero, setLastNonZero] = useState(defaultValue || 65);
  const shouldReduce = useReducedMotion();
  const current = value !== undefined ? value : internal;

  const setVal = (next: number) => {
    if (next > 0) setLastNonZero(next);
    if (value === undefined) setInternal(next);
    onChange?.(next);
  };

  const toggleMute = () => {
    if (disabled) return;
    setVal(current === 0 ? lastNonZero : 0);
  };

  return (
    <div className={cn('w-full', className)}>
      <div className="flex items-center gap-3">
        <motion.button
          type="button"
          onClick={toggleMute}
          disabled={disabled}
          whileTap={shouldReduce || disabled ? undefined : { scale: 0.92 }}
          aria-label={current === 0 ? 'Unmute' : 'Mute'}
          className={cn(
            'naero-ui-control naero-ui-focus w-9 h-9 rounded-[10px] border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-45',
            current === 0
              ? 'border-[#24262B] bg-[#141518] text-[#666A73] hover:text-[#F2F1ED]'
              : 'border-[#24262B] bg-[#141518] hover:bg-[#24262B] text-[#F2F1ED]'
          )}
        >
          {current === 0 ? (
            <VolumeX className="w-4 h-4 text-[#666A73]" />
          ) : current < 50 ? (
            <Volume1 className="w-4 h-4 text-[#F2F1ED]" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#F2F1ED]" />
          )}
        </motion.button>
        <div className="flex-1">
          <NaeroSliderCore
            values={[current]}
            onChange={([next]) => setVal(next)}
            min={0}
            max={100}
            step={1}
            label={label}
            formatValue={(v) => `${v}%`}
            disabled={disabled}
          />
        </div>
      </div>
    </div>
  );
}

export function PercentageSlider({
  value,
  defaultValue = 75,
  onChange,
  label = 'Quality / Ratio',
  disabled = false,
  className,
}: Omit<StandardSliderProps, 'min' | 'max' | 'unit'>) {
  return (
    <StandardSlider
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      min={0}
      max={100}
      step={1}
      unit="%"
      label={label}
      marks={[
        { value: 0, label: '0%' },
        { value: 25, label: '25%' },
        { value: 50, label: '50%' },
        { value: 75, label: '75%' },
        { value: 100, label: '100%' },
      ]}
      disabled={disabled}
      className={className}
    />
  );
}

export interface MultiValueSliderProps {
  values?: number[];
  defaultValues?: number[];
  onChange?: (vals: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  thumbLabels?: string[];
  unit?: string;
  disabled?: boolean;
  className?: string;
}

export function MultiValueSlider({
  values,
  defaultValues = [15, 50, 85],
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  thumbLabels = ['Low', 'Mid', 'High'],
  unit = '',
  disabled = false,
  className,
}: MultiValueSliderProps) {
  const [internal, setInternal] = useState<number[]>(defaultValues);
  const current = values ?? internal;

  return (
    <NaeroSliderCore
      values={current}
      onChange={(next) => {
        if (values === undefined) setInternal(next);
        onChange?.(next);
      }}
      min={min}
      max={max}
      step={step}
      marks={[
        { value: min, label: `${min}${unit}` },
        { value: Math.round((min + max) / 2), label: `${Math.round((min + max) / 2)}${unit}` },
        { value: max, label: `${max}${unit}` },
      ]}
      label={label}
      thumbLabels={thumbLabels}
      formatValue={(v, idx) => `${thumbLabels[idx] || `#${idx + 1}`}: ${v}${unit}`}
      disabled={disabled}
      className={className}
    />
  );
}
