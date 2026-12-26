import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { FortressAnalyticsResponse } from '../../types/naero';
import { Button } from '../ui/Button';
import { ActivityTimeChart, HorizontalRateList } from './FortressCharts';

type DateRangeOption = '24h' | '7d' | '30d' | '90d' | 'custom';

interface FortressAnalyticsPanelProps {
  mode: 'overview' | 'analytics';
  onQuickNavigate?: (
    section:
      | 'keys'
      | 'key-generator'
      | 'verification'
      | 'loader-editor'
      | 'obfuscator'
      | 'discord-bot'
      | 'logs'
  ) => void;
}

export function FortressAnalyticsPanel({ mode, onQuickNavigate }: FortressAnalyticsPanelProps) {
  const [range, setRange] = useState<DateRangeOption>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<FortressAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const shouldReduce = useReducedMotion();

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ range });
    if (range === 'custom') {
      if (customFrom) params.set('from', new Date(customFrom).toISOString());
      if (customTo) params.set('to', new Date(customTo).toISOString());
    }
    const res = await apiFetch<FortressAnalyticsResponse & { error?: string }>(
      `/api/fortress/analytics?${params.toString()}`
    );
    if (res.ok) {
      setData(res.data);
    } else {
      setError(res.data?.error || 'Unable to load Fortress analytics.');
    }
    setLoading(false);
  }, [range, customFrom, customTo]);

  useEffect(() => {
    if (range !== 'custom' || (customFrom && customTo)) {
      void loadAnalytics();
    }
  }, [loadAnalytics, range, customFrom, customTo]);

  const ov = data?.overview;

  const statCards = [
    { label: 'Total Generated Keys', value: ov?.totalKeys ?? 0, tone: 'text-white' },
    { label: 'Active Keys', value: ov?.activeKeys ?? 0, tone: 'text-[#F2F1ED]' },
    { label: 'Redeemed Keys', value: ov?.redeemedKeys ?? 0, tone: 'text-white' },
    { label: 'Revoked Keys', value: ov?.revokedKeys ?? 0, tone: 'text-[#B51F32]' },
    { label: 'Total Users', value: ov?.totalUsers ?? 0, tone: 'text-white' },
    { label: 'Passed Verifications', value: ov?.successfulVerifications ?? 0, tone: 'text-[#F2F1ED]' },
    { label: 'Failed Verifications', value: ov?.failedVerifications ?? 0, tone: 'text-[#92949A]' },
    { label: 'Checkpoint Clears', value: ov?.checkpointCompletions ?? 0, tone: 'text-white' },
    { label: 'Active Sessions', value: ov?.activeSessions ?? 0, tone: 'text-[#A8ABB2]' },
    { label: 'Loader Requests', value: ov?.loaderRequests ?? 0, tone: 'text-white' },
    {
      label: 'API Errors / Rejects',
      value: ov?.apiErrors ?? 0,
      tone: ov && ov.apiErrors > 0 ? 'text-[#B51F32]' : 'text-[#D8D8D5]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Toolbar & Date Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#B51F32] mb-1">
            {mode === 'overview' ? '01 / Telemetry' : '02 / Breakdown'}
          </p>
          <h2 className="font-poster text-xl sm:text-2xl uppercase tracking-[0.03em] text-[#F2F1ED]">
            {mode === 'overview' ? 'Infrastructure Overview' : 'Telemetry & System Analytics'}
          </h2>
          <p className="text-xs text-[#666A73] mt-1 font-light">
            Live counters aggregated from persisted PostgreSQL events and active sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-[#0D0E10] border border-[#24262B]">
            {(['24h', '7d', '30d', '90d', 'custom'] as DateRangeOption[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRange(opt)}
                className={cn(
                  'relative px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] transition-colors cursor-pointer uppercase',
                  range === opt ? 'text-[#08090B] font-medium' : 'text-[#92949A] hover:text-[#F2F1ED]'
                )}
              >
                {range === opt && (
                  <motion.span
                    layoutId={shouldReduce ? undefined : 'fortress-range-pill'}
                    transition={NAERO_TOKENS.spring.snappy}
                    className="absolute inset-0 bg-[#F2F1ED]"
                  />
                )}
                <span className="relative z-10">{opt}</span>
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="Start date"
                className="h-8 px-2.5 rounded-lg bg-[#141518] border border-[#24262B] text-xs text-white"
              />
              <span className="text-xs text-[#666A73]">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="End date"
                className="h-8 px-2.5 rounded-lg bg-[#141518] border border-[#24262B] text-xs text-white"
              />
            </div>
          )}

          <Button variant="secondary" size="sm" onClick={() => void loadAnalytics()}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#B51F32]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#B51F32] shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadAnalytics()}>
            Retry
          </Button>
        </div>
      )}

      {/* Compact Editorial Metric Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        {statCards.map((card, idx) => (
          <motion.div
            key={card.label}
            initial={shouldReduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: idx * 0.02, ease: NAERO_TOKENS.ease }}
            className="group relative bg-[#0D0E10] border border-[#24262B] hover:border-[#666A73] p-4 hover:-translate-y-[2px] transition-all duration-200 overflow-hidden"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 right-0 h-[1px] bg-[#B51F32] scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300"
            />
            <span className="block font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#92949A] group-hover:text-[#F2F1ED] transition-colors truncate">
              {card.label}
            </span>
            <p className={cn('font-editorial text-3xl font-normal tabular-nums mt-2.5 tracking-tight', card.tone)}>
              {loading && !data ? '—' : card.value.toLocaleString()}
            </p>
          </motion.div>
        ))}
      </div>

      {/* Quick Actions on Overview */}
      {mode === 'overview' && onQuickNavigate && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {[
            { id: 'key-generator' as const, label: 'Generate Keys' },
            { id: 'keys' as const, label: 'Manage Keys' },
            { id: 'verification' as const, label: 'Live Sessions' },
            { id: 'loader-editor' as const, label: 'Edit Loader' },
            { id: 'obfuscator' as const, label: 'Cipher Obfuscator' },
            { id: 'discord-bot' as const, label: 'Bot ZIP Download' },
            { id: 'logs' as const, label: 'Audit Logs' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => onQuickNavigate(btn.id)}
              className="group ed-card-hover flex items-center justify-between gap-2 bg-[#0D0E10] border border-[#24262B] hover:border-[#F2F1ED] px-3.5 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer"
            >
              <span className="truncate">{btn.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#666A73] group-hover:text-[#B51F32] ed-arrow-up shrink-0" />
            </button>
          ))}
        </div>
      )}

      {/* Time-Series Chart */}
      <ActivityTimeChart
        data={data?.series ?? []}
        title="Platform Activity Over Time"
        subtitle="Switch metrics to inspect real key issuance, redemptions, verification passes, and loader traffic."
      />

      {/* Analytics Sub-Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <HorizontalRateList
          title="Checkpoint Completion Rates"
          subtitle="Percentage of sessions clearing each sequential checkpoint."
          items={(data?.checkpointStats ?? []).map((c) => ({
            label: c.label,
            detail: `${c.completedCount}/${c.startedCount}`,
            percent: c.rate,
          }))}
        />

        <HorizontalRateList
          title="Completion by Access Plan"
          subtitle="Conversion rates across configured duration plans."
          items={(data?.planBreakdown ?? []).map((p) => ({
            label: p.planName,
            detail: `${p.completed}/${p.started} passed`,
            percent: p.rate,
          }))}
        />
      </div>

      {/* Detailed Category Counters for Analytics Mode */}
      {mode === 'analytics' && ov && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="naero-border-reveal rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#12131A]/95 border border-[#24262B] hover:border-[#383B42] p-5 space-y-2.5 text-xs shadow-[0_14px_30px_-20px_rgba(0,0,0,0.85)]">
            <h4 className="font-display text-sm font-semibold text-white">Key Lifecycle</h4>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Expired Keys</span>
              <span className="font-mono text-white tabular-nums">{ov.expiredKeys}</span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Key Validations</span>
              <span className="font-mono text-white tabular-nums">{ov.keyValidations}</span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Invalid Key Attempts</span>
              <span className="font-mono text-[#B51F32] tabular-nums">{ov.invalidKeyAttempts}</span>
            </div>
          </div>

          <div className="naero-border-reveal rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#12131A]/95 border border-[#24262B] hover:border-[#383B42] p-5 space-y-2.5 text-xs shadow-[0_14px_30px_-20px_rgba(0,0,0,0.85)]">
            <h4 className="font-display text-sm font-semibold text-white">Verification Funnel</h4>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Total Sessions Started</span>
              <span className="font-mono text-white tabular-nums">{ov.totalSessions}</span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Abandoned Sessions</span>
              <span className="font-mono text-[#92949A] tabular-nums">{ov.abandonedVerifications}</span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Avg Completion Time</span>
              <span className="font-mono text-white tabular-nums">{ov.avgCompletionSeconds}s</span>
            </div>
          </div>

          <div className="naero-border-reveal rounded-2xl bg-gradient-to-b from-[#141518]/95 to-[#12131A]/95 border border-[#24262B] hover:border-[#383B42] p-5 space-y-2.5 text-xs shadow-[0_14px_30px_-20px_rgba(0,0,0,0.85)]">
            <h4 className="font-display text-sm font-semibold text-white">Loader & Users</h4>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Loader Success / Failure</span>
              <span className="font-mono text-white tabular-nums">
                {ov.loaderSuccess} / {ov.loaderFailures}
              </span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>New Users (Range)</span>
              <span className="font-mono text-[#F2F1ED] tabular-nums">{ov.newUsersInRange}</span>
            </div>
            <div className="flex justify-between text-[#D8D8D5]">
              <span>Returning Users (Range)</span>
              <span className="font-mono text-white tabular-nums">{ov.returningUsersInRange}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
