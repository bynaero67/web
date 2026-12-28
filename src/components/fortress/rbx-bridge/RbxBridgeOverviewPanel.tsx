import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn, NAERO_TOKENS } from '../../../lib/designSystem';
import type { FortressSection } from '../../../types/naero';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import {
  AnimatedCount,
  BRIDGE_PANEL_CLASS,
  BRIDGE_SURFACE_CLASS,
  BridgeSkeletonCard,
  formatDuration,
  formatRelativeTime,
  formatTimestamp,
  getLogLevelStyle,
  getStateVisual,
  type RbxBridgeStatusDto,
} from './shared';

interface RbxBridgeOverviewPanelProps {
  onNavigateSection: (section: FortressSection) => void;
}

interface LoaderResponse {
  origin: string;
  mcpUrl?: string;
  loaderUrl?: string;
  loadstring?: string;
  endpoints: {
    handshake: string;
    poll?: string;
    result?: string;
    heartbeat: string;
    disconnect: string;
  };
  lua: string;
}

export function RbxBridgeOverviewPanel({ onNavigateSection }: RbxBridgeOverviewPanelProps) {
  const [status, setStatus] = useState<RbxBridgeStatusDto | null>(null);
  const [loader, setLoader] = useState<LoaderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [copiedLoader, setCopiedLoader] = useState(false);
  const [copiedLoadstring, setCopiedLoadstring] = useState(false);
  const [copiedMcpUrl, setCopiedMcpUrl] = useState(false);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [autoRefreshCfg, setAutoRefreshCfg] = useState<{ enabled: boolean; intervalSec: number }>({
    enabled: false,
    intervalSec: 15,
  });
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const [statusRes, loaderRes, configRes] = await Promise.all([
      apiFetch<RbxBridgeStatusDto & { error?: string }>('/api/fortress/rbx-bridge/status'),
      apiFetch<LoaderResponse>('/api/fortress/rbx-bridge/loader'),
      silent
        ? Promise.resolve(null)
        : apiFetch<{ config?: { autoRefresh?: boolean; refreshIntervalSeconds?: number } }>(
            '/api/fortress/rbx-bridge/config'
          ),
    ]);
    if (statusRes.ok) {
      setStatus(statusRes.data);
    } else if (!silent) {
      toast({
        type: 'error',
        title: 'Unable to load RBX Bridge status',
        description: statusRes.data?.error || 'Verify your Fortress admin session.',
      });
    }
    if (loaderRes.ok) {
      setLoader(loaderRes.data);
    }
    if (configRes && configRes.ok && configRes.data?.config) {
      setAutoRefreshCfg({
        enabled: Boolean(configRes.data.config.autoRefresh),
        intervalSec: Math.max(5, Math.min(300, Number(configRes.data.config.refreshIntervalSeconds) || 15)),
      });
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!autoRefreshCfg.enabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(true);
      }
    }, autoRefreshCfg.intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [autoRefreshCfg, loadAll]);

  const handleRefreshCheck = async () => {
    setChecking(true);
    const res = await apiFetch<{
      check?: { checked: boolean; healthy: boolean; error: string | null; latencyMs: number | null };
      status?: RbxBridgeStatusDto;
      error?: string;
    }>('/api/fortress/rbx-bridge/check', { method: 'POST' });

    if (res.ok && res.data.status) {
      setStatus(res.data.status);
      if (res.data.status.connected) {
        toast({
          type: 'success',
          title: 'Connection verified',
          description: res.data.check?.latencyMs
            ? `RBX Bridge responded in ${res.data.check.latencyMs}ms.`
            : 'RBX Bridge is online and communicating.',
        });
      } else if (res.data.check?.checked && !res.data.check.healthy) {
        toast({
          type: 'error',
          title: 'Connection failed',
          description: res.data.check.error || 'Could not reach the configured bridge server.',
        });
      } else {
        toast({
          type: 'info',
          title: 'Status refreshed',
          description: res.data.status.subtitle,
        });
      }
    } else {
      toast({
        type: 'error',
        title: 'Check failed',
        description: res.data?.error || 'Unable to verify RBX Bridge right now.',
      });
    }
    setChecking(false);
  };

  const handleCopyLoader = async () => {
    if (!loader?.lua) return;
    try {
      await navigator.clipboard.writeText(loader.lua);
      setCopiedLoader(true);
      toast({ type: 'copied', title: 'Full Lua source copied', description: 'Replace YOUR_BRIDGE_TOKEN before running.' });
      window.setTimeout(() => setCopiedLoader(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed', description: 'Select and copy the snippet manually.' });
    }
  };

  const handleCopyLoadstring = async () => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        loadstring?: string;
        expiresAt?: string | null;
        persistent?: boolean;
        error?: string;
      }>('/api/fortress/rbx-bridge/loader-ticket', { method: 'POST' });
      if (!res.ok || !res.data.ok || !res.data.loadstring) {
        toast({
          type: 'error',
          title: 'Could not create protected loadstring',
          description: res.data?.error || 'Try again in a moment.',
        });
        return;
      }
      await navigator.clipboard.writeText(res.data.loadstring);
      setCopiedLoadstring(true);
      toast({
        type: 'copied',
        title: 'Protected loadstring copied',
        description: 'Non-expiring protected link — master token stays hidden, revocable anytime.',
      });
      window.setTimeout(() => setCopiedLoadstring(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed', description: 'Allow clipboard access and try again.' });
    }
  };

  const handleRevokeTickets = async () => {
    const res = await apiFetch<{ ok: boolean; clearedTickets?: number; clearedSessions?: number }>(
      '/api/fortress/rbx-bridge/loader-ticket/revoke',
      { method: 'POST' }
    );
    if (res.ok && res.data.ok) {
      toast({
        type: 'success',
        title: 'Protected links revoked',
        description: `Cleared ${res.data.clearedTickets ?? 0} pending link(s) and ${res.data.clearedSessions ?? 0} session token(s).`,
      });
    } else {
      toast({ type: 'error', title: 'Could not revoke links' });
    }
  };

  const handleCopyMcpUrl = async () => {
    if (!loader?.mcpUrl) return;
    try {
      await navigator.clipboard.writeText(loader.mcpUrl);
      setCopiedMcpUrl(true);
      toast({ type: 'copied', title: 'MCP URL copied', description: 'Use Bearer auth with your MCP token.' });
      window.setTimeout(() => setCopiedMcpUrl(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed', description: 'Select and copy the URL manually.' });
    }
  };

  if (loading && !status) {
    return (
      <div className="space-y-6">
        <BridgeSkeletonCard className="h-52" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <BridgeSkeletonCard />
          <BridgeSkeletonCard />
          <BridgeSkeletonCard />
          <BridgeSkeletonCard />
        </div>
      </div>
    );
  }

  const current = status;
  const visual = getStateVisual(current?.state ?? 'unconfigured');
  const StateIcon = visual.icon;
  const isVerifiedConnected = Boolean(current?.connected);

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#747A87]">
            Integrations · Roblox Bridge
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
            RBX Bridge Control
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigateSection('rbx-bridge-config')}
            className="whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Configuration</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={checking}
            onClick={() => void handleRefreshCheck()}
            className="whitespace-nowrap"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', checking && 'animate-spin')} />
            <span>Refresh connection</span>
          </Button>
        </div>
      </div>

      {/* Connection Hero */}
      <motion.section
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
        className={cn(BRIDGE_PANEL_CLASS, 'relative overflow-hidden p-6 sm:p-8')}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#36383F]/30 blur-3xl"
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
                {isVerifiedConnected && !shouldReduce && (
                  <motion.span
                    animate={{ scale: [1, 1.9], opacity: [0.65, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                    className={cn('absolute inset-0 rounded-full', visual.ringClass)}
                  />
                )}
                <span className={cn('relative inline-flex h-3 w-3 rounded-full', visual.dotClass)} />
              </span>
              <span className={cn('font-mono text-xs font-semibold tracking-[0.16em]', visual.textClass)}>
                {current?.statusLabel ?? 'NOT CONFIGURED'}
              </span>
            </div>

            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
                RBX BRIDGE
              </h2>
              <p className="mt-1.5 text-sm sm:text-base text-[#A3ABB8] leading-relaxed">
                {current?.subtitle || 'Configure your bridge server URL or generate a client token to connect Roblox.'}
              </p>
              {current?.activeSession && (
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono text-[#A3ABB8]">
                  <span>
                    Executor:{' '}
                    <span className="text-[#F2F1ED]">
                      {current.activeSession.executorName || 'Unknown'}
                    </span>
                  </span>
                  <span>
                    Game:{' '}
                    <span className="text-[#F2F1ED]">
                      {current.activeSession.gameName || `Place ${current.activeSession.placeId ?? '—'}`}
                    </span>
                  </span>
                  {current.activeSession.robloxUsername && (
                    <span>
                      User:{' '}
                      <span className="text-[#F2F1ED]">{current.activeSession.robloxUsername}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 lg:min-w-[360px]">
            <div className="border-t border-[#41474C]/60 pt-3">
              <p className="text-[11px] text-[#747A87]">Server state</p>
              <p className={cn('mt-1 flex items-center gap-1.5 text-sm font-medium', visual.textClass)}>
                <StateIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{isVerifiedConnected ? 'Online' : current?.state === 'error' ? 'Unreachable' : 'Standby'}</span>
              </p>
            </div>
            <div className="border-t border-[#41474C]/60 pt-3">
              <p className="text-[11px] text-[#747A87]">Last heartbeat</p>
              <p className="mt-1 text-sm font-medium font-mono tabular-nums text-[#F2F1ED]">
                {formatRelativeTime(current?.lastHeartbeatAt ?? null)}
              </p>
            </div>
            <div className="border-t border-[#41474C]/60 pt-3 col-span-2 sm:col-span-1">
              <p className="text-[11px] text-[#747A87]">Connection uptime</p>
              <p className="mt-1 text-sm font-medium font-mono tabular-nums text-[#F2F1ED]">
                {isVerifiedConnected ? formatDuration(current?.uptimeSeconds ?? 0) : '—'}
              </p>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Four animated statistic cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Active Sessions',
            value: current?.activeSessions ?? 0,
            hint: `${current?.totalSessions ?? 0} total recorded`,
            icon: Users,
            isDuration: false,
          },
          {
            label: 'Total Requests',
            value: current?.totalRequests ?? 0,
            hint: 'Health checks & client traffic',
            icon: Activity,
            isDuration: false,
          },
          {
            label: 'Successful Requests',
            value: current?.successfulRequests ?? 0,
            hint: `${current?.failedRequests ?? 0} failed`,
            icon: CheckCircle2,
            isDuration: false,
          },
          {
            label: 'Connection Uptime',
            value: isVerifiedConnected ? current?.uptimeSeconds ?? 0 : 0,
            hint: isVerifiedConnected ? 'Live verified session' : 'Waiting for connection',
            icon: Clock,
            isDuration: true,
          },
        ].map((stat, idx) => {
          const Icon = stat.icon;
          return (
            <motion.div
              key={stat.label}
              initial={shouldReduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: idx * 0.04, ease: NAERO_TOKENS.ease }}
              whileHover={shouldReduce ? undefined : { y: -2 }}
              className={cn(
                BRIDGE_PANEL_CLASS,
                'p-5 transition-colors hover:border-[#5F6675]/80'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A3ABB8]">{stat.label}</span>
                <Icon className="w-4 h-4 text-[#747A87] shrink-0" />
              </div>
              <p className="mt-3 text-2xl sm:text-3xl font-semibold text-[#F2F1ED] tabular-nums font-mono">
                {stat.isDuration ? (
                  isVerifiedConnected ? formatDuration(stat.value) : '—'
                ) : (
                  <AnimatedCount value={stat.value} />
                )}
              </p>
              <p className="mt-1.5 text-xs text-[#747A87]">{stat.hint}</p>
            </motion.div>
          );
        })}
      </div>

      {/* Connection info & Capabilities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className={cn(BRIDGE_PANEL_CLASS, 'lg:col-span-6 p-6 flex flex-col')}>
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#41474C]/45">
            <div>
              <h3 className="text-base font-semibold text-[#F2F1ED]">Connection Information</h3>
              <p className="mt-0.5 text-xs text-[#747A87]">Private credentials stay encrypted on the server.</p>
            </div>
            <Server className="w-4 h-4 text-[#747A87] shrink-0" />
          </div>

          <dl className="mt-4 divide-y divide-[#41474C]/35 text-sm flex-1">
            {[
              { label: 'Bridge server URL', value: current?.serverUrl || 'Not configured (using native handshake)' },
              { label: 'Client identifier', value: current?.clientIdentifierMasked || 'naer•••ent' },
              { label: 'Connection protocol', value: current?.protocol || 'HTTPS / JSON' },
              {
                label: 'Server health',
                value: isVerifiedConnected
                  ? current?.lastExternalLatencyMs != null
                    ? `Healthy · ${current.lastExternalLatencyMs}ms`
                    : 'Healthy'
                  : current?.state === 'error'
                    ? current?.lastExternalHttpStatus
                      ? `HTTP ${current.lastExternalHttpStatus}`
                      : 'Unreachable'
                    : 'Unverified',
              },
              {
                label: 'Authentication status',
                value: current?.authenticated
                  ? current.hasClientToken
                    ? `Configured (${current.clientTokenPreview || 'token active'})`
                    : 'External token configured'
                  : 'Not configured',
              },
              {
                label: 'Last communication',
                value: current?.lastCommunicationAt ? formatTimestamp(current.lastCommunicationAt) : 'Never',
              },
            ].map((row) => (
              <div key={row.label} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-[#747A87] shrink-0">{row.label}</dt>
                <dd className="text-xs sm:text-sm text-[#F2F1ED] font-mono tabular-nums break-all sm:text-right">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={cn(BRIDGE_PANEL_CLASS, 'lg:col-span-6 p-6 flex flex-col')}>
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#41474C]/45">
            <div>
              <h3 className="text-base font-semibold text-[#F2F1ED]">Available Capabilities</h3>
              <p className="mt-0.5 text-xs text-[#747A87]">Derived directly from your live configuration.</p>
            </div>
            <ShieldCheck className="w-4 h-4 text-[#747A87] shrink-0" />
          </div>

          <ul className="mt-4 space-y-2.5 flex-1">
            {(current?.capabilities ?? []).map((cap) => (
              <li
                key={cap.id}
                className={cn(BRIDGE_SURFACE_CLASS, 'px-4 py-3 flex items-start justify-between gap-4')}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F2F1ED]">{cap.label}</p>
                  <p className="mt-0.5 text-xs text-[#747A87]">{cap.detail}</p>
                </div>
                <span
                  className={cn(
                    'text-xs font-mono shrink-0',
                    cap.available ? 'text-emerald-300' : 'text-[#747A87]'
                  )}
                >
                  {cap.available ? 'Ready' : 'Setup'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Recent Activity */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6')}>
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#41474C]/45">
          <div>
            <h3 className="text-base font-semibold text-[#F2F1ED]">Recent Activity</h3>
            <p className="mt-0.5 text-xs text-[#747A87]">Real connection, handshake, and heartbeat events.</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigateSection('rbx-bridge-logs')}
            className="whitespace-nowrap"
          >
            <span>View all logs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>

        {(current?.recentLogs ?? []).length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[#A3ABB8]">No bridge activity recorded yet.</p>
            <p className="mt-1 text-xs text-[#747A87]">
              Events appear here once you run a connection check or authenticate a Roblox client.
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[#41474C]/35">
            {current!.recentLogs.map((log) => {
              const style = getLogLevelStyle(log.level);
              return (
                <li key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <span className={cn('h-2 w-2 rounded-full shrink-0 mt-1.5 sm:mt-0', style.dot)} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm text-[#F2F1ED] truncate">{log.description}</p>
                      <p className="text-xs text-[#747A87] font-mono">
                        {log.eventType} · {log.status}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-[#747A87] font-mono tabular-nums shrink-0">
                    {formatRelativeTime(log.timestamp)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Roblox Loader Integration */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-6')}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#41474C]/45">
          <div>
            <h3 className="text-base font-semibold text-[#F2F1ED] flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#A3ABB8]" />
              <span>Roblox Loadstring &amp; MCP Server</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#747A87]">
              Paste the one-line loadstring into your executor. It connects to Naero, shows CONNECTED only after HTTP 200, and listens for MCP commands.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleRevokeTickets()}
              className="whitespace-nowrap"
            >
              Revoke links
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleCopyLoadstring()}
              className="whitespace-nowrap"
            >
              {copiedLoadstring ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLoadstring ? 'Copied' : 'Copy protected loadstring'}</span>
            </Button>
          </div>
        </div>

        {/* One-line loadstring + MCP endpoint */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-2.5')}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F2F1ED]">Protected executor loadstring</span>
              <button
                type="button"
                onClick={() => void handleCopyLoadstring()}
                className="text-xs text-[#A3ABB8] hover:text-[#F2F1ED] flex items-center gap-1 cursor-pointer"
              >
                {copiedLoadstring ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLoadstring ? 'Copied' : 'Mint & Copy'}</span>
              </button>
            </div>
            <pre className="rounded-lg border border-[#41474C]/60 bg-[#0A0B0F] px-3 py-2.5 text-xs font-mono text-emerald-200 overflow-x-auto naero-ui-scroll">
              <code>{loader?.loadstring || '-- Click Mint & Copy for a non-expiring protected link --'}</code>
            </pre>
            <p className="text-[11px] text-[#747A87]">
              Clicking copy auto-embeds a non-expiring protected link that persists across restarts. Your master bridge token is never put in the URL, and you can revoke links anytime.
            </p>
          </div>

          <div className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-2.5')}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F2F1ED]">MCP server URL</span>
              <button
                type="button"
                onClick={() => void handleCopyMcpUrl()}
                className="text-xs text-[#A3ABB8] hover:text-[#F2F1ED] flex items-center gap-1 cursor-pointer"
              >
                {copiedMcpUrl ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedMcpUrl ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="rounded-lg border border-[#41474C]/60 bg-[#0A0B0F] px-3 py-2.5 text-xs font-mono text-[#F2F1ED] overflow-x-auto naero-ui-scroll">
              <code>{loader?.mcpUrl || 'https://.../api/mcp'}</code>
            </pre>
            <p className="text-[11px] text-[#747A87]">
              {current?.hasMcpToken
                ? `MCP token active (${current.mcpTokenPreview || 'configured'}). Authenticate with Authorization: Bearer <token>.`
                : 'Generate an MCP token in Configuration to connect ChatGPT, Claude, or Cursor.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 min-w-0">
            <div className="rounded-xl border border-[#41474C]/60 bg-[#0A0B0F] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#41474C]/40 bg-[#212224]/50">
                <span className="flex items-center gap-2 text-xs font-mono text-[#A3ABB8]">
                  <Code2 className="w-3.5 h-3.5" />
                  <span>served by /api/rbx-bridge/loader.lua</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyLoader()}
                  disabled={!loader?.lua}
                  className="text-xs text-[#A3ABB8] hover:text-[#F2F1ED] flex items-center gap-1 cursor-pointer"
                >
                  {copiedLoader ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLoader ? 'Copied source' : 'Copy source'}</span>
                </button>
              </div>
              <pre className="p-4 text-xs leading-relaxed font-mono text-[#E2E6ED] overflow-x-auto max-h-[340px] naero-ui-scroll">
                <code>{loader?.lua || '-- Loading bridge loader snippet...'}</code>
              </pre>
            </div>
          </div>

          <div className="xl:col-span-4 space-y-4">
            {/* In-game overlay preview */}
            <div className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-3')}>
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#A3ABB8]">In-game overlay preview</p>
                {previewDismissed && (
                  <button
                    type="button"
                    onClick={() => setPreviewDismissed(false)}
                    className="text-xs text-[#A3ABB8] hover:text-[#F2F1ED] cursor-pointer"
                  >
                    Restore
                  </button>
                )}
              </div>

              {previewDismissed ? (
                <p className="py-6 text-center text-xs text-[#747A87]">Overlay dismissed</p>
              ) : (
                <div className="rounded-xl border border-[#41474C] bg-[#0F1016] px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                      <span className={cn('h-2.5 w-2.5 rounded-full', visual.dotClass)} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold tracking-[0.06em] text-[#F2F1ED]">NAERO</p>
                      <p className={cn('text-[11px] font-medium truncate', isVerifiedConnected ? 'text-emerald-300' : 'text-[#A3ABB8]')}>
                        {isVerifiedConnected ? 'RBX BRIDGE CONNECTED' : current?.statusLabel || 'WAITING FOR HANDSHAKE'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewDismissed(true)}
                    aria-label="Close overlay preview"
                    className="h-6 w-6 rounded-md bg-[#212224] text-[#A3ABB8] hover:text-[#F2F1ED] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Instructions & troubleshooting */}
            <div className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-2.5 text-xs text-[#A3ABB8]')}>
              <p className="font-semibold text-[#F2F1ED]">Setup checklist</p>
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed text-[#747A87]">
                <li>Open <span className="text-[#A3ABB8]">Configuration</span> and generate a client token.</li>
                <li>Replace <code className="font-mono text-[#F2F1ED]">YOUR_BRIDGE_TOKEN</code> in the Lua snippet.</li>
                <li>Run the script in an executor that supports HTTP requests.</li>
                <li>Click <span className="text-[#A3ABB8]">Refresh connection</span> to confirm your session appears.</li>
              </ol>
              <p className="pt-2 border-t border-[#41474C]/40 text-[#747A87]">
                If the overlay shows <span className="text-rose-300">CONNECTION FAILED</span>, confirm the token matches and your site URL uses HTTPS.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
