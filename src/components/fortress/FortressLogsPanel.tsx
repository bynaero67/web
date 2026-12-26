import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type { AuditLogDto } from '../../types/naero';
import { NaeroDropdown } from '../dropdowns';
import { Button } from '../ui/Button';
import { SearchBar } from '../ui/Controls';

const EVENT_TYPES = [
  'all',
  'key_generation',
  'key_revocation',
  'key_modification',
  'key_redemption',
  'verification_started',
  'checkpoint_completed',
  'postback_rejected',
  'claim_successful',
  'loader_published',
  'loader_rollback',
  'admin_login',
  'admin_settings_changed',
];

export function FortressLogsPanel() {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [eventType, setEventType] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ eventType });
    if (search.trim()) params.set('search', search.trim());
    const res = await apiFetch<{ logs?: AuditLogDto[] }>(`/api/fortress/logs?${params.toString()}`);
    if (res.ok && res.data.logs) {
      setLogs(res.data.logs);
    }
    setLoading(false);
  }, [eventType, search]);

  useEffect(() => {
    const timer = setTimeout(() => void loadLogs(), 180);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Security & Audit Trail</h2>
          <p className="text-xs text-[#666A73] mt-0.5">
            Immutable operational log with automatic scrubbing of plaintext keys, tokens, and secrets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search actor, event, target..."
            compact
            className="w-56"
          />
          <div className="w-48">
            <NaeroDropdown
              value={eventType}
              onChange={setEventType}
              searchable
              options={EVENT_TYPES.map((ev) => ({
                value: ev,
                label: ev === 'all' ? 'All Events' : ev,
              }))}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={() => void loadLogs()}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-hidden">
        <div className="divide-y divide-[#24262B]/70 max-h-[600px] overflow-y-auto">
          {loading ? (
            <div className="p-10 text-center text-xs text-[#666A73]">Loading audit trail...</div>
          ) : logs.length === 0 ? (
            <div className="p-10 text-center">
              <ScrollText className="w-6 h-6 text-[#666A73] mx-auto mb-2" />
              <p className="text-xs text-[#666A73]">No matching audit log events.</p>
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-[#24262B]/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-white">{log.eventType}</span>
                    <span
                      className={cn(
                        'px-1.5 py-0.5 rounded border text-[10px] uppercase',
                        log.result === 'success'
                          ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                          : 'bg-[#B51F32]/12 border-[#B51F32]/35 text-[#B51F32]'
                      )}
                    >
                      {log.result}
                    </span>
                    <span className="text-[#D8D8D5]">by {log.actorLabel}</span>
                    {log.targetId && (
                      <span className="font-mono text-[11px] text-[#666A73]">
                        [{log.targetType}:{log.targetId.slice(0, 12)}]
                      </span>
                    )}
                  </div>
                  {Object.keys(log.metadataJson || {}).length > 0 && (
                    <p className="font-mono text-[11px] text-[#666A73] mt-1 truncate">
                      {JSON.stringify(log.metadataJson)}
                    </p>
                  )}
                </div>

                <div className="text-[11px] font-mono text-[#666A73] shrink-0 tabular-nums">
                  {new Date(log.createdAt).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
