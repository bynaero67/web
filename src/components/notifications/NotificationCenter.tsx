import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  KeyRound,
  Shield,
  ShieldAlert,
  Trash2,
  UserCheck,
  XCircle,
  ExternalLink,
} from 'lucide-react';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { ConfirmationModal } from '../modals/NaeroModal';
import { useToast } from '../ui/Toast';
import { RippleLayer, useRipple } from '../motion/Ripple';

export type NotificationCategory =
  | 'system'
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'security'
  | 'key'
  | 'account'
  | 'admin';

export interface NotificationRecord {
  id: string;
  type: NotificationCategory;
  title: string;
  message: string;
  targetUserId: string | null;
  actionUrl: string | null;
  createdByAdminId: string | null;
  createdByLabel: string;
  createdAt: string;
  isRead: boolean;
  readAt: string | null;
}

export const NOTIFICATION_META: Record<
  NotificationCategory,
  { label: string; icon: typeof Bell; iconClass: string; bgClass: string; borderClass: string }
> = {
  system: {
    label: 'System',
    icon: Bell,
    iconClass: 'text-[#D8D8D5]',
    bgClass: 'bg-[#D8D8D5]/10',
    borderClass: 'border-[#D8D8D5]/25',
  },
  info: {
    label: 'Info',
    icon: Info,
    iconClass: 'text-[#A8ABB2]',
    bgClass: 'bg-[#A8ABB2]/10',
    borderClass: 'border-[#A8ABB2]/25',
  },
  success: {
    label: 'Success',
    icon: CheckCircle2,
    iconClass: 'text-[#F2F1ED]',
    bgClass: 'bg-[#F2F1ED]/10',
    borderClass: 'border-[#B51F32]/25',
  },
  warning: {
    label: 'Warning',
    icon: AlertTriangle,
    iconClass: 'text-[#92949A]',
    bgClass: 'bg-[#92949A]/10',
    borderClass: 'border-[#92949A]/25',
  },
  error: {
    label: 'Error',
    icon: XCircle,
    iconClass: 'text-[#B51F32]',
    bgClass: 'bg-[#B51F32]/10',
    borderClass: 'border-[#B51F32]/25',
  },
  security: {
    label: 'Security',
    icon: ShieldAlert,
    iconClass: 'text-[#B51F32]',
    bgClass: 'bg-[#B51F32]/10',
    borderClass: 'border-[#B51F32]/25',
  },
  key: {
    label: 'Key',
    icon: KeyRound,
    iconClass: 'text-[#92949A]',
    bgClass: 'bg-[#92949A]/10',
    borderClass: 'border-[#92949A]/25',
  },
  account: {
    label: 'Account',
    icon: UserCheck,
    iconClass: 'text-[#A8ABB2]',
    bgClass: 'bg-[#A8ABB2]/10',
    borderClass: 'border-[#A8ABB2]/25',
  },
  admin: {
    label: 'Admin',
    icon: Shield,
    iconClass: 'text-[#F2F1ED]',
    bgClass: 'bg-[#F2F1ED]/10',
    borderClass: 'border-[#666A73]/45',
  },
};

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

const FILTER_OPTIONS: Array<{ value: 'all' | NotificationCategory; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'system', label: 'System' },
  { value: 'security', label: 'Security' },
  { value: 'key', label: 'Keys' },
  { value: 'admin', label: 'Admin' },
  { value: 'warning', label: 'Alerts' },
];

export interface NotificationCenterProps {
  onNavigate?: (path: string) => void;
  manageHref?: string;
  align?: 'left' | 'right';
}

export function NotificationCenter({
  onNavigate,
  manageHref,
  align = 'right',
}: NotificationCenterProps) {
  const { toast } = useToast();
  const shouldReduce = useReducedMotion();
  const { ripples, triggerRipple } = useRipple(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<'all' | NotificationCategory>('all');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useOutsideClick(containerRef, open && !confirmClearOpen, () => setOpen(false));

  const fetchNotifications = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{
        notifications?: NotificationRecord[];
        unreadCount?: number;
      }>('/api/notifications?limit=40');
      if (res.ok) {
        setItems(Array.isArray(res.data.notifications) ? res.data.notifications : []);
        setUnreadCount(typeof res.data.unreadCount === 'number' ? res.data.unreadCount : 0);
      }
    } catch {
      // keep existing state cleanly without fake items
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications(true);
    const id = window.setInterval(() => {
      void fetchNotifications(true);
    }, 30000);
    return () => window.clearInterval(id);
  }, [fetchNotifications]);

  useEffect(() => {
    if (open) {
      void fetchNotifications(false);
    }
  }, [open, fetchNotifications]);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'warning') {
      return items.filter((n) => n.type === 'warning' || n.type === 'error');
    }
    return items.filter((n) => n.type === filter);
  }, [items, filter]);

  const handleMarkRead = async (id: string) => {
    const target = items.find((n) => n.id === id);
    if (!target || target.isRead) return;
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((prev) => Math.max(0, prev - 1));
    const res = await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
    if (!res.ok) void fetchNotifications(true);
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || busyAction) return;
    setBusyAction(true);
    const res = await apiFetch<{ error?: string }>('/api/notifications/read-all', { method: 'POST' });
    if (res.ok) {
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      toast({ type: 'success', title: 'All notifications marked read' });
    } else {
      toast({
        type: 'error',
        title: 'Could not mark notifications read',
        description: res.data.error,
      });
    }
    setBusyAction(false);
  };

  const handleDelete = async (id: string) => {
    const target = items.find((n) => n.id === id);
    setItems((prev) => prev.filter((n) => n.id !== id));
    if (target && !target.isRead) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    const res = await apiFetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) void fetchNotifications(true);
  };

  const handleClearAll = async () => {
    setBusyAction(true);
    const res = await apiFetch<{ error?: string }>('/api/notifications', { method: 'DELETE' });
    if (res.ok) {
      setItems([]);
      setUnreadCount(0);
      setConfirmClearOpen(false);
      toast({ type: 'info', title: 'Notification inbox cleared' });
    } else {
      toast({
        type: 'error',
        title: 'Could not clear notifications',
        description: res.data.error,
      });
    }
    setBusyAction(false);
  };

  const handleItemAction = (item: NotificationRecord) => {
    void handleMarkRead(item.id);
    if (!item.actionUrl) return;
    if (item.actionUrl.startsWith('/') && onNavigate) {
      onNavigate(item.actionUrl);
      setOpen(false);
    } else if (/^https?:\/\//i.test(item.actionUrl)) {
      window.location.href = item.actionUrl;
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={(e) => {
          triggerRipple(e);
          setOpen((v) => !v);
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        className={cn(
          'relative overflow-hidden h-9 w-9 rounded-[10px] border inline-flex items-center justify-center cursor-pointer transition-all duration-[160ms] active:scale-[0.94] naero-ui-focus',
          open
            ? 'bg-[#24262B] border-[#666A73] text-[#F2F1ED]'
            : 'bg-[#141518] border-[#24262B] text-[#D8D8D5] hover:text-[#F2F1ED] hover:border-[#383B42] hover:bg-[#1B1D21]'
        )}
      >
        <RippleLayer ripples={ripples} tone="light" />
        <Bell className={cn('relative z-[1] w-4 h-4 transition-transform duration-150', open && 'scale-105')} />
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              key="unread-badge"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={NAERO_TOKENS.spring.tactile}
              className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#F2F1ED] text-[#08090B] text-[9px] font-bold leading-none inline-flex items-center justify-center tabular-nums shadow-[0_0_10px_rgba(241, 239, 233,0.3)]"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="notification-popover"
            role="dialog"
            aria-label="Notification Center"
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: shouldReduce ? 0.1 : 0.2, ease: NAERO_TOKENS.easing.enter }}
            className={cn(
              'absolute top-full mt-2 w-[340px] sm:w-[392px] max-w-[calc(100vw-24px)] rounded-[14px] border border-[#24262B] bg-gradient-to-b from-[#141518]/98 to-[#14161D]/98 backdrop-blur-xl shadow-[0_28px_68px_-14px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(241, 239, 233,0.06)] z-[70] overflow-hidden',
              align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
            )}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#24262B] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-[13px] font-semibold text-[#F2F1ED]">Notifications</h3>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#24262B] border border-[#383B42] text-[10px] font-mono text-[#F2F1ED] tabular-nums">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={unreadCount === 0 || busyAction}
                  onClick={() => void handleMarkAllRead()}
                  title="Mark all as read"
                  className="naero-ui-focus inline-flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] font-medium text-[#D8D8D5] hover:text-[#F2F1ED] hover:bg-[#24262B] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Read all</span>
                </button>
                {items.length > 0 && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setConfirmClearOpen(true)}
                    title="Clear all notifications"
                    aria-label="Clear all notifications"
                    className="naero-ui-focus p-1.5 rounded-[7px] text-[#666A73] hover:text-[#B51F32] hover:bg-[#B51F32]/10 disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category Filters */}
            <div className="px-3 py-2 border-b border-[#24262B]/80 flex items-center gap-1 overflow-x-auto naero-ui-scroll">
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFilter(opt.value)}
                    className={cn(
                      'shrink-0 px-2.5 py-1 rounded-[7px] text-[11px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.96]',
                      active
                        ? 'bg-[#24262B] text-[#F2F1ED] border border-[#4D5058]'
                        : 'text-[#666A73] hover:text-[#D8D8D5] hover:bg-[#1B1D21]/70 border border-transparent'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* List */}
            <div className="max-h-[380px] overflow-y-auto naero-ui-scroll divide-y divide-[#24262B]/70">
              {loading && items.length === 0 ? (
                <div className="p-4 space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-start gap-3 animate-pulse">
                      <div className="w-8 h-8 rounded-[9px] bg-[#24262B]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-[#24262B]" />
                        <div className="h-2.5 w-full rounded bg-[#1B1D21]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <div className="w-10 h-10 mx-auto rounded-[11px] bg-[#1B1D21] border border-[#24262B] flex items-center justify-center mb-3">
                    <Bell className="w-4 h-4 text-[#666A73]" />
                  </div>
                  <p className="text-xs font-medium text-[#F2F1ED]">No notifications</p>
                  <p className="text-[11px] text-[#666A73] mt-1">
                    {filter === 'all'
                      ? 'System events and announcements will appear here.'
                      : `No ${filter} notifications right now.`}
                  </p>
                </div>
              ) : (
                filteredItems.map((item) => {
                  const meta = NOTIFICATION_META[item.type] ?? NOTIFICATION_META.system;
                  const Icon = meta.icon;
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleItemAction(item)}
                      className={cn(
                        'group relative px-4 py-3 flex items-start gap-3 transition-colors duration-150',
                        item.actionUrl ? 'cursor-pointer' : 'cursor-default',
                        item.isRead
                          ? 'bg-transparent hover:bg-[#1B1D21]/45'
                          : 'bg-[#24262B]/28 hover:bg-[#24262B]/48'
                      )}
                    >
                      {!item.isRead && (
                        <span
                          aria-hidden="true"
                          className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1 h-6 rounded-full bg-[#F2F1ED]/75"
                        />
                      )}
                      <div
                        className={cn(
                          'mt-0.5 w-8 h-8 rounded-[9px] border shrink-0 flex items-center justify-center',
                          meta.bgClass,
                          meta.borderClass
                        )}
                      >
                        <Icon className={cn('w-3.5 h-3.5', meta.iconClass)} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={cn(
                              'text-xs truncate',
                              item.isRead ? 'font-medium text-[#D8D8D5]' : 'font-semibold text-[#F2F1ED]'
                            )}
                          >
                            {item.title}
                          </p>
                          <span className="shrink-0 text-[10px] font-mono text-[#666A73] tabular-nums">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#666A73] leading-relaxed line-clamp-2">
                          {item.message}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="text-[10px] text-[#666A73] truncate">
                            {item.createdByLabel}
                            {item.targetUserId ? ' · Direct' : ' · Broadcast'}
                          </span>
                          {item.actionUrl && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#D8D8D5] group-hover:text-[#F2F1ED] transition-colors">
                              Open <ExternalLink className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove notification"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(item.id);
                        }}
                        className="opacity-60 group-hover:opacity-100 p-1 rounded-[6px] text-[#666A73] hover:text-[#B51F32] hover:bg-[#B51F32]/10 transition-all cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            {manageHref && onNavigate && (
              <div className="px-4 py-2.5 border-t border-[#24262B] bg-[#16181F]/80 flex items-center justify-between">
                <span className="text-[10px] font-mono text-[#666A73]">
                  {items.length} total
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(manageHref);
                    setOpen(false);
                  }}
                  className="text-[11px] font-medium text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors cursor-pointer"
                >
                  Manage announcements
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmationModal
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={() => void handleClearAll()}
        title="Clear all notifications?"
        description="This removes all notifications from your inbox view."
        confirmLabel={busyAction ? 'Clearing...' : 'Clear All'}
        destructive
      />
    </div>
  );
}
