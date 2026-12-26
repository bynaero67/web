import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Clock, Radio, WifiOff, AlertTriangle } from 'lucide-react';
import { cn } from '../../../lib/designSystem';

export type RbxBridgeConnectionState =
  | 'connected'
  | 'waiting'
  | 'disconnected'
  | 'error'
  | 'unconfigured';

export type RbxBridgeLogLevel = 'success' | 'info' | 'warning' | 'error';

export interface RbxBridgeCapability {
  id: string;
  label: string;
  available: boolean;
  detail: string;
}

export interface RbxBridgeActivityLog {
  id: string;
  timestamp: string;
  eventType: string;
  level: RbxBridgeLogLevel;
  status: string;
  description: string;
  sessionId?: string | null;
}

export interface RbxBridgeSession {
  id: string;
  robloxUsername: string | null;
  robloxUserId: number | null;
  gameName: string | null;
  placeId: number | null;
  executorName: string | null;
  clientIdMasked: string;
  status: 'connected' | 'stale' | 'disconnected';
  source: 'native_handshake' | 'external_server';
  connectedAt: string;
  lastHeartbeatAt: string;
  disconnectedAt: string | null;
  requestCount: number;
}

export interface RbxBridgeStatusDto {
  state: RbxBridgeConnectionState;
  connected: boolean;
  statusLabel: string;
  subtitle: string;
  activeSessions: number;
  totalSessions: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  uptimeSeconds: number;
  serverUptimeSeconds: number;
  lastHeartbeatAt: string | null;
  lastCommunicationAt: string | null;
  lastExternalCheckAt: string | null;
  lastExternalHttpStatus: number | null;
  lastExternalLatencyMs: number | null;
  lastExternalError: string | null;
  serverUrl: string | null;
  healthPath: string;
  protocol: string;
  clientIdentifierMasked: string;
  authenticated: boolean;
  hasAuthToken: boolean;
  hasClientToken: boolean;
  clientTokenPreview: string | null;
  hasMcpToken?: boolean;
  mcpTokenPreview?: string | null;
  activeSession?: {
    id: string;
    robloxUsername: string | null;
    robloxUserId: number | null;
    gameName: string | null;
    placeId: number | null;
    executorName: string | null;
    lastHeartbeatAt: string;
  } | null;
  capabilities: RbxBridgeCapability[];
  recentLogs: RbxBridgeActivityLog[];
}

export interface RbxBridgeConfigDto {
  serverUrl: string;
  healthPath: string;
  sessionsPath: string;
  autoRefresh: boolean;
  refreshIntervalSeconds: number;
  heartbeatTimeoutSeconds: number;
  retryAttempts: number;
  retryDelaySeconds: number;
  protocol: string;
  clientIdentifier: string;
}

export const BRIDGE_PANEL_CLASS =
  'rounded-2xl border border-[#41474C]/65 bg-[#0F1016]/90 backdrop-blur-md shadow-[0_18px_48px_-28px_rgba(0,0,0,0.85)]';

export const BRIDGE_SURFACE_CLASS =
  'rounded-xl border border-[#484A51]/50 bg-[#212224]/75';

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getStateVisual(state: RbxBridgeConnectionState) {
  switch (state) {
    case 'connected':
      return {
        dotClass: 'bg-emerald-400',
        ringClass: 'bg-emerald-400/35',
        textClass: 'text-emerald-300',
        borderClass: 'border-emerald-500/35',
        bgClass: 'bg-emerald-500/8',
        icon: CheckCircle2,
      };
    case 'waiting':
      return {
        dotClass: 'bg-[#A3ABB8]',
        ringClass: 'bg-[#A3ABB8]/20',
        textClass: 'text-[#A3ABB8]',
        borderClass: 'border-[#5F6675]/45',
        bgClass: 'bg-[#2C2F35]/50',
        icon: Clock,
      };
    case 'error':
      return {
        dotClass: 'bg-rose-400',
        ringClass: 'bg-rose-400/25',
        textClass: 'text-rose-300',
        borderClass: 'border-rose-500/35',
        bgClass: 'bg-rose-500/8',
        icon: AlertTriangle,
      };
    case 'disconnected':
      return {
        dotClass: 'bg-amber-400',
        ringClass: 'bg-amber-400/25',
        textClass: 'text-amber-300',
        borderClass: 'border-amber-500/35',
        bgClass: 'bg-amber-500/8',
        icon: WifiOff,
      };
    default:
      return {
        dotClass: 'bg-[#747A87]',
        ringClass: 'bg-[#747A87]/15',
        textClass: 'text-[#A3ABB8]',
        borderClass: 'border-[#484A51]/55',
        bgClass: 'bg-[#212224]/60',
        icon: Radio,
      };
  }
}

export function getLogLevelStyle(level: RbxBridgeLogLevel) {
  switch (level) {
    case 'success':
      return { text: 'text-emerald-300', bg: 'bg-emerald-500/10', dot: 'bg-emerald-400' };
    case 'warning':
      return { text: 'text-amber-300', bg: 'bg-amber-500/10', dot: 'bg-amber-400' };
    case 'error':
      return { text: 'text-rose-300', bg: 'bg-rose-500/10', dot: 'bg-rose-400' };
    default:
      return { text: 'text-[#A3ABB8]', bg: 'bg-[#2C2F35]/70', dot: 'bg-[#747A87]' };
  }
}

export function AnimatedCount({ value, className }: { value: number; className?: string }) {
  const shouldReduce = useReducedMotion();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (shouldReduce) {
      setDisplay(value);
      return;
    }
    const start = display;
    const delta = value - start;
    if (delta === 0) return;
    const duration = 380;
    const startTime = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + delta * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, shouldReduce]);

  return (
    <motion.span
      key={value}
      initial={shouldReduce ? false : { opacity: 0.75 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      className={cn('tabular-nums font-mono', className)}
    >
      {display.toLocaleString()}
    </motion.span>
  );
}

export function BridgeSkeletonCard({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[#41474C]/40 bg-[#0F1016]/70 p-6 animate-pulse',
        className
      )}
    >
      <div className="h-3 w-24 rounded bg-[#2C2F35]" />
      <div className="mt-4 h-8 w-36 rounded bg-[#212224]" />
      <div className="mt-3 h-3 w-48 rounded bg-[#2C2F35]/70" />
    </div>
  );
}
