import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, Server, XCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { NaeroButton } from '../buttons';

interface LiveStatusResponse {
  ok: boolean;
  checkedAt: string;
  uptimeSeconds: number;
  maintenanceMode: boolean;
  services: {
    api: { status: 'operational' | 'degraded' | 'offline'; detail: string };
    database: {
      status: 'operational' | 'degraded' | 'offline';
      latencyMs: number;
      detail: string;
    };
    loader: { status: 'operational' | 'degraded' | 'offline'; version: string; detail: string };
    keySystem: { status: 'operational' | 'degraded' | 'offline'; detail: string };
    discordBot: {
      status: 'operational' | 'degraded' | 'offline';
      uptimeSeconds: number;
      detail: string;
    };
  };
}

function formatUptime(seconds: number): string {
  if (!seconds || seconds < 60) return `${Math.max(0, Math.floor(seconds))}s`;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function StatusLabel({ status }: { status: 'operational' | 'degraded' | 'offline' }) {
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

export function FortressCoreServicesCard() {
  const [live, setLive] = useState<LiveStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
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
    void load(false);
  }, [load]);

  const rows = live
    ? [
        {
          key: 'api',
          label: 'API Gateway',
          status: live.services.api.status,
          meta: `${live.services.api.detail} · Uptime ${formatUptime(live.uptimeSeconds)}`,
        },
        {
          key: 'key',
          label: 'Key System',
          status: live.services.keySystem.status,
          meta: live.services.keySystem.detail,
        },
        {
          key: 'loader',
          label: 'Loader Endpoint',
          status: live.services.loader.status,
          meta: `${live.services.loader.detail} · v${live.services.loader.version}`,
        },
        {
          key: 'db',
          label: 'Database',
          status: live.services.database.status,
          meta:
            live.services.database.latencyMs > 0
              ? `${live.services.database.detail} · ${live.services.database.latencyMs}ms`
              : live.services.database.detail,
        },
        {
          key: 'bot',
          label: 'Discord Bot',
          status: live.services.discordBot.status,
          meta:
            live.services.discordBot.uptimeSeconds > 0
              ? `${live.services.discordBot.detail} · Uptime ${formatUptime(live.services.discordBot.uptimeSeconds)}`
              : live.services.discordBot.detail,
        },
      ]
    : [];

  return (
    <section className="naero-border-reveal rounded-2xl border border-[#24262B] hover:border-[#383B42] bg-gradient-to-b from-[#141518]/95 to-[#08090B]/98 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24262B] px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-poster text-sm uppercase tracking-[0.1em] text-[#F2F1ED] flex items-center gap-2.5">
            <span className="w-7 h-7 bg-[#08090B] border border-[#24262B] flex items-center justify-center shrink-0">
              <Server className="h-3.5 w-3.5 text-[#B51F32]" aria-hidden="true" />
            </span>
            <span>Core Services</span>
          </h2>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73] mt-1 tabular-nums">
            Live backend probe
            {live?.checkedAt ? ` · Checked ${new Date(live.checkedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>
        <NaeroButton
          size="xs"
          variant="secondary"
          loading={refreshing}
          leftIcon={<RefreshCw className="h-3 w-3" />}
          onClick={() => void load(true)}
        >
          Refresh
        </NaeroButton>
      </div>

      <div className="divide-y divide-[#24262B]/75">
        {loading ? (
          [0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between px-5 py-3.5">
              <div className="h-4 w-40 rounded bg-[#141518] animate-pulse" />
              <div className="h-4 w-20 rounded bg-[#141518] animate-pulse" />
            </div>
          ))
        ) : rows.length === 0 ? (
          <p className="px-5 py-6 text-xs text-[#666A73]">
            Live status probe unavailable right now.
          </p>
        ) : (
          rows.map((row) => (
            <div
              key={row.key}
              className="naero-row-hover flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#F2F1ED]">{row.label}</p>
                <p className="text-[11px] font-mono text-[#666A73] mt-0.5 tabular-nums truncate">
                  {row.meta}
                </p>
              </div>
              <StatusLabel status={row.status} />
            </div>
          ))
        )}
      </div>
    </section>
  );
}
