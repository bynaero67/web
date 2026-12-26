import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Clock,
  Gamepad2,
  Power,
  Radio,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn, NAERO_TOKENS } from '../../../lib/designSystem';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Overlay';
import { useToast } from '../../ui/Toast';
import {
  BRIDGE_PANEL_CLASS,
  BRIDGE_SURFACE_CLASS,
  BridgeSkeletonCard,
  formatDuration,
  formatRelativeTime,
  formatTimestamp,
  type RbxBridgeSession,
} from './shared';

type SessionFilter = 'all' | 'connected' | 'stale' | 'disconnected';

export function RbxBridgeSessionsPanel() {
  const [sessions, setSessions] = useState<RbxBridgeSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<SessionFilter>('all');
  const [selected, setSelected] = useState<RbxBridgeSession | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const loadSessions = useCallback(async (showToast = false) => {
    if (showToast) setRefreshing(true);
    else setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (statusFilter !== 'all') params.set('status', statusFilter);
    const qs = params.toString();
    const res = await apiFetch<{ sessions: RbxBridgeSession[]; error?: string }>(
      `/api/fortress/rbx-bridge/sessions${qs ? `?${qs}` : ''}`
    );
    if (res.ok) {
      setSessions(res.data.sessions || []);
      if (showToast) {
        toast({
          type: 'success',
          title: 'Sessions refreshed',
          description: `${(res.data.sessions || []).length} session(s) returned.`,
        });
      }
    } else {
      toast({
        type: 'error',
        title: 'Unable to load sessions',
        description: res.data?.error || 'Try refreshing again.',
      });
    }
    setLoading(false);
    setRefreshing(false);
  }, [search, statusFilter, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSessions(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadSessions]);

  const handleDisconnect = async (session: RbxBridgeSession) => {
    setDisconnectingId(session.id);
    const res = await apiFetch<{ ok?: boolean; session?: RbxBridgeSession; error?: string }>(
      `/api/fortress/rbx-bridge/sessions/${encodeURIComponent(session.id)}/disconnect`,
      { method: 'POST' }
    );
    if (res.ok) {
      toast({
        type: 'success',
        title: 'Session disconnected',
        description: session.robloxUsername || session.clientIdMasked,
      });
      setSelected(null);
      await loadSessions(false);
    } else {
      toast({
        type: 'error',
        title: 'Disconnect failed',
        description: res.data?.error || 'Unable to disconnect this session.',
      });
    }
    setDisconnectingId(null);
  };

  const getSessionDurationSec = (s: RbxBridgeSession) => {
    const start = new Date(s.connectedAt).getTime();
    const end = s.disconnectedAt ? new Date(s.disconnectedAt).getTime() : Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
    return Math.max(0, Math.floor((end - start) / 1000));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#747A87]">
            Integrations · RBX Bridge
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
            Roblox Sessions
          </h1>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={refreshing}
          onClick={() => void loadSessions(true)}
          className="whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
          <span>Refresh sessions</span>
        </Button>
      </div>

      {/* Filters */}
      <div className={cn(BRIDGE_PANEL_CLASS, 'p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3')}>
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#747A87] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by session ID, username, user ID, or game..."
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-sm text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#212224] border border-[#41474C]/60 overflow-x-auto">
          {(['all', 'connected', 'stale', 'disconnected'] as SessionFilter[]).map((item) => {
            const active = statusFilter === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setStatusFilter(item)}
                className={cn(
                  'px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  active ? 'bg-[#36383F] text-[#F2F1ED]' : 'text-[#747A87] hover:text-[#F2F1ED]'
                )}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <BridgeSkeletonCard />
          <BridgeSkeletonCard />
          <BridgeSkeletonCard />
        </div>
      ) : sessions.length === 0 ? (
        <div className={cn(BRIDGE_PANEL_CLASS, 'px-6 py-16 text-center')}>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#484A51]/60 bg-[#212224]">
            <Radio className="h-5 w-5 text-[#747A87]" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F2F1ED]">No Roblox sessions connected</h2>
          <p className="mt-1.5 text-sm text-[#747A87] max-w-md mx-auto">
            Active clients appear here automatically once a Roblox executor authenticates with your RBX Bridge handshake or an external bridge server syncs sessions.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sessions.map((s, idx) => {
            const statusColor =
              s.status === 'connected'
                ? 'text-emerald-300'
                : s.status === 'stale'
                  ? 'text-amber-300'
                  : 'text-[#747A87]';
            const dotColor =
              s.status === 'connected'
                ? 'bg-emerald-400'
                : s.status === 'stale'
                  ? 'bg-amber-400'
                  : 'bg-[#747A87]';

            return (
              <motion.button
                key={s.id}
                type="button"
                initial={shouldReduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.03, ease: NAERO_TOKENS.ease }}
                whileHover={shouldReduce ? undefined : { y: -2 }}
                onClick={() => setSelected(s)}
                className={cn(
                  BRIDGE_PANEL_CLASS,
                  'p-5 text-left transition-colors hover:border-[#5F6675] cursor-pointer flex flex-col gap-4'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={cn('h-2 w-2 rounded-full shrink-0', dotColor)} aria-hidden="true" />
                      <span className={cn('font-mono text-[11px] uppercase tracking-[0.12em]', statusColor)}>
                        {s.status}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-[#F2F1ED] truncate flex items-center gap-2">
                      <User className="w-3.5 h-3.5 text-[#747A87] shrink-0" />
                      <span>{s.robloxUsername || s.clientIdMasked}</span>
                    </h3>
                    <p className="mt-0.5 text-xs font-mono text-[#747A87] truncate">
                      {s.robloxUserId ? `User ID: ${s.robloxUserId}` : s.id}
                    </p>
                  </div>
                </div>

                <div className={cn(BRIDGE_SURFACE_CLASS, 'px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs')}>
                  <span className="flex items-center gap-1.5 text-[#A3ABB8] truncate">
                    <Gamepad2 className="w-3.5 h-3.5 text-[#747A87] shrink-0" />
                    <span className="truncate">{s.gameName || 'Unknown experience'}</span>
                  </span>
                  {s.placeId && (
                    <span className="font-mono text-[#747A87] shrink-0 tabular-nums">{s.placeId}</span>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-[#747A87] pt-1 border-t border-[#41474C]/35">
                  <span className="font-mono tabular-nums">
                    Heartbeat {formatRelativeTime(s.lastHeartbeatAt)}
                  </span>
                  <span className="flex items-center gap-1 font-mono tabular-nums text-[#A3ABB8]">
                    <Clock className="w-3 h-3" />
                    {formatDuration(getSessionDurationSec(s))}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Session Details Modal */}
      <Dialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.robloxUsername || selected?.clientIdMasked || 'Session details'}
        subtitle={selected ? `${selected.status.toUpperCase()} · ${selected.source === 'native_handshake' ? 'Native handshake' : 'External bridge'}` : undefined}
        maxWidthClass="max-w-lg"
      >
        {selected && (
          <div className="space-y-5">
            <dl className="divide-y divide-[#41474C]/35 text-sm">
              {[
                { label: 'Session ID', value: selected.id },
                { label: 'Roblox username', value: selected.robloxUsername || 'Unavailable' },
                { label: 'User ID', value: selected.robloxUserId ? String(selected.robloxUserId) : 'Unavailable' },
                { label: 'Experience', value: selected.gameName || 'Unavailable' },
                { label: 'Place ID', value: selected.placeId ? String(selected.placeId) : 'Unavailable' },
                { label: 'Executor', value: selected.executorName || 'Not reported' },
                { label: 'Connected at', value: formatTimestamp(selected.connectedAt) },
                { label: 'Last heartbeat', value: formatTimestamp(selected.lastHeartbeatAt) },
                { label: 'Session duration', value: formatDuration(getSessionDurationSec(selected)) },
                { label: 'Requests handled', value: String(selected.requestCount) },
              ].map((row) => (
                <div key={row.label} className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-[#747A87]">{row.label}</dt>
                  <dd className="text-xs font-mono text-[#F2F1ED] text-right break-all">{row.value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#41474C]/40">
              <Button variant="secondary" size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
              {selected.status !== 'disconnected' && (
                <Button
                  variant="danger"
                  size="sm"
                  loading={disconnectingId === selected.id}
                  onClick={() => void handleDisconnect(selected)}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Disconnect session</span>
                </Button>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
