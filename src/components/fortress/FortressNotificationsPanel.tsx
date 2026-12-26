import { useCallback, useEffect, useState } from 'react';
import { Bell, Send, Trash2, Users, User as UserIcon, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type { NaeroDropdownOption } from '../../types/ui-system';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { useToast } from '../ui/Toast';
import { NaeroInput, NaeroTextarea } from '../inputs/NaeroInput';
import { NaeroDropdown } from '../dropdowns/NaeroDropdown';
import { ConfirmationModal } from '../modals/NaeroModal';
import {
  formatRelativeTime,
  NOTIFICATION_META,
  type NotificationCategory,
} from '../notifications/NotificationCenter';

interface AdminNotificationRow {
  id: string;
  type: NotificationCategory;
  title: string;
  message: string;
  targetUserId: string | null;
  actionUrl: string | null;
  createdByAdminId: string | null;
  createdByLabel: string;
  createdAt: string;
}

const TYPE_OPTIONS: NaeroDropdownOption[] = [
  { value: 'system', label: 'System', description: 'General platform update' },
  { value: 'info', label: 'Info', description: 'Informational notice' },
  { value: 'success', label: 'Success', description: 'Positive status update' },
  { value: 'warning', label: 'Warning', description: 'Important cautionary notice' },
  { value: 'security', label: 'Security', description: 'Security alert or revocation' },
  { value: 'key', label: 'Key', description: 'Access key notice' },
  { value: 'account', label: 'Account', description: 'Account-level message' },
  { value: 'admin', label: 'Admin', description: 'Staff announcement' },
];

const AUDIENCE_OPTIONS: NaeroDropdownOption[] = [
  { value: 'all', label: 'All users (Broadcast)', description: 'Shown to every signed-in account' },
  { value: 'user', label: 'Specific user ID', description: 'Deliver to one target account' },
];

export function FortressNotificationsPanel() {
  const { toast } = useToast();
  const [rows, setRows] = useState<AdminNotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [type, setType] = useState<NotificationCategory>('system');
  const [audience, setAudience] = useState<'all' | 'user'>('all');
  const [targetUserId, setTargetUserId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AdminNotificationRow | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{ notifications?: AdminNotificationRow[]; error?: string }>(
      '/api/fortress/notifications?limit=100'
    );
    if (res.ok) {
      setRows(Array.isArray(res.data.notifications) ? res.data.notifications : []);
    } else {
      toast({
        type: 'error',
        title: 'Unable to load notifications',
        description: res.data.error,
      });
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handlePublish = async () => {
    if (!title.trim() || !message.trim()) {
      toast({
        type: 'warning',
        title: 'Missing fields',
        description: 'Enter both a title and a message before sending.',
      });
      return;
    }
    if (audience === 'user' && !targetUserId.trim()) {
      toast({
        type: 'warning',
        title: 'Target user ID required',
        description: 'Enter a valid user ID or switch audience to Broadcast.',
      });
      return;
    }

    setSending(true);
    const res = await apiFetch<{ notification?: AdminNotificationRow; error?: string }>(
      '/api/fortress/notifications',
      {
        method: 'POST',
        body: JSON.stringify({
          type,
          title: title.trim(),
          message: message.trim(),
          targetUserId: audience === 'user' ? targetUserId.trim() : null,
          actionUrl: actionUrl.trim() || null,
        }),
      }
    );
    if (res.ok && res.data.notification) {
      setRows((prev) => [res.data.notification!, ...prev]);
      setTitle('');
      setMessage('');
      setActionUrl('');
      setTargetUserId('');
      toast({
        type: 'success',
        title: 'Notification published',
        description: audience === 'user' ? 'Delivered to target account.' : 'Broadcast saved to all user inboxes.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Publish failed',
        description: res.data.error,
      });
    }
    setSending(false);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await apiFetch<{ error?: string }>(
      `/api/fortress/notifications/${encodeURIComponent(deleteTarget.id)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      toast({ type: 'info', title: 'Notification deleted' });
    } else {
      toast({
        type: 'error',
        title: 'Delete failed',
        description: res.data.error,
      });
    }
    setDeleteTarget(null);
  };

  const previewMeta = NOTIFICATION_META[type] ?? NOTIFICATION_META.system;
  const PreviewIcon = previewMeta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#F2F1ED] tracking-tight">
            Notifications & Announcements
          </h2>
          <p className="text-xs text-[#D8D8D5] mt-0.5">
            Publish persistent announcements to all signed-in accounts or target a specific user.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadHistory()}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Composer */}
        <Card variant="elevated" className="xl:col-span-7 p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#24262B]">
            <Send className="w-4 h-4 text-[#D8D8D5]" />
            <h3 className="text-sm font-semibold text-[#F2F1ED]">Compose Notification</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <NaeroDropdown
              label="Category"
              value={type}
              options={TYPE_OPTIONS}
              onChange={(val) => {
                if (typeof val === 'string') setType(val as NotificationCategory);
              }}
            />
            <NaeroDropdown
              label="Target Audience"
              value={audience}
              options={AUDIENCE_OPTIONS}
              onChange={(val) => {
                if (val === 'all' || val === 'user') setAudience(val);
              }}
            />
          </div>

          {audience === 'user' && (
            <NaeroInput
              label="Target User ID"
              placeholder="Paste user UUID from Users panel"
              value={targetUserId}
              onValueChange={setTargetUserId}
            />
          )}

          <NaeroInput
            label="Title"
            placeholder="e.g. Scheduled Maintenance Notice"
            value={title}
            maxLength={140}
            showCount
            onValueChange={setTitle}
          />

          <NaeroTextarea
            label="Message"
            placeholder="Write a clear, concise notification message..."
            value={message}
            maxLength={1200}
            rows={4}
            onValueChange={setMessage}
          />

          <NaeroInput
            label="Action URL (Optional)"
            placeholder="/updates or https://..."
            value={actionUrl}
            onValueChange={setActionUrl}
            helperText="Relative app path or http(s) URL only."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                toast({
                  type: type === 'warning' || type === 'security' || type === 'key' || type === 'account' || type === 'admin' || type === 'system' || type === 'info' || type === 'success' || type === 'error' ? type : 'system',
                  title: title.trim() || 'Preview notification title',
                  description: message.trim() || 'Live toast preview using your selected category.',
                })
              }
            >
              Test Toast
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={sending}
              loadingText="Publishing..."
              onClick={() => void handlePublish()}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Publish Notification</span>
            </Button>
          </div>
        </Card>

        {/* Live Preview */}
        <Card variant="showcase" className="xl:col-span-5 p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#24262B]">
            <Bell className="w-4 h-4 text-[#D8D8D5]" />
            <h3 className="text-sm font-semibold text-[#F2F1ED]">Live Inbox Preview</h3>
          </div>

          <div className="rounded-[12px] border border-[#24262B] bg-[#16181F] p-4 flex items-start gap-3">
            <div
              className={cn(
                'w-9 h-9 rounded-[10px] border shrink-0 flex items-center justify-center',
                previewMeta.bgClass,
                previewMeta.borderClass
              )}
            >
              <PreviewIcon className={cn('w-4 h-4', previewMeta.iconClass)} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#F2F1ED] truncate">
                  {title.trim() || 'Notification title'}
                </p>
                <span className="text-[10px] font-mono text-[#666A73]">Just now</span>
              </div>
              <p className="mt-1 text-xs text-[#D8D8D5] leading-relaxed break-words">
                {message.trim() || 'Your announcement message will appear here with muted semantic styling.'}
              </p>
              <div className="mt-2.5 flex items-center gap-2 text-[10px] font-mono text-[#666A73]">
                <span className="px-1.5 py-0.5 rounded bg-[#141518] border border-[#24262B] text-[#D8D8D5] uppercase">
                  {previewMeta.label}
                </span>
                <span>{audience === 'all' ? 'All users' : `User ${targetUserId.trim() || 'ID'}`}</span>
              </div>
            </div>
          </div>

          <div className="mt-auto rounded-[10px] border border-[#24262B] bg-[#171920]/70 p-3.5 text-[11px] text-[#666A73] leading-relaxed">
            Notifications are persisted in the active database and automatically emitted for key generation, status updates, and revocations.
          </div>
        </Card>
      </div>

      {/* History */}
      <Card variant="elevated" className="p-0 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#24262B] flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#F2F1ED]">Published History</h3>
          <span className="text-[11px] font-mono text-[#666A73] tabular-nums">
            {rows.length} {rows.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 rounded-[10px] bg-[#1B1D21]/60 animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="w-6 h-6 mx-auto text-[#666A73] mb-2" />
            <p className="text-xs font-medium text-[#F2F1ED]">No notifications published yet</p>
            <p className="text-[11px] text-[#666A73] mt-1">
              Use the composer above or generate/revoke keys to see real events appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto naero-ui-scroll">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#24262B] bg-[#141518]/70 text-[10px] uppercase tracking-[0.12em] font-mono text-[#666A73]">
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Title & Message</th>
                  <th className="py-2.5 px-4">Audience</th>
                  <th className="py-2.5 px-4">Sender</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24262B]/60">
                {rows.map((row) => {
                  const meta = NOTIFICATION_META[row.type] ?? NOTIFICATION_META.system;
                  const Icon = meta.icon;
                  return (
                    <tr key={row.id} className="naero-table-row">
                      <td className="py-3 px-4 align-top">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] border text-[10px] font-medium',
                            meta.bgClass,
                            meta.borderClass,
                            meta.iconClass
                          )}
                        >
                          <Icon className="w-3 h-3" />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top max-w-[360px]">
                        <p className="text-xs font-semibold text-[#F2F1ED] truncate">{row.title}</p>
                        <p className="text-[11px] text-[#666A73] line-clamp-2 mt-0.5">{row.message}</p>
                      </td>
                      <td className="py-3 px-4 align-top text-xs text-[#D8D8D5]">
                        <span className="inline-flex items-center gap-1.5">
                          {row.targetUserId ? (
                            <>
                              <UserIcon className="w-3.5 h-3.5 text-[#666A73]" />
                              <span className="font-mono text-[11px] truncate max-w-[120px]">
                                {row.targetUserId}
                              </span>
                            </>
                          ) : (
                            <>
                              <Users className="w-3.5 h-3.5 text-[#666A73]" />
                              <span>Broadcast</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top text-xs text-[#D8D8D5]">
                        {row.createdByLabel}
                      </td>
                      <td className="py-3 px-4 align-top text-[11px] font-mono text-[#666A73] tabular-nums whitespace-nowrap">
                        {formatRelativeTime(row.createdAt)}
                      </td>
                      <td className="py-3 px-4 align-top text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(row)}
                          aria-label={`Delete ${row.title}`}
                          className="p-1.5 rounded-[7px] text-[#666A73] hover:text-[#B51F32] hover:bg-[#B51F32]/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmationModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Delete notification?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.title}" permanently for all recipients.`
            : 'Remove this notification permanently.'
        }
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}
