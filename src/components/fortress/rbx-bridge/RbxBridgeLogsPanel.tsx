import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { RefreshCw, ScrollText, Search } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn, NAERO_TOKENS } from '../../../lib/designSystem';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import {
  BRIDGE_PANEL_CLASS,
  BridgeSkeletonCard,
  formatTimestamp,
  getLogLevelStyle,
  type RbxBridgeActivityLog,
  type RbxBridgeLogLevel,
} from './shared';

type LevelFilter = 'all' | RbxBridgeLogLevel;

export function RbxBridgeLogsPanel() {
  const [logs, setLogs] = useState<RbxBridgeActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const loadLogs = useCallback(async (showToast = false) => {
    if (showToast) setRefreshing(true);
    else setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (level !== 'all') params.set('level', level);
    const qs = params.toString();
    const res = await apiFetch<{ logs: RbxBridgeActivityLog[]; error?: string }>(
      `/api/fortress/rbx-bridge/logs${qs ? `?${qs}` : ''}`
    );
    if (res.ok) {
      setLogs(res.data.logs || []);
      if (showToast) {
        toast({
          type: 'success',
          title: 'Logs refreshed',
          description: `${(res.data.logs || []).length} event(s) loaded.`,
        });
      }
    } else {
      toast({
        type: 'error',
        title: 'Unable to load activity logs',
        description: res.data?.error || 'Try refreshing again.',
      });
    }
    setLoading(false);
    setRefreshing(false);
  }, [search, level, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#747A87]">
            Integrations · RBX Bridge
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
            Activity Logs
          </h1>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={refreshing}
          onClick={() => void loadLogs(true)}
          className="whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
          <span>Refresh logs</span>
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
            placeholder="Filter by event, status, session ID, or description..."
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-sm text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#212224] border border-[#41474C]/60 overflow-x-auto">
          {(['all', 'success', 'info', 'warning', 'error'] as LevelFilter[]).map((item) => {
            const active = level === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setLevel(item)}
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

      {loading ? (
        <div className="space-y-3">
          <BridgeSkeletonCard className="h-20" />
          <BridgeSkeletonCard className="h-20" />
          <BridgeSkeletonCard className="h-20" />
        </div>
      ) : logs.length === 0 ? (
        <div className={cn(BRIDGE_PANEL_CLASS, 'px-6 py-16 text-center')}>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#484A51]/60 bg-[#212224]">
            <ScrollText className="h-5 w-5 text-[#747A87]" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F2F1ED]">No activity logs found</h2>
          <p className="mt-1.5 text-sm text-[#747A87] max-w-md mx-auto">
            Real connection checks, client authentications, heartbeats, and disconnects will be recorded here automatically.
          </p>
        </div>
      ) : (
        <div className={cn(BRIDGE_PANEL_CLASS, 'overflow-hidden')}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#41474C]/50 text-[11px] font-mono uppercase tracking-[0.1em] text-[#747A87]">
                  <th className="py-3.5 px-5 font-medium">Timestamp</th>
                  <th className="py-3.5 px-4 font-medium">Event</th>
                  <th className="py-3.5 px-4 font-medium">Status</th>
                  <th className="py-3.5 px-5 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#41474C]/30 text-sm">
                {logs.map((log, idx) => {
                  const style = getLogLevelStyle(log.level);
                  return (
                    <motion.tr
                      key={log.id}
                      initial={shouldReduce ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.25), ease: NAERO_TOKENS.ease }}
                      className="hover:bg-[#212224]/60 transition-colors"
                    >
                      <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-[#747A87] whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-[#F2F1ED] whitespace-nowrap">
                        {log.eventType}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={cn('inline-flex items-center gap-1.5 text-xs font-mono', style.text)}>
                          <span className={cn('h-1.5 w-1.5 rounded-full', style.dot)} aria-hidden="true" />
                          <span>{log.status}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-sm text-[#A3ABB8] min-w-[240px]">
                        {log.description}
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
