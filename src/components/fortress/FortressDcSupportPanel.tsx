import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Globe,
  History,
  Inbox,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { NaeroDropdown } from '../dropdowns';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

type DiscordRequestCategory = 'game-request' | 'script-support' | 'bug-report' | 'key-help' | 'support';
type DiscordRequestStatus = 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed';
type ReportSource = 'all' | 'website' | 'discord' | 'telegram';

interface DiscordRequestMessage {
  id: string;
  senderType: 'user' | 'admin';
  senderName: string;
  senderId: string;
  content: string;
  deliveredVia: string;
  deliveryError?: string | null;
  createdAt: string;
}

interface DiscordRequestRecord {
  id: string;
  ticketCode: string;
  category: DiscordRequestCategory;
  status: DiscordRequestStatus;
  discordUserId: string;
  discordUsername: string;
  discordTag: string;
  discordAvatarUrl: string | null;
  guildId: string;
  channelId: string;
  channelName: string | null;
  subject: string;
  details: string;
  extraMeta?: Record<string, string>;
  messages: DiscordRequestMessage[];
  reviewedByAdminId: string | null;
  createdAt: string;
  updatedAt: string;
}

const CATEGORY_LABELS: Record<DiscordRequestCategory, string> = {
  support: 'General Support',
  'script-support': 'Script Support',
  'bug-report': 'Bug Report',
  'game-request': 'Game Request',
  'key-help': 'Key Help',
};

const SOURCE_META: Record<
  Exclude<ReportSource, 'all'>,
  { label: string; badgeClass: string; icon: typeof Globe; replyLabel: string; replyPlaceholder: string }
> = {
  website: {
    label: 'Website',
    badgeClass: 'bg-[#F2F1ED]/15 text-[#F2F1ED] border-[#B51F32]/30',
    icon: Globe,
    replyLabel: 'Send Email Reply',
    replyPlaceholder: 'Write an email reply sent from support@naero.cyou...',
  },
  discord: {
    label: 'Discord',
    badgeClass: 'bg-[#A8ABB2]/15 text-[#A8ABB2] border-[#A8ABB2]/30',
    icon: MessageSquare,
    replyLabel: 'Send Discord DM',
    replyPlaceholder: 'Write a reply to DM directly to this Discord user...',
  },
  telegram: {
    label: 'Telegram',
    badgeClass: 'bg-[#92949A]/15 text-[#92949A] border-[#92949A]/30',
    icon: Send,
    replyLabel: 'Send Telegram Reply',
    replyPlaceholder: 'Write a reply delivered straight to this Telegram user...',
  },
};

const QUICK_REPLIES = [
  {
    label: 'Investigating',
    text: 'Thanks for reaching out — we received your report and are looking into it now. We will follow up as soon as we have an update.',
    status: 'reviewing' as const,
  },
  {
    label: 'Fixed / Resolved',
    text: 'Your issue has been resolved. Please restart your loader and try again, and reply if anything else comes up.',
    status: 'resolved' as const,
  },
  {
    label: 'Need Info',
    text: 'Could you reply with your executor name, platform (PC/Mobile), and any console error text so we can help faster?',
    status: 'reviewing' as const,
  },
  {
    label: 'Approved',
    text: 'Good news — your request has been approved! Keep an eye on #updates and #announcements for the release.',
    status: 'approved' as const,
  },
];

function resolvePlatform(record: DiscordRequestRecord): Exclude<ReportSource, 'all'> {
  const raw = (record.extraMeta?.platform || '').toLowerCase();
  if (raw === 'telegram') return 'telegram';
  if (raw === 'website') return 'website';
  return 'discord';
}

function formatRelativeAge(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString();
}

function getStatusClass(status: DiscordRequestStatus): string {
  switch (status) {
    case 'open':
      return 'bg-[#92949A]/20 text-[#92949A] border-[#92949A]/35';
    case 'reviewing':
      return 'bg-[#A8ABB2]/20 text-[#A8ABB2] border-[#A8ABB2]/30';
    case 'approved':
    case 'resolved':
      return 'bg-[#F2F1ED]/20 text-[#F2F1ED] border-[#B51F32]/30';
    default:
      return 'bg-[#24262B] text-[#F2F1ED] border-[#24262B]/40';
  }
}

export function FortressDcSupportPanel() {
  const { toast } = useToast();
  const [allRequests, setAllRequests] = useState<DiscordRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingOld, setSyncingOld] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<ReportSource>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [replyText, setReplyText] = useState('');
  const [replyNextStatus, setReplyNextStatus] = useState<'reviewing' | 'approved' | 'resolved' | 'closed'>('resolved');
  const [alsoNotifyChannel, setAlsoNotifyChannel] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [lastSyncInfo, setLastSyncInfo] = useState<{
    imported: number;
    skipped: number;
    channels: string[];
  } | null>(null);

  const loadRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const params = new URLSearchParams({
      category: categoryFilter,
      status: statusFilter,
      search: search.trim(),
      limit: '500',
    });
    const res = await apiFetch<{ requests?: DiscordRequestRecord[]; error?: string }>(
      `/api/fortress/bot/requests?${params.toString()}`
    );
    if (res.ok && Array.isArray(res.data.requests)) {
      setAllRequests(res.data.requests);
    } else if (!silent) {
      toast({
        type: 'error',
        title: 'Load Failed',
        description: res.data?.error || 'Could not load support reports.',
      });
    }
    if (!silent) setLoading(false);
  }, [categoryFilter, statusFilter, search, toast]);

  useEffect(() => {
    void loadRequests(false);
  }, [loadRequests]);

  const sourceCounts = useMemo(() => {
    const counts = { all: allRequests.length, website: 0, discord: 0, telegram: 0 };
    for (const r of allRequests) {
      counts[resolvePlatform(r)] += 1;
    }
    return counts;
  }, [allRequests]);

  const requests = useMemo(() => {
    if (sourceFilter === 'all') return allRequests;
    return allRequests.filter((r) => resolvePlatform(r) === sourceFilter);
  }, [allRequests, sourceFilter]);

  useEffect(() => {
    setSelectedId((prev) =>
      prev && requests.some((r) => r.id === prev) ? prev : (requests[0]?.id ?? null)
    );
  }, [requests]);

  const stats = useMemo(() => {
    let open = 0;
    let reviewing = 0;
    let resolved = 0;
    for (const r of requests) {
      if (r.status === 'open') open += 1;
      else if (r.status === 'reviewing') reviewing += 1;
      else if (r.status === 'resolved' || r.status === 'approved' || r.status === 'closed') resolved += 1;
    }
    return { total: requests.length, open, reviewing, resolved };
  }, [requests]);

  const selected = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId]
  );

  const selectedPlatform = selected ? resolvePlatform(selected) : 'discord';
  const selectedSourceMeta = SOURCE_META[selectedPlatform];

  const handleSyncOld = async () => {
    setSyncingOld(true);
    const res = await apiFetch<{
      ok?: boolean;
      imported?: number;
      skipped?: number;
      scannedChannels?: string[];
      error?: string;
    }>('/api/fortress/bot/requests/sync-old', { method: 'POST' });

    if (res.ok && res.data.ok) {
      const imported = res.data.imported ?? 0;
      const skipped = res.data.skipped ?? 0;
      const channels = res.data.scannedChannels ?? [];
      setLastSyncInfo({ imported, skipped, channels });
      toast({
        type: 'success',
        title: imported > 0 ? `Imported ${imported} Old Request${imported === 1 ? '' : 's'}` : 'History Up to Date',
        description: `Scanned ${channels.join(', ') || 'support channels'} (${skipped} already saved).`,
      });
      await loadRequests(true);
    } else {
      toast({
        type: 'error',
        title: 'Sync Failed',
        description: res.data?.error || 'Could not scan Discord channels for old requests.',
      });
    }
    setSyncingOld(false);
  };

  const handleUpdateStatus = async (requestId: string, nextStatus: DiscordRequestStatus) => {
    setUpdatingStatus(true);
    const res = await apiFetch<{ ok?: boolean; request?: DiscordRequestRecord; error?: string }>(
      `/api/fortress/bot/requests/${encodeURIComponent(requestId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      }
    );
    if (res.ok && res.data.request) {
      setAllRequests((prev) =>
        prev.map((item) => (item.id === requestId ? res.data.request! : item))
      );
      toast({
        type: 'success',
        title: 'Status Updated',
        description: `${res.data.request.ticketCode} marked as ${nextStatus}.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Update Failed',
        description: res.data?.error || 'Unable to update report status.',
      });
    }
    setUpdatingStatus(false);
  };

  const handleSendReply = async () => {
    if (!selected) return;
    const message = replyText.trim();
    if (!message) {
      toast({
        type: 'error',
        title: 'Empty Reply',
        description: 'Write a message before sending.',
      });
      return;
    }

    setSendingReply(true);
    const res = await apiFetch<{
      ok?: boolean;
      request?: DiscordRequestRecord;
      delivery?: { dmDelivered?: boolean; dmError?: string | null };
      error?: string;
    }>(`/api/fortress/bot/requests/${encodeURIComponent(selected.id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({
        message,
        status: replyNextStatus,
        alsoNotifyChannel: selectedPlatform === 'discord' ? alsoNotifyChannel : false,
      }),
    });

    if (res.ok && res.data.request) {
      setAllRequests((prev) =>
        prev.map((item) => (item.id === selected.id ? res.data.request! : item))
      );
      setReplyText('');
      const delivered = Boolean(res.data.delivery?.dmDelivered);
      const channelLabel =
        selectedPlatform === 'website'
          ? 'Email'
          : selectedPlatform === 'telegram'
            ? 'Telegram Message'
            : 'Discord DM';

      toast({
        type: delivered ? 'success' : 'warning',
        title: delivered ? `${channelLabel} Sent` : 'Reply Saved (Delivery Pending)',
        description: delivered
          ? `Delivered reply on ${selected.ticketCode} to ${selected.discordTag || selected.discordUsername}.`
          : res.data.delivery?.dmError || 'Reply was saved in the ticket thread.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Reply Failed',
        description: res.data?.error || 'Could not deliver reply.',
      });
    }
    setSendingReply(false);
  };

  const sourceTabs: Array<{ id: ReportSource; label: string; count: number; icon: typeof Inbox }> = [
    { id: 'all', label: 'All Sources', count: sourceCounts.all, icon: Inbox },
    { id: 'website', label: 'Website', count: sourceCounts.website, icon: Globe },
    { id: 'discord', label: 'Discord', count: sourceCounts.discord, icon: MessageSquare },
    { id: 'telegram', label: 'Telegram', count: sourceCounts.telegram, icon: Send },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Inbox className="w-5 h-5 text-white" />
            <h2 className="font-display text-lg font-semibold text-white tracking-tight">
              SUPPORT REPORTS
            </h2>
          </div>
          <p className="text-xs text-[#D8D8D5] mt-1">
            Unified inbox for every report submitted from the Website (<span className="font-mono text-[#F2F1ED]">support@naero.cyou</span>), Discord server, and Telegram bot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(sourceFilter === 'all' || sourceFilter === 'discord') && (
            <Button
              variant="secondary"
              size="sm"
              loading={syncingOld}
              loadingText="Scanning Discord..."
              onClick={() => void handleSyncOld()}
            >
              <History className="w-3.5 h-3.5" />
              <span>Sync Discord History</span>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={() => void loadRequests(false)}
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Source Switcher Tabs */}
      <div
        role="tablist"
        aria-label="Filter support reports by source"
        className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#161820]/90 border border-[#24262B] p-1.5"
      >
        {sourceTabs.map((tab) => {
          const Icon = tab.icon;
          const active = sourceFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSourceFilter(tab.id)}
              className={cn(
                'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all duration-150 cursor-pointer border',
                active
                  ? 'bg-[#24262B] border-[#383B42] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : 'bg-transparent border-transparent text-[#D8D8D5] hover:text-white hover:bg-[#141518]/70'
              )}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums',
                  active ? 'bg-[#08090B] text-white' : 'bg-[#141518] text-[#666A73]'
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73]">
            {sourceFilter === 'all' ? 'Total Reports' : `${SOURCE_META[sourceFilter].label} Reports`}
          </p>
          <p className="font-display text-xl font-semibold text-white tabular-nums mt-0.5">{stats.total}</p>
        </div>
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73]">Open</p>
          <p className="font-display text-xl font-semibold text-[#92949A] tabular-nums mt-0.5">{stats.open}</p>
        </div>
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73]">Reviewing</p>
          <p className="font-display text-xl font-semibold text-[#A8ABB2] tabular-nums mt-0.5">{stats.reviewing}</p>
        </div>
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73]">Resolved / Closed</p>
          <p className="font-display text-xl font-semibold text-[#F2F1ED] tabular-nums mt-0.5">{stats.resolved}</p>
        </div>
      </div>

      {lastSyncInfo && (
        <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs text-[#F2F1ED]">
          <CheckCircle2 className="w-4 h-4 text-[#F2F1ED] shrink-0" />
          <span>
            Imported <strong>{lastSyncInfo.imported}</strong> older request(s) and skipped{' '}
            <strong>{lastSyncInfo.skipped}</strong> already saved across{' '}
            <span className="font-mono">{lastSyncInfo.channels.join(', ') || 'support channels'}</span>.
          </span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#666A73] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, user, email, or message..."
              className="h-9 rounded-xl bg-[#08090B] border border-[#24262B] pl-9 pr-3 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] w-64 sm:w-72"
            />
          </div>

          <div className="w-44">
            <NaeroDropdown
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={[
                { value: 'all', label: 'All Categories' },
                { value: 'support', label: 'General Support' },
                { value: 'script-support', label: 'Script Support' },
                { value: 'bug-report', label: 'Bug Reports' },
                { value: 'game-request', label: 'Game Requests' },
                { value: 'key-help', label: 'Key Help' },
              ]}
            />
          </div>

          <div className="w-40">
            <NaeroDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'open', label: 'Open' },
                { value: 'reviewing', label: 'Reviewing' },
                { value: 'approved', label: 'Approved' },
                { value: 'resolved', label: 'Resolved' },
                { value: 'closed', label: 'Closed' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Main Queue + Thread View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Queue */}
        <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#24262B] flex items-center justify-between text-xs">
            <span className="font-semibold text-white">
              {sourceFilter === 'all' ? 'Unified Queue' : `${SOURCE_META[sourceFilter].label} Queue`} ({requests.length})
            </span>
            <span className="text-[#666A73]">Web · Discord · Telegram</span>
          </div>

          <div className="max-h-[600px] overflow-y-auto divide-y divide-[#24262B]/70">
            {loading && requests.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-[#666A73]">
                Loading support reports...
              </div>
            ) : requests.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-2.5">
                <Inbox className="w-7 h-7 text-[#666A73] mx-auto" />
                <p className="text-xs text-[#D8D8D5]">
                  No {sourceFilter === 'all' ? '' : `${SOURCE_META[sourceFilter].label} `}reports found for this filter.
                </p>
                <p className="text-[11px] text-[#666A73]">
                  Reports from the website form, Discord ticket panels, and Telegram bot appear here automatically.
                </p>
              </div>
            ) : (
              requests.map((item) => {
                const active = selectedId === item.id;
                const platform = resolvePlatform(item);
                const pMeta = SOURCE_META[platform];
                const PlatformIcon = pMeta.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'w-full text-left px-4 py-3.5 space-y-1.5 transition-colors cursor-pointer',
                      active ? 'bg-[#24262B]/55' : 'hover:bg-[#24262B]/30'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 font-mono min-w-0">
                        <span className="text-white font-semibold">{item.ticketCode}</span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-medium border shrink-0',
                            pMeta.badgeClass
                          )}
                        >
                          <PlatformIcon className="w-2.5 h-2.5" aria-hidden="true" />
                          {pMeta.label}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#161820] text-[#D8D8D5] border border-[#24262B] truncate">
                          {CATEGORY_LABELS[item.category] || item.category}
                        </span>
                      </div>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[10px] font-medium uppercase border shrink-0',
                          getStatusClass(item.status)
                        )}
                      >
                        {item.status}
                      </span>
                    </div>

                    <p className="text-xs font-medium text-white truncate">{item.subject}</p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#666A73]">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.discordAvatarUrl ? (
                          <img
                            src={item.discordAvatarUrl}
                            alt=""
                            className="w-4 h-4 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-4 h-4 rounded-full bg-[#161820] border border-[#24262B] flex items-center justify-center text-[9px] text-[#D8D8D5] shrink-0">
                            {(item.discordUsername || pMeta.label).slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <span className="truncate">{item.discordTag || item.discordUsername}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 shrink-0 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatRelativeAge(item.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Thread & Reply Pane */}
        <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-col justify-between space-y-4">
          {!selected ? (
            <div className="py-20 text-center text-xs text-[#666A73]">
              Select a report from Website, Discord, or Telegram to inspect details and reply.
            </div>
          ) : (
            <>
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#24262B]">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#D8D8D5]">
                      <span className="text-white font-semibold">{selected.ticketCode}</span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-sans font-medium border',
                          selectedSourceMeta.badgeClass
                        )}
                      >
                        <selectedSourceMeta.icon className="w-3 h-3" aria-hidden="true" />
                        {selectedSourceMeta.label}
                      </span>
                      <span>·</span>
                      <span>{CATEGORY_LABELS[selected.category] || selected.category}</span>
                      {selected.channelName && (
                        <>
                          <span>·</span>
                          <span>{selectedPlatform === 'website' ? selected.channelName : `#${selected.channelName}`}</span>
                        </>
                      )}
                    </div>
                    <h4 className="font-display text-base font-semibold text-white">
                      {selected.subject}
                    </h4>
                    <p className="text-xs text-[#D8D8D5]">
                      From <strong className="text-[#F2F1ED]">{selected.discordUsername}</strong> ({selected.discordTag}) ·{' '}
                      {new Date(selected.createdAt).toLocaleString()}
                    </p>
                    {(selected.extraMeta?.gameOrScript || selected.extraMeta?.discordHandle || selected.extraMeta?.problemPreset) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#666A73] pt-0.5">
                        {selected.extraMeta.problemPreset && (
                          <span>Topic: <strong className="text-[#D8D8D5] font-medium">{selected.extraMeta.problemPreset}</strong></span>
                        )}
                        {selected.extraMeta.gameOrScript && (
                          <span>Game / Executor: <strong className="text-[#D8D8D5] font-medium">{selected.extraMeta.gameOrScript}</strong></span>
                        )}
                        {selected.extraMeta.discordHandle && (
                          <span>Discord: <strong className="text-[#D8D8D5] font-medium">{selected.extraMeta.discordHandle}</strong></span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="w-40 shrink-0">
                    <NaeroDropdown
                      value={selected.status}
                      disabled={updatingStatus}
                      onChange={(val) => void handleUpdateStatus(selected.id, val as DiscordRequestStatus)}
                      options={[
                        { value: 'open', label: 'Open' },
                        { value: 'reviewing', label: 'Reviewing' },
                        { value: 'approved', label: 'Approved' },
                        { value: 'resolved', label: 'Resolved' },
                        { value: 'closed', label: 'Closed' },
                      ]}
                    />
                  </div>
                </div>

                {/* Message Thread */}
                <div className="max-h-[300px] overflow-y-auto space-y-2.5 pr-1">
                  {selected.messages.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        'rounded-xl p-3 text-xs border space-y-1',
                        m.senderType === 'admin'
                          ? 'bg-[#24262B]/40 border-[#24262B] ml-6'
                          : 'bg-[#08090B] border-[#24262B] mr-6'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#D8D8D5]">
                        <span className="font-medium text-white">
                          {m.senderName} {m.senderType === 'admin' ? '(Staff)' : ''}
                        </span>
                        <span className="font-mono text-[10px]">
                          {m.deliveredVia} · {new Date(m.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[#F2F1ED] whitespace-pre-wrap leading-relaxed">{m.content}</p>
                      {m.deliveryError && (
                        <p className="text-[11px] text-[#92949A]">Notice: {m.deliveryError}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Staff Reply Box */}
              <div className="pt-3 border-t border-[#24262B] space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#666A73] mr-1">
                    Quick Reply:
                  </span>
                  {QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr.label}
                      type="button"
                      onClick={() => {
                        setReplyText(qr.text);
                        setReplyNextStatus(qr.status);
                      }}
                      className="px-2.5 py-1 rounded-md text-[11px] bg-[#161820] border border-[#24262B] text-[#F2F1ED] hover:text-white hover:border-[#383B42] transition-colors cursor-pointer"
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <NaeroDropdown
                    label="Status After Reply"
                    value={replyNextStatus}
                    onChange={(v) =>
                      setReplyNextStatus(v as 'reviewing' | 'approved' | 'resolved' | 'closed')
                    }
                    options={[
                      { value: 'reviewing', label: 'Mark Reviewing' },
                      { value: 'approved', label: 'Mark Approved' },
                      { value: 'resolved', label: 'Mark Resolved' },
                      { value: 'closed', label: 'Mark Closed' },
                    ]}
                  />
                  {selectedPlatform === 'discord' ? (
                    <label className="inline-flex items-center gap-2.5 text-xs text-[#F2F1ED] cursor-pointer pt-4">
                      <Switch checked={alsoNotifyChannel} onCheckedChange={setAlsoNotifyChannel} />
                      <span>Also notify source Discord channel</span>
                    </label>
                  ) : selectedPlatform === 'website' ? (
                    <div className="flex items-center gap-2 text-[11px] text-[#666A73] pt-4">
                      <Mail className="w-3.5 h-3.5 text-[#F2F1ED] shrink-0" />
                      <span>Replies send via email from support@naero.cyou</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[11px] text-[#666A73] pt-4">
                      <Send className="w-3.5 h-3.5 text-[#92949A] shrink-0" />
                      <span>Replies deliver via Telegram bot</span>
                    </div>
                  )}
                </div>

                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  placeholder={selectedSourceMeta.replyPlaceholder}
                  className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-none"
                />

                <div className="flex justify-end">
                  <Button
                    variant="premium"
                    size="md"
                    loading={sendingReply}
                    loadingText="Sending..."
                    onClick={() => void handleSendReply()}
                  >
                    <selectedSourceMeta.icon className="w-3.5 h-3.5" />
                    <span>{selectedSourceMeta.replyLabel}</span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
