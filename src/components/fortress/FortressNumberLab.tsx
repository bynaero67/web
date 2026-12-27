import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Code2,
  Copy,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import { cn } from '../../lib/designSystem';
import {
  BlurRollNumber,
  type BlurRollDirection,
  type BlurRollStyle,
} from '../ui/BlurRollNumber';
import { Button } from '../ui/Button';
import { StandardSlider } from '../sliders';
import { NaeroToggle } from '../toggles';

type FormatPresetId = 'integer' | 'currency' | 'percent' | 'latency' | 'compact';

interface FormatPreset {
  id: FormatPresetId;
  label: string;
  sampleValue: number;
  prefix: string;
  suffix: string;
  decimals: number;
  compact: boolean;
  stepSmall: number;
  stepMed: number;
  stepLarge: number;
}

const FORMAT_PRESETS: FormatPreset[] = [
  {
    id: 'integer',
    label: 'Integer',
    sampleValue: 14820,
    prefix: '',
    suffix: '',
    decimals: 0,
    compact: false,
    stepSmall: 1,
    stepMed: 25,
    stepLarge: 1000,
  },
  {
    id: 'currency',
    label: 'Currency',
    sampleValue: 48290.5,
    prefix: '$',
    suffix: '',
    decimals: 2,
    compact: false,
    stepSmall: 12.5,
    stepMed: 250,
    stepLarge: 2500,
  },
  {
    id: 'percent',
    label: 'Percent',
    sampleValue: 99.4,
    prefix: '',
    suffix: '%',
    decimals: 1,
    compact: false,
    stepSmall: 0.1,
    stepMed: 1.5,
    stepLarge: 5,
  },
  {
    id: 'latency',
    label: 'Latency',
    sampleValue: 42,
    prefix: '',
    suffix: ' ms',
    decimals: 0,
    compact: false,
    stepSmall: 1,
    stepMed: 12,
    stepLarge: 40,
  },
  {
    id: 'compact',
    label: 'Compact',
    sampleValue: 1248000,
    prefix: '',
    suffix: '',
    decimals: 1,
    compact: true,
    stepSmall: 15000,
    stepMed: 120000,
    stepLarge: 1000000,
  },
];

const STYLE_OPTIONS: Array<{ id: BlurRollStyle; label: string; caption: string }> = [
  { id: 'blur-under', label: 'Blur Under', caption: 'Feathered rise from underneath' },
  { id: 'cascade', label: 'Cascade', caption: 'Deep left-to-right wave' },
  { id: 'slot-roll', label: 'Slot Roll', caption: 'Tight counter tick' },
];

interface SampleKpi {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  note: string;
}

const INITIAL_KPIS: SampleKpi[] = [
  { label: 'Active Sessions', value: 128, note: 'Preview counter' },
  { label: 'Validated Keys', value: 8492, note: 'Preview counter' },
  { label: 'Loader Requests', value: 64218, note: 'Preview counter' },
  { label: 'Success Rate', value: 99.7, suffix: '%', decimals: 1, note: 'Preview counter' },
];

const DEFAULTS = {
  blurPx: 11,
  duration: 0.58,
  staggerMs: 36,
  risePercent: 108,
  motionStyle: 'blur-under' as BlurRollStyle,
  direction: 'up' as BlurRollDirection,
  softMask: true,
};

export function FortressNumberLab() {
  const shouldReduce = useReducedMotion();
  const [presetId, setPresetId] = useState<FormatPresetId>('integer');
  const [value, setValue] = useState<number>(FORMAT_PRESETS[0].sampleValue);
  const [customInput, setCustomInput] = useState<string>(String(FORMAT_PRESETS[0].sampleValue));
  const [replayKey, setReplayKey] = useState<number>(1);
  const [kpis, setKpis] = useState<SampleKpi[]>(INITIAL_KPIS);

  const [blurPx, setBlurPx] = useState<number>(DEFAULTS.blurPx);
  const [duration, setDuration] = useState<number>(DEFAULTS.duration);
  const [staggerMs, setStaggerMs] = useState<number>(DEFAULTS.staggerMs);
  const [risePercent, setRisePercent] = useState<number>(DEFAULTS.risePercent);
  const [motionStyle, setMotionStyle] = useState<BlurRollStyle>(DEFAULTS.motionStyle);
  const [direction, setDirection] = useState<BlurRollDirection>(DEFAULTS.direction);
  const [softMask, setSoftMask] = useState<boolean>(DEFAULTS.softMask);

  const [autoTick, setAutoTick] = useState<boolean>(false);
  const [showCode, setShowCode] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const preset = useMemo(
    () => FORMAT_PRESETS.find((p) => p.id === presetId) ?? FORMAT_PRESETS[0],
    [presetId]
  );

  const presetRef = useRef(preset);
  presetRef.current = preset;

  const triggerReplay = useCallback(() => {
    setReplayKey((k) => k + 1);
  }, []);

  const applyValue = useCallback((next: number, roundDecimals?: number) => {
    const d = roundDecimals ?? presetRef.current.decimals;
    const clamped =
      presetRef.current.id === 'percent'
        ? Math.min(100, Math.max(0, next))
        : Math.max(0, next);
    const formatted = Number(clamped.toFixed(d));
    setValue(formatted);
    setCustomInput(String(formatted));
  }, []);

  const bumpKpis = useCallback((mode: 'spike' | 'tick') => {
    setKpis((prev) =>
      prev.map((item, idx) => {
        if (idx === 3) {
          const delta = mode === 'spike' ? (Math.random() - 0.35) * 0.8 : (Math.random() - 0.45) * 0.2;
          const next = Math.min(100, Math.max(91.2, item.value + delta));
          return { ...item, value: Number(next.toFixed(1)) };
        }
        const scale = idx === 0 ? 18 : idx === 1 ? 320 : 1900;
        const delta =
          mode === 'spike'
            ? Math.max(1, Math.round(Math.random() * scale))
            : Math.max(1, Math.round(Math.random() * Math.max(2, scale * 0.08)));
        return { ...item, value: item.value + delta };
      })
    );
  }, []);

  const handleSelectPreset = (nextId: FormatPresetId) => {
    const found = FORMAT_PRESETS.find((p) => p.id === nextId);
    if (!found) return;
    setPresetId(found.id);
    setValue(found.sampleValue);
    setCustomInput(String(found.sampleValue));
    setReplayKey((k) => k + 1);
  };

  const handleRandomSpike = () => {
    if (preset.id === 'percent') {
      applyValue(82 + Math.random() * 17.9, 1);
    } else if (preset.id === 'latency') {
      applyValue(14 + Math.round(Math.random() * 180), 0);
    } else if (preset.id === 'currency') {
      applyValue(1200 + Math.random() * 94000, 2);
    } else if (preset.id === 'compact') {
      applyValue(250000 + Math.round(Math.random() * 18500000), 0);
    } else {
      applyValue(1000 + Math.round(Math.random() * 98000), 0);
    }
    bumpKpis('spike');
  };

  const handleReset = () => {
    setAutoTick(false);
    setBlurPx(DEFAULTS.blurPx);
    setDuration(DEFAULTS.duration);
    setStaggerMs(DEFAULTS.staggerMs);
    setRisePercent(DEFAULTS.risePercent);
    setMotionStyle(DEFAULTS.motionStyle);
    setDirection(DEFAULTS.direction);
    setSoftMask(DEFAULTS.softMask);
    setValue(preset.sampleValue);
    setCustomInput(String(preset.sampleValue));
    setKpis(INITIAL_KPIS);
    setReplayKey((k) => k + 1);
  };

  const handleApplyCustom = () => {
    const cleaned = customInput.replace(/[^0-9.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      applyValue(parsed);
      setReplayKey((k) => k + 1);
    }
  };

  useEffect(() => {
    if (!autoTick) return;
    const id = window.setInterval(() => {
      setValue((prev) => {
        const p = presetRef.current;
        if (p.id === 'percent') {
          const next = Math.min(100, Math.max(92, prev + (Math.random() - 0.45) * 0.4));
          const rounded = Number(next.toFixed(1));
          setCustomInput(String(rounded));
          return rounded;
        }
        if (p.id === 'latency') {
          const next = Math.max(12, Math.min(180, prev + Math.round((Math.random() - 0.5) * 14)));
          setCustomInput(String(next));
          return next;
        }
        const delta = Math.max(1, Math.round(Math.random() * p.stepMed));
        const rounded = Number((prev + delta).toFixed(p.decimals));
        setCustomInput(String(rounded));
        return rounded;
      });
      bumpKpis('tick');
    }, 1500);
    return () => window.clearInterval(id);
  }, [autoTick, bumpKpis]);

  const usageSnippet = useMemo(() => {
    const props: string[] = [`value={${value}}`];
    if (preset.prefix) props.push(`prefix="${preset.prefix}"`);
    if (preset.suffix) props.push(`suffix="${preset.suffix}"`);
    if (preset.decimals > 0) props.push(`decimals={${preset.decimals}}`);
    if (preset.compact) props.push(`compact`);
    if (motionStyle !== 'blur-under') props.push(`motionStyle="${motionStyle}"`);
    if (direction !== 'up') props.push(`direction="${direction}"`);
    if (blurPx !== 10) props.push(`blurPx={${blurPx}}`);
    if (duration !== 0.56) props.push(`duration={${Number(duration.toFixed(2))}}`);
    if (staggerMs !== 36) props.push(`stagger={${Number((staggerMs / 1000).toFixed(3))}}`);
    if (risePercent !== 105) props.push(`risePercent={${risePercent}}`);
    if (!softMask) props.push(`softMask={false}`);
    return `import { BlurRollNumber } from '../components/ui/BlurRollNumber';\n\n<BlurRollNumber\n  ${props.join('\n  ')}\n/>`;
  }, [value, preset, motionStyle, direction, blurPx, duration, staggerMs, risePercent, softMask]);

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(usageSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="space-y-6 text-[#F2F1ED]">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#24262B] pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#666A73]">
            Fortress · Motion Lab
          </p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F1ED]">
            Number Reveal Test
          </h1>
          <p className="mt-1.5 text-sm text-[#92949A] max-w-2xl">
            Preview digits rising from underneath with feathered vertical blur. Adjust timing, blur depth, and stagger live before reusing across Fortress.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowCode((v) => !v)}
            className="whitespace-nowrap shrink-0"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showCode ? 'Hide Snippet' : 'Snippet'}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={triggerReplay}
            className="whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay Reveal</span>
          </Button>
        </div>
      </div>

      {/* Format Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center border-b border-[#24262B] gap-1 overflow-x-auto max-w-full">
          {FORMAT_PRESETS.map((item) => {
            const active = item.id === presetId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPreset(item.id)}
                className={cn(
                  'relative px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                  active ? 'text-[#F2F1ED]' : 'text-[#666A73] hover:text-[#D8D8D5]'
                )}
              >
                {item.label}
                {active && (
                  <motion.span
                    layoutId={shouldReduce ? undefined : 'number-lab-preset-line'}
                    transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                    className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#B51F32]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] text-[#666A73] tabular-nums">
          <span>{blurPx}px blur</span>
          <span aria-hidden="true">·</span>
          <span>{duration.toFixed(2)}s</span>
          <span aria-hidden="true">·</span>
          <span>{staggerMs}ms stagger</span>
        </div>
      </div>

      {/* Focal Hero Stage */}
      <section className="relative overflow-hidden border border-[#24262B] bg-[#0D0E10]">
        {/* Restrained atmospheric backlight behind the baseline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-[-28%] h-[68%] bg-[radial-gradient(ellipse_55%_65%_at_50%_65%,rgba(181,31,50,0.14),rgba(242,241,237,0.03)_42%,transparent_72%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_65%_65%_at_50%_48%,#000_25%,transparent_88%)]"
        />

        <div className="relative z-10 px-6 sm:px-10 pt-14 pb-10 sm:pt-20 sm:pb-12 flex flex-col items-center text-center">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#666A73] mb-6">
            {STYLE_OPTIONS.find((s) => s.id === motionStyle)?.label} · {preset.label} Preview
          </p>

          {/* The Stage Display */}
          <div className="min-h-[5.5rem] sm:min-h-[7.2rem] flex items-center justify-center">
            <BlurRollNumber
              value={value}
              prefix={preset.prefix}
              suffix={preset.suffix}
              decimals={preset.decimals}
              compact={preset.compact}
              blurPx={blurPx}
              duration={duration}
              stagger={staggerMs / 1000}
              risePercent={risePercent}
              replayKey={replayKey}
              motionStyle={motionStyle}
              direction={direction}
              softMask={softMask}
              className="font-display font-semibold tracking-[-0.04em] text-[#F2F1ED] text-[clamp(3rem,8.5vw,6.4rem)] leading-none"
              affixClassName="text-[#92949A] font-normal tracking-normal text-[0.68em] px-[0.04em]"
            />
          </div>

          {/* Crisp emergence baseline rule */}
          <div
            aria-hidden="true"
            className="mt-7 w-full max-w-md h-px bg-gradient-to-r from-transparent via-[#383B42] to-transparent"
          />

          {/* Stage Action Bar */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => applyValue(value - preset.stepMed)}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-[#24262B] bg-[#141518] text-xs font-mono tabular-nums text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Minus className="w-3.5 h-3.5 text-[#666A73]" />
              <span>{preset.stepMed}</span>
            </button>
            <button
              type="button"
              onClick={() => applyValue(value + preset.stepSmall)}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-[#24262B] bg-[#141518] text-xs font-mono tabular-nums text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#666A73]" />
              <span>{preset.stepSmall}</span>
            </button>
            <button
              type="button"
              onClick={() => applyValue(value + preset.stepMed)}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-[#24262B] bg-[#141518] text-xs font-mono tabular-nums text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#666A73]" />
              <span>{preset.stepMed}</span>
            </button>
            <button
              type="button"
              onClick={() => applyValue(value + preset.stepLarge)}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-[#24262B] bg-[#141518] text-xs font-mono tabular-nums text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#666A73]" />
              <span>{preset.stepLarge.toLocaleString()}</span>
            </button>

            <span aria-hidden="true" className="hidden sm:inline-block h-5 w-px bg-[#24262B] mx-1" />

            <button
              type="button"
              onClick={handleRandomSpike}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 border border-[#24262B] bg-[#141518] text-xs font-medium text-[#F2F1ED] hover:border-[#B51F32] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#92949A]" />
              <span>Random Jump</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoTick((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 h-9 px-3.5 border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                autoTick
                  ? 'border-[#B51F32] bg-[#B51F32]/15 text-[#F2F1ED]'
                  : 'border-[#24262B] bg-[#141518] text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED]'
              )}
            >
              {autoTick ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoTick ? 'Stop Stream' : 'Live Stream'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Expandable React Usage Snippet */}
      <AnimatePresence initial={false}>
        {showCode && (
          <motion.section
            initial={shouldReduce ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduce ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="border border-[#24262B] bg-[#0D0E10]"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#24262B] bg-[#141518]">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                Component Usage
              </span>
              <button
                type="button"
                onClick={() => void copySnippet()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#24262B] bg-[#0D0E10] text-[11px] text-[#D8D8D5] hover:text-[#F2F1ED] hover:border-[#383B42] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 overflow-x-auto font-mono text-xs leading-relaxed text-[#D8D8D5]">
              <code>{usageSnippet}</code>
            </pre>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 4-Column KPI Preview Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border-t border-l border-[#24262B]">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="border-r border-b border-[#24262B] bg-[#0D0E10] px-5 py-5 flex flex-col justify-between gap-4 hover:bg-[#111317] transition-colors"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-[#92949A]">{item.label}</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                {item.note}
              </span>
            </div>
            <div className="text-3xl font-display font-semibold tracking-tight text-[#F2F1ED] tabular-nums">
              <BlurRollNumber
                value={item.value}
                prefix={item.prefix}
                suffix={item.suffix}
                decimals={item.decimals ?? 0}
                blurPx={Math.max(0, Math.round(blurPx * 0.85))}
                duration={duration}
                stagger={staggerMs / 1000}
                risePercent={risePercent}
                replayKey={replayKey}
                motionStyle={motionStyle}
                direction={direction}
                softMask={softMask}
                affixClassName="text-[#92949A] text-[0.72em] font-normal"
              />
            </div>
          </div>
        ))}
      </section>

      {/* Motion & Value Tuning Deck */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border border-[#24262B] bg-[#0D0E10]">
        {/* Left: Style + Custom Value */}
        <div className="lg:col-span-5 p-6 border-b lg:border-b-0 lg:border-r border-[#24262B] space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                Motion Character
              </h2>
              <button
                type="button"
                onClick={handleReset}
                className="text-[11px] font-mono text-[#666A73] hover:text-[#F2F1ED] transition-colors cursor-pointer"
              >
                Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {STYLE_OPTIONS.map((opt) => {
                const active = opt.id === motionStyle;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setMotionStyle(opt.id);
                      setReplayKey((k) => k + 1);
                    }}
                    className={cn(
                      'text-left p-3 border transition-colors cursor-pointer',
                      active
                        ? 'border-[#B51F32] bg-[#161216] text-[#F2F1ED]'
                        : 'border-[#24262B] bg-[#141518] text-[#92949A] hover:border-[#383B42] hover:text-[#D8D8D5]'
                    )}
                  >
                    <div className="text-xs font-medium text-[#F2F1ED] whitespace-nowrap">
                      {opt.label}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-[#666A73]">
                      {opt.caption}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <label
              htmlFor="number-lab-custom"
              className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]"
            >
              Custom Number
            </label>
            <div className="flex items-center gap-2">
              <input
                id="number-lab-custom"
                type="text"
                inputMode="decimal"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyCustom();
                }}
                placeholder="Enter a value..."
                className="flex-1 min-w-0 h-9 px-3 bg-[#141518] border border-[#24262B] focus:border-[#B51F32] focus:outline-none text-sm font-mono tabular-nums text-[#F2F1ED] placeholder:text-[#666A73]"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleApplyCustom}
                className="h-9 whitespace-nowrap shrink-0"
              >
                Apply
              </Button>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[#24262B]">
            <NaeroToggle
              checked={direction === 'up'}
              onCheckedChange={(checked) => setDirection(checked ? 'up' : 'auto')}
              label="Always rise from under"
            />
            <NaeroToggle
              checked={softMask}
              onCheckedChange={setSoftMask}
              label="Soft edge haze"
            />
          </div>
        </div>

        {/* Right: Precision Sliders */}
        <div className="lg:col-span-7 p-6 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-7 content-center">
          <StandardSlider
            label={`Blur Depth (${blurPx}px)`}
            min={0}
            max={18}
            step={1}
            value={blurPx}
            unit="px"
            onChange={setBlurPx}
          />
          <StandardSlider
            label={`Settle Duration (${duration.toFixed(2)}s)`}
            min={0.22}
            max={1.2}
            step={0.02}
            value={duration}
            unit="s"
            onChange={setDuration}
          />
          <StandardSlider
            label={`Digit Stagger (${staggerMs}ms)`}
            min={0}
            max={85}
            step={2}
            value={staggerMs}
            unit="ms"
            onChange={setStaggerMs}
          />
          <StandardSlider
            label={`Rise Distance (${risePercent}%)`}
            min={40}
            max={135}
            step={5}
            value={risePercent}
            unit="%"
            onChange={setRisePercent}
          />
        </div>
      </section>
    </div>
  );
}
