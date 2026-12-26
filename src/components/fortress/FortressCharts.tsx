import { useId, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Activity, BarChart3, RefreshCw } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

export interface TimeSeriesPoint {
  label: string;
  keysGenerated: number;
  keysRedeemed: number;
  loaderRequests: number;
  verificationsPassed: number;
}

interface SeriesConfig {
  key: keyof Omit<TimeSeriesPoint, 'label'>;
  label: string;
  stroke: string;
}

const SERIES_LIST: SeriesConfig[] = [
  { key: 'keysGenerated', label: 'Keys Issued', stroke: '#F2F1ED' },
  { key: 'keysRedeemed', label: 'Redeemed', stroke: '#A8ABB2' },
  { key: 'verificationsPassed', label: 'Verifications', stroke: '#D8D8D5' },
  { key: 'loaderRequests', label: 'Loader Traffic', stroke: '#D8D8D5' },
];

export function ActivityTimeChart({
  data,
  title,
  subtitle,
}: {
  data: TimeSeriesPoint[];
  title: string;
  subtitle?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [activeMetric, setActiveMetric] = useState<SeriesConfig['key']>('keysGenerated');
  const shouldReduce = useReducedMotion();
  const gradientId = useId().replace(/:/g, '');

  const totalForAll = data.reduce(
    (sum, p) =>
      sum + p.keysGenerated + p.keysRedeemed + p.loaderRequests + p.verificationsPassed,
    0
  );

  const metric = SERIES_LIST.find((s) => s.key === activeMetric) ?? SERIES_LIST[0];
  const values = data.map((d) => d[activeMetric]);
  const maxVal = Math.max(1, ...values);
  const activeTotal = values.reduce((a, b) => a + b, 0);

  const width = 760;
  const height = 230;
  const padX = 34;
  const padY = 22;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = data.map((d, idx) => {
    const x = data.length <= 1 ? padX + innerW / 2 : padX + (idx / (data.length - 1)) * innerW;
    const y = padY + innerH - (d[activeMetric] / maxVal) * innerH;
    return { x, y, val: d[activeMetric], item: d };
  });

  // Smooth monotone-ish quadratic spline through points
  const linePath = points.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = points[i - 1];
    const midX = ((prev.x + p.x) / 2).toFixed(1);
    return `${acc} C ${midX} ${prev.y.toFixed(1)}, ${midX} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, '');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`
      : '';

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="naero-border-reveal relative rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#08090B]/98 border border-[#24262B] hover:border-[#383B42] p-5 sm:p-6 overflow-hidden shadow-[0_20px_48px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.04)]">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-3">
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#F2F1ED]">{title}</h3>
            <span className="font-mono text-xs text-[#D8D8D5] tabular-nums px-2 py-0.5 rounded-md bg-[#141518]/80 border border-[#24262B]">
              {activeTotal.toLocaleString()} total
            </span>
          </div>
          {subtitle && <p className="text-xs text-[#666A73] mt-1">{subtitle}</p>}
        </div>

        <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 bg-[#08090B] border border-[#24262B]">
          {SERIES_LIST.map((s) => {
            const active = s.key === activeMetric;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setActiveMetric(s.key)}
                className={cn(
                  'relative px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors cursor-pointer whitespace-nowrap',
                  active ? 'text-[#08090B] font-medium' : 'text-[#92949A] hover:text-[#F2F1ED]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId={shouldReduce ? undefined : 'fortress-chart-metric'}
                    transition={NAERO_TOKENS.spring.snappy}
                    className="absolute inset-0 bg-[#F2F1ED]"
                  />
                )}
                <span className="relative z-10">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {data.length === 0 || totalForAll === 0 ? (
        <div className="h-56 rounded-xl border border-dashed border-[#24262B] bg-[#08090B]/70 flex flex-col items-center justify-center text-center px-4">
          <BarChart3 className="w-6 h-6 text-[#666A73] mb-2" aria-hidden="true" />
          <p className="text-xs font-medium text-[#F2F1ED]">No recorded events in this date window</p>
          <p className="text-[11px] text-[#666A73] mt-1">
            Real key operations, loader calls, and verified sessions appear here automatically.
          </p>
        </div>
      ) : (
        <div className="relative">
          {/* Floating Hover Readout Overlay (no vertical layout jump) */}
          {hovered && (
            <div
              className="pointer-events-none absolute top-1 z-20 rounded-xl bg-[#141518]/95 backdrop-blur-xl border border-[#24262B] px-3 py-2 shadow-2xl text-[11px] min-w-[164px]"
              style={{
                left: `clamp(8px, calc(${(hovered.x / width) * 100}% - 82px), calc(100% - 176px))`,
              }}
            >
              <p className="font-mono text-white font-medium mb-1">{hovered.item.label}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[#D8D8D5] tabular-nums">
                <span>Issued</span>
                <span className="text-right font-mono text-white">{hovered.item.keysGenerated}</span>
                <span>Redeemed</span>
                <span className="text-right font-mono text-[#F2F1ED]">{hovered.item.keysRedeemed}</span>
                <span>Verified</span>
                <span className="text-right font-mono text-[#F2F1ED]">{hovered.item.verificationsPassed}</span>
                <span>Loader</span>
                <span className="text-right font-mono text-[#F2F1ED]">{hovered.item.loaderRequests}</span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-56 overflow-visible select-none"
            role="img"
            aria-label={`${title} chart`}
          >
            <defs>
              <linearGradient id={`area-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={metric.stroke} stopOpacity="0.24" />
                <stop offset="85%" stopColor={metric.stroke} stopOpacity="0.02" />
                <stop offset="100%" stopColor={metric.stroke} stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padY + innerH - t * innerH;
              const tick = Math.round(t * maxVal);
              return (
                <g key={t}>
                  <line
                    x1={padX}
                    x2={width - padX}
                    y1={y}
                    y2={y}
                    stroke="#383B42"
                    strokeOpacity="0.45"
                    strokeDasharray={t === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={padX - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[#666A73] text-[9px] font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Vertical hover guideline */}
            {hovered && (
              <line
                x1={hovered.x}
                x2={hovered.x}
                y1={padY}
                y2={padY + innerH}
                stroke="#D8D8D5"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {areaPath && (
              <motion.path
                key={`area-${activeMetric}`}
                d={areaPath}
                fill={`url(#area-${gradientId})`}
                initial={shouldReduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              />
            )}

            {linePath && (
              <motion.path
                key={`line-${activeMetric}`}
                d={linePath}
                fill="none"
                stroke={metric.stroke}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={shouldReduce ? false : { pathLength: 0.15, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.45, ease: NAERO_TOKENS.ease }}
              />
            )}

            {points.map((p, idx) => {
              const isHovered = hoverIdx === idx;
              const showLabel =
                idx === 0 ||
                idx === points.length - 1 ||
                idx % Math.max(1, Math.floor(points.length / 7)) === 0;
              return (
                <g key={p.item.label + idx}>
                  {showLabel && (
                    <text
                      x={p.x}
                      y={height - 3}
                      textAnchor="middle"
                      className={cn(
                        'text-[9px] font-mono transition-colors',
                        isHovered ? 'fill-white' : 'fill-[#666A73]'
                      )}
                    >
                      {p.item.label}
                    </text>
                  )}
                  {isHovered && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={9}
                      fill={metric.stroke}
                      opacity={0.18}
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isHovered ? 4.5 : 2.5}
                    fill={isHovered ? '#FFFFFF' : metric.stroke}
                    className="transition-all duration-150"
                  />
                  <rect
                    x={p.x - Math.max(12, innerW / Math.max(2, points.length) / 2)}
                    y={padY}
                    width={Math.max(24, innerW / Math.max(2, points.length))}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    className="cursor-crosshair"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

export function HorizontalRateList({
  title,
  subtitle,
  items,
}: {
  title: string;
  subtitle?: string;
  items: Array<{ label: string; detail: string; percent: number }>;
}) {
  const shouldReduce = useReducedMotion();

  return (
    <div className="naero-border-reveal relative rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#08090B]/98 border border-[#24262B] hover:border-[#383B42] p-5 overflow-hidden shadow-[0_18px_40px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.04)]">
      <div className="mb-4">
        <h3 className="font-display text-sm font-semibold text-[#F2F1ED]">{title}</h3>
        {subtitle && <p className="text-xs text-[#666A73] mt-0.5">{subtitle}</p>}
      </div>

      {items.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#666A73] border border-dashed border-[#24262B] rounded-xl bg-[#12131A]/70">
          No recorded sessions in selected range.
        </div>
      ) : (
        <div className="space-y-3.5">
          {items.map((item, idx) => (
            <div key={item.label}>
              <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                <span className="font-medium text-[#F2F1ED] truncate">{item.label}</span>
                <span className="font-mono text-[11px] text-[#D8D8D5] tabular-nums shrink-0">
                  {item.detail} <span className="text-[#666A73]">·</span>{' '}
                  <strong className="text-[#F2F1ED] font-medium">{item.percent}%</strong>
                </span>
              </div>
              <div className="h-[3px] w-full bg-[#1B1D21] overflow-hidden">
                <motion.div
                  initial={shouldReduce ? false : { scaleX: 0 }}
                  animate={{ scaleX: Math.max(0, Math.min(1, item.percent / 100)) }}
                  transition={{ duration: 0.45, delay: idx * 0.04, ease: NAERO_TOKENS.ease }}
                  className="h-full w-full bg-[#F2F1ED] origin-left"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export type LoaderMetricsRange = '1h' | '24h' | '7d' | '30d';

export interface LoaderMetricsPoint {
  label: string;
  activeUsers: number;
  successExecutions: number;
  failedExecutions: number;
  totalExecutions: number;
}

export interface LoaderMetricsPayload {
  range: LoaderMetricsRange;
  activeNow: number;
  activeWindowSeconds: number;
  totals: {
    successExecutions: number;
    failedExecutions: number;
    totalExecutions: number;
    successRate: number;
  };
  series: LoaderMetricsPoint[];
  updatedAt: string;
}

type LoaderSeriesKey = 'activeUsers' | 'successExecutions' | 'failedExecutions';

const LOADER_SERIES_META: Array<{
  key: LoaderSeriesKey;
  label: string;
  stroke: string;
  dotClass: string;
  textClass: string;
}> = [
  {
    key: 'activeUsers',
    label: 'Active Users',
    stroke: '#A8ABB2',
    dotClass: 'bg-[#A8ABB2]',
    textClass: 'text-[#A8ABB2]',
  },
  {
    key: 'successExecutions',
    label: 'Successful',
    stroke: '#D8D8D5',
    dotClass: 'bg-[#F2F1ED]',
    textClass: 'text-[#F2F1ED]',
  },
  {
    key: 'failedExecutions',
    label: 'Failed',
    stroke: '#B51F32',
    dotClass: 'bg-[#B51F32]',
    textClass: 'text-[#B51F32]',
  },
];

const RANGE_OPTIONS: Array<{ value: LoaderMetricsRange; label: string }> = [
  { value: '1h', label: '1H' },
  { value: '24h', label: '24H' },
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
];

function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  return pts.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = pts[i - 1];
    const midX = ((prev.x + p.x) / 2).toFixed(1);
    return `${acc} C ${midX} ${prev.y.toFixed(1)}, ${midX} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, '');
}

export function LoaderActivityChart({
  data,
  range,
  loading,
  error,
  onRangeChange,
  onRefresh,
}: {
  data: LoaderMetricsPayload | null;
  range: LoaderMetricsRange;
  loading: boolean;
  error: string | null;
  onRangeChange: (next: LoaderMetricsRange) => void;
  onRefresh: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visible, setVisible] = useState<Record<LoaderSeriesKey, boolean>>({
    activeUsers: true,
    successExecutions: true,
    failedExecutions: true,
  });
  const shouldReduce = useReducedMotion();
  const baseId = useId().replace(/:/g, '');

  const series = data?.series ?? [];
  const activeNow = data?.activeNow ?? 0;
  const totals = data?.totals ?? {
    successExecutions: 0,
    failedExecutions: 0,
    totalExecutions: 0,
    successRate: 0,
  };

  const toggleSeries = (key: LoaderSeriesKey) => {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.activeUsers && !next.successExecutions && !next.failedExecutions) {
        return prev;
      }
      return next;
    });
  };

  const hasAnyData =
    activeNow > 0 ||
    series.some(
      (p) => p.activeUsers > 0 || p.successExecutions > 0 || p.failedExecutions > 0
    );

  const visibleSeries = LOADER_SERIES_META.filter((s) => visible[s.key]);
  const maxVal = Math.max(
    1,
    ...series.flatMap((d) => visibleSeries.map((s) => d[s.key]))
  );

  const width = 760;
  const height = 240;
  const padX = 36;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const xForIdx = (idx: number) =>
    series.length <= 1
      ? padX + innerW / 2
      : padX + (idx / (series.length - 1)) * innerW;

  const yForVal = (val: number) => padY + innerH - (val / maxVal) * innerH;

  const computedSeries = visibleSeries.map((meta) => {
    const pts = series.map((item, idx) => ({
      x: xForIdx(idx),
      y: yForVal(item[meta.key]),
      val: item[meta.key],
      item,
    }));
    const linePath = buildSmoothPath(pts);
    const areaPath =
      pts.length > 0
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`
        : '';
    return { meta, pts, linePath, areaPath };
  });

  const hoveredItem = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;
  const hoveredX = hoverIdx !== null ? xForIdx(hoverIdx) : 0;

  return (
    <div className="naero-border-reveal relative rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#08090B]/98 border border-[#24262B] hover:border-[#383B42] p-5 sm:p-6 overflow-hidden shadow-[0_20px_48px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.04)] space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#F2F1ED]">
              Loader Activity &amp; Executions
            </h3>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums px-2 py-0.5 rounded-md border',
                activeNow > 0
                  ? 'bg-[#A8ABB2]/10 border-[#A8ABB2]/30 text-[#A8ABB2]'
                  : 'bg-[#141518]/80 border-[#24262B] text-[#92949A]'
              )}
            >
              <span
                className={cn(
                  'w-1.5 h-1.5 rounded-full',
                  activeNow > 0 ? 'bg-[#A8ABB2] animate-pulse' : 'bg-[#666A73]'
                )}
              />
              {activeNow.toLocaleString()} live
            </span>
          </div>
          <p className="text-xs text-[#666A73] mt-1">
            Active executor sessions, successful deliveries, and failed attempts across your loader.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#08090B] border border-[#24262B]">
            {RANGE_OPTIONS.map((opt) => {
              const active = opt.value === range;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onRangeChange(opt.value)}
                  className={cn(
                    'relative px-2.5 py-1 text-[10.5px] font-mono font-medium transition-colors cursor-pointer',
                    active ? 'text-[#08090B]' : 'text-[#92949A] hover:text-[#F2F1ED]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={shouldReduce ? undefined : 'fortress-loader-range'}
                      transition={NAERO_TOKENS.spring.snappy}
                      className="absolute inset-0 bg-[#F2F1ED]"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh loader activity"
            className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#0D0E10] border border-[#24262B] text-[#D8D8D5] hover:text-[#F2F1ED] hover:border-[#383B42] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#08090B]/85 border border-[#24262B] px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#92949A]">
            <span className="w-2 h-2 rounded-full bg-[#A8ABB2]" />
            <span>Active Now</span>
          </div>
          <p className="font-mono text-xl font-semibold text-[#F2F1ED] tabular-nums mt-1">
            {activeNow.toLocaleString()}
          </p>
        </div>

        <div className="rounded-xl bg-[#08090B]/85 border border-[#24262B] px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#92949A]">
            <span className="w-2 h-2 rounded-full bg-[#F2F1ED]" />
            <span>Successful</span>
          </div>
          <p className="font-mono text-xl font-semibold text-[#F2F1ED] tabular-nums mt-1">
            {totals.successExecutions.toLocaleString()}
          </p>
        </div>

        <div className="rounded-xl bg-[#08090B]/85 border border-[#24262B] px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#92949A]">
            <span className="w-2 h-2 rounded-full bg-[#B51F32]" />
            <span>Failed</span>
          </div>
          <p className="font-mono text-xl font-semibold text-[#B51F32] tabular-nums mt-1">
            {totals.failedExecutions.toLocaleString()}
          </p>
        </div>

        <div className="rounded-xl bg-[#08090B]/85 border border-[#24262B] px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#92949A]">
            <Activity className="w-3 h-3 text-[#D8D8D5]" />
            <span>Success Rate</span>
          </div>
          <p className="font-mono text-xl font-semibold text-[#F2F1ED] tabular-nums mt-1">
            {totals.totalExecutions > 0 ? `${totals.successRate.toFixed(1)}%` : '—'}
          </p>
        </div>
      </div>

      {/* Series Visibility Toggles */}
      <div className="flex flex-wrap items-center gap-2">
        {LOADER_SERIES_META.map((s) => {
          const on = visible[s.key];
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              className={cn(
                'inline-flex items-center gap-2 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                on
                  ? 'bg-[#141518] border-[#3A3E47] text-[#F2F1ED]'
                  : 'bg-transparent border-[#24262B] text-[#666C79] hover:text-[#D8D8D5]'
              )}
            >
              <span
                className={cn(
                  'w-2 h-2 rounded-full transition-opacity',
                  s.dotClass,
                  on ? 'opacity-100' : 'opacity-30'
                )}
              />
              <span>{s.label}</span>
            </button>
          );
        })}
        {data?.updatedAt && (
          <span className="ml-auto text-[11px] font-mono text-[#666C79] tabular-nums">
            Updated {new Date(data.updatedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      {error ? (
        <div className="h-56 rounded-xl border border-dashed border-[#B51F32]/35 bg-[#08090B]/70 flex flex-col items-center justify-center text-center px-4">
          <p className="text-xs font-medium text-[#B51F32]">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-2 text-[11px] font-medium text-[#F2F1ED] underline underline-offset-4 cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : !hasAnyData ? (
        <div className="h-56 rounded-xl border border-dashed border-[#24262B] bg-[#08090B]/70 flex flex-col items-center justify-center text-center px-4">
          <BarChart3 className="w-6 h-6 text-[#666A73] mb-2" aria-hidden="true" />
          <p className="text-xs font-medium text-[#F2F1ED]">No loader executions recorded in this window</p>
          <p className="text-[11px] text-[#666A73] mt-1 max-w-md">
            Live active sessions, successful loads, and failed requests will plot here automatically as executors connect.
          </p>
        </div>
      ) : (
        <div className="relative">
          {hoveredItem && (
            <div
              className="pointer-events-none absolute top-1 z-20 rounded-xl bg-[#141518]/95 backdrop-blur-xl border border-[#24262B] px-3 py-2 shadow-2xl text-[11px] min-w-[172px]"
              style={{
                left: `clamp(8px, calc(${(hoveredX / width) * 100}% - 86px), calc(100% - 184px))`,
              }}
            >
              <p className="font-mono text-white font-medium mb-1">{hoveredItem.label}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[#D8D8D5] tabular-nums">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#A8ABB2]" />
                  Active
                </span>
                <span className="text-right font-mono text-[#A8ABB2]">
                  {hoveredItem.activeUsers}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F2F1ED]" />
                  Success
                </span>
                <span className="text-right font-mono text-[#F2F1ED]">
                  {hoveredItem.successExecutions}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B51F32]" />
                  Failed
                </span>
                <span className="text-right font-mono text-[#B51F32]">
                  {hoveredItem.failedExecutions}
                </span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-60 overflow-visible select-none"
            role="img"
            aria-label="Loader active users, successful executions, and failed executions chart"
          >
            <defs>
              {LOADER_SERIES_META.map((meta) => (
                <linearGradient
                  key={meta.key}
                  id={`loader-area-${baseId}-${meta.key}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={meta.stroke} stopOpacity="0.2" />
                  <stop offset="85%" stopColor={meta.stroke} stopOpacity="0.02" />
                  <stop offset="100%" stopColor={meta.stroke} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padY + innerH - t * innerH;
              const tick = Math.round(t * maxVal);
              return (
                <g key={t}>
                  <line
                    x1={padX}
                    x2={width - padX}
                    y1={y}
                    y2={y}
                    stroke="#383B42"
                    strokeOpacity="0.45"
                    strokeDasharray={t === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={padX - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[#666A73] text-[9px] font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Vertical hover crosshair */}
            {hoveredItem && (
              <line
                x1={hoveredX}
                x2={hoveredX}
                y1={padY}
                y2={padY + innerH}
                stroke="#D8D8D5"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {/* Area fills */}
            {computedSeries.map(({ meta, areaPath }) =>
              areaPath ? (
                <motion.path
                  key={`area-${meta.key}`}
                  d={areaPath}
                  fill={`url(#loader-area-${baseId}-${meta.key})`}
                  initial={shouldReduce ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.25 }}
                />
              ) : null
            )}

            {/* Lines */}
            {computedSeries.map(({ meta, linePath }) =>
              linePath ? (
                <motion.path
                  key={`line-${meta.key}`}
                  d={linePath}
                  fill="none"
                  stroke={meta.stroke}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={shouldReduce ? false : { pathLength: 0.2, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.4, ease: NAERO_TOKENS.ease }}
                />
              ) : null
            )}

            {/* Points */}
            {computedSeries.map(({ meta, pts }) =>
              pts.map((p, idx) => {
                const isHovered = hoverIdx === idx;
                if (!isHovered && p.val === 0 && pts.length > 16) return null;
                return (
                  <g key={`${meta.key}-${idx}`}>
                    {isHovered && (
                      <circle cx={p.x} cy={p.y} r={8} fill={meta.stroke} opacity={0.18} />
                    )}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isHovered ? 4 : 2.2}
                      fill={isHovered ? '#FFFFFF' : meta.stroke}
                      className="transition-all duration-150"
                    />
                  </g>
                );
              })
            )}

            {/* X-axis labels & hover hit targets */}
            {series.map((item, idx) => {
              const x = xForIdx(idx);
              const isHovered = hoverIdx === idx;
              const showLabel =
                idx === 0 ||
                idx === series.length - 1 ||
                idx % Math.max(1, Math.floor(series.length / 7)) === 0;
              const hitW = Math.max(20, innerW / Math.max(2, series.length));
              return (
                <g key={`axis-${item.label}-${idx}`}>
                  {showLabel && (
                    <text
                      x={x}
                      y={height - 3}
                      textAnchor="middle"
                      className={cn(
                        'text-[9px] font-mono transition-colors',
                        isHovered ? 'fill-white' : 'fill-[#666A73]'
                      )}
                    >
                      {item.label}
                    </text>
                  )}
                  <rect
                    x={x - hitW / 2}
                    y={padY}
                    width={hitW}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    className="cursor-crosshair"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
