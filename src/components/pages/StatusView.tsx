import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FolderTree,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { EXECUTOR_LIST, type ExecutorPlatform, type ExecutorStatus } from '../../lib/executors';
import type { AppTab, NaeroGame } from '../../types/naero';
import { NaeroButton } from '../buttons';

interface LiveStatusResponse {
  ok: boolean;
  checkedAt: string;
  maintenanceMode: boolean;
  services: {
    loader: { status: 'operational' | 'degraded' | 'offline'; version: string; detail: string };
  };
}

interface StatusViewProps {
  games: NaeroGame[];
  onNavigate: (tab: AppTab) => void;
}

type PlatformFilter = 'All' | ExecutorPlatform;

function ServiceStatusLabel({ status }: { status: 'operational' | 'degraded' | 'offline' }) {
  if (status === 'operational') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F2F1ED] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Operational</span>
      </span>
    );
  }
  if (status === 'degraded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#92949A] whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Degraded</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B51F32] whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Offline</span>
    </span>
  );
}

function ExecutorStatusLabel({ status }: { status: ExecutorStatus }) {
  if (status === 'working') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F2F1ED] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Working</span>
      </span>
    );
  }
  if (status === 'updating') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#92949A] whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Updating</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B51F32] whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Unsupported</span>
    </span>
  );
}

const PLATFORMS: PlatformFilter[] = ['All', 'Windows', 'Mobile'];

export function StatusView({ games, onNavigate }: StatusViewProps) {
  const [live, setLive] = useState<LiveStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [platform, setPlatform] = useState<PlatformFilter>('All');
  const [query, setQuery] = useState('');
  const shouldReduce = useReducedMotion();

  const fetchStatus = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    const res = await apiFetch<LiveStatusResponse>('/api/status');
    if (res.ok && res.data?.services) {
      setLive(res.data);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void fetchStatus(false);
  }, [fetchStatus]);

  const filteredExecutors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EXECUTOR_LIST.filter((ex) => {
      if (platform !== 'All' && ex.platform !== platform) return false;
      if (q && !ex.name.toLowerCase().includes(q) && !ex.platformsLabel.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [platform, query]);

  const loaderStatus = live?.services.loader.status ?? 'operational';
  const loaderVersion = live?.services.loader.version ?? '1.0.0';

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8 space-y-10">
      {/* Red Executor Ban Risk Warning — Very Top */}
      <motion.div
        role="alert"
        initial={shouldReduce ? false : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
        className="flex items-start gap-3 rounded-xl border border-[#B51F32]/50 bg-[#B51F32]/12 px-4 py-3.5 text-xs sm:text-sm"
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-[#B51F32] mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5 leading-relaxed">
          <p className="font-semibold text-[#F2F1ED]">Executors can get you banned.</p>
          <p className="text-[#E9B4B8]">
            I am not responsible for your executor or any account bans. Use it at your own risk.
          </p>
        </div>
      </motion.div>

      {/* Header */}
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
        className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between border-b border-[#24262B] pb-8"
      >
        <div className="space-y-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#666A73]">
            System Health
          </p>
          <h1
            className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-[#F2F1ED]"
            style={{ textWrap: 'balance' }}
          >
            Status &amp; Compatibility
          </h1>
          <p className="text-sm text-[#D8D8D5] max-w-xl leading-relaxed">
            Live loader status, supported games, and compatible executors.
            {live?.checkedAt && (
              <span className="ml-2 font-mono text-xs text-[#666A73] tabular-nums">
                Checked {new Date(live.checkedAt).toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>

        <NaeroButton
          variant="secondary"
          size="sm"
          loading={refreshing}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void fetchStatus(true)}
        >
          Refresh
        </NaeroButton>
      </motion.div>

      {/* Loader Status */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">Loader Status</h2>
        <div className="pb-panel flex flex-col gap-2 rounded-2xl px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#F2F1ED]">Naero Loader</p>
            <p className="text-xs text-[#666A73] font-mono mt-0.5 tabular-nums">
              {loading ? 'Checking loader status...' : `/api/loader · v${loaderVersion}`}
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <ServiceStatusLabel status={loaderStatus} />
            <button
              type="button"
              onClick={() => onNavigate('loader')}
              className="text-xs font-medium text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors whitespace-nowrap cursor-pointer"
            >
              Open Loader
            </button>
          </div>
        </div>
      </section>

      {/* Supported Games Status */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">Supported Games</h2>
          <button
            type="button"
            onClick={() => onNavigate('games')}
            className="text-xs text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            View catalog
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {games.map((game) => (
            <div
              key={game.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-[#24262B] bg-[#16171E] p-4 hover:border-[#383B42] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                {game.category === 'Tools' ? (
                  <div className="h-10 w-10 rounded-lg border border-[#24262B] bg-[#08090B] flex items-center justify-center shrink-0">
                    {game.id === 'naero-explorer' ? (
                      <FolderTree className="w-5 h-5 text-[#A8ABB2] stroke-[1.6]" aria-hidden="true" />
                    ) : (
                      <Eye className="w-5 h-5 text-[#F2F1ED] stroke-[1.6]" aria-hidden="true" />
                    )}
                  </div>
                ) : (
                  <img
                    src={game.iconUrl || BRAND.logoSrc}
                    alt={game.name}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover border border-[#24262B] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F2F1ED] truncate">{game.name}</p>
                  <p className="text-xs text-[#666A73] truncate">
                    {game.category} · {game.features.length} features
                  </p>
                </div>
              </div>
              <ServiceStatusLabel status="operational" />
            </div>
          ))}
        </div>
      </section>

      {/* Executor Compatibility */}
      <section className="space-y-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
              Executor Compatibility
            </h2>
            <p className="text-xs text-[#D8D8D5] mt-1 tabular-nums">
              {EXECUTOR_LIST.length} supported executors.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#666A73]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search executor..."
                className="h-9 w-full sm:w-48 rounded-lg border border-[#24262B] bg-[#16171E] pl-9 pr-3 text-xs text-[#F2F1ED] placeholder:text-[#666A73] focus:border-[#D8D8D5] focus:outline-none transition-colors"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-[#24262B] bg-[#16171E] p-1">
              {PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    platform === p
                      ? 'bg-[#D8D8D5] text-[#08090B]'
                      : 'text-[#D8D8D5] hover:text-[#F2F1ED]'
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Supported table (no Notes column, all Support = Supported) */}
        <div className="pb-panel overflow-x-auto rounded-2xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#24262B] text-[11px] font-medium text-[#666A73]">
                <th className="px-5 py-3">Executor</th>
                <th className="px-5 py-3">Platform</th>
                <th className="px-5 py-3">Support</th>
                <th className="px-5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24262B]/70 text-xs">
              {filteredExecutors.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-[#666A73]">
                    No executors match &ldquo;{query}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredExecutors.map((ex) => (
                  <tr key={ex.name} className="hover:bg-[#1C1D25] transition-colors">
                    <td className="px-5 py-3.5 font-medium text-[#F2F1ED] whitespace-nowrap">
                      {ex.name}
                      {ex.featured && (
                        <span className="ml-2 text-[11px] font-normal text-[#D8D8D5]">
                          Recommended
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-[#D8D8D5] whitespace-nowrap">
                      {ex.platformsLabel}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[#D8D8D5] whitespace-nowrap">
                      {ex.unc}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <ExecutorStatusLabel status={ex.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
