import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Inbox,
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  Send,
  Settings2,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type {
  SupportEmailConfigDto,
  SupportEmailRecordDto,
  SupportRecipientDto,
} from '../../types/naero';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { useToast } from '../ui/Toast';

type SupportSubTab = 'compose' | 'inbox' | 'history';

const CATEGORY_PRESETS = ['SUPPORT', 'REVIEW', 'SECURITY', 'UPDATE', 'NOTICE'];

function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString();
}

export function FortressSupportPanel() {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState<SupportSubTab>('compose');
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<SupportEmailConfigDto | null>(null);
  const [recipients, setRecipients] = useState<SupportRecipientDto[]>([]);
  const [history, setHistory] = useState<SupportEmailRecordDto[]>([]);

  // Recipient filter & selection
  const [recipientSearch, setRecipientSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [customEmail, setCustomEmail] = useState('');
  const [onlyActiveSessions, setOnlyActiveSessions] = useState(false);

  // Composer fields (monochrome email matching user reference)
  const [category, setCategory] = useState('SUPPORT');
  const [headline, setHeadline] = useState('We reviewed your Naero request.');
  const [summary, setSummary] = useState(
    'Your account inquiry has been reviewed by the Naero Support team.'
  );
  const [messageLabel, setMessageLabel] = useState('MESSAGE');
  const [messageBody, setMessageBody] = useState(
    'We checked your account details and resolved the issue. Sign back in whenever you are ready and reply directly to this email if anything else comes up.'
  );
  const [includeNote, setIncludeNote] = useState(true);
  const [noteLabel, setNoteLabel] = useState('NOTE FROM THE TEAM');
  const [noteBody, setNoteBody] = useState('Thanks for being part of Naero.');
  const [sending, setSending] = useState(false);
  const [lastSendNotice, setLastSendNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Resend inbox settings form
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [fromEmailInput, setFromEmailInput] = useState('support@naero.cyou');
  const [fromNameInput, setFromNameInput] = useState('Naero Support');
  const [replyToInput, setReplyToInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [cfgRes, usersRes, emailsRes] = await Promise.all([
      apiFetch<{ config?: SupportEmailConfigDto }>('/api/fortress/support/config'),
      apiFetch<{ users?: SupportRecipientDto[] }>('/api/fortress/support/users'),
      apiFetch<{ emails?: SupportEmailRecordDto[] }>('/api/fortress/support/emails?limit=60'),
    ]);
    if (cfgRes.ok && cfgRes.data.config) {
      setConfig(cfgRes.data.config);
      setFromEmailInput(cfgRes.data.config.fromEmail || 'support@naero.cyou');
      setFromNameInput(cfgRes.data.config.fromName || 'Naero Support');
      setReplyToInput(cfgRes.data.config.replyTo || '');
    }
    if (usersRes.ok && Array.isArray(usersRes.data.users)) {
      setRecipients(usersRes.data.users);
    }
    if (emailsRes.ok && Array.isArray(emailsRes.data.emails)) {
      setHistory(emailsRes.data.emails);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedRecipient = useMemo(
    () => recipients.find((u) => u.id === selectedUserId) ?? null,
    [recipients, selectedUserId]
  );

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    return recipients.filter((u) => {
      if (onlyActiveSessions && u.activeSessionCount === 0) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [recipients, recipientSearch, onlyActiveSessions]);

  const effectiveRecipientEmail = selectedRecipient?.email || customEmail.trim();

  const handleSelectRecipient = (u: SupportRecipientDto) => {
    setSelectedUserId(u.id);
    setCustomEmail(u.email);
    setSummary((prev) =>
      prev.includes('Your account inquiry')
        ? `${u.username}, your request has been reviewed by the Naero Support team.`
        : prev
    );
  };

  const handleSendEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setLastSendNotice(null);

    if (!effectiveRecipientEmail) {
      setLastSendNotice({
        tone: 'error',
        text: 'Select a user account or enter a recipient email address first.',
      });
      return;
    }
    if (!headline.trim() || !messageBody.trim()) {
      setLastSendNotice({
        tone: 'error',
        text: 'Headline / subject and main message body are required.',
      });
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        status?: string;
        warning?: string;
        error?: string;
        record?: SupportEmailRecordDto;
      }>('/api/fortress/support/send-email', {
        method: 'POST',
        body: JSON.stringify({
          recipientUserId: selectedRecipient?.id || undefined,
          recipientEmail: effectiveRecipientEmail,
          category: category.trim() || 'SUPPORT',
          headline: headline.trim(),
          summary: summary.trim(),
          messageLabel: messageLabel.trim() || 'MESSAGE',
          messageBody: messageBody.trim(),
          noteLabel: includeNote ? noteLabel.trim() || 'NOTE FROM THE TEAM' : undefined,
          noteBody: includeNote ? noteBody.trim() : undefined,
        }),
      });

      if (res.data.record) {
        setHistory((prev) => [res.data.record!, ...prev]);
      }

      if (res.ok && res.data.ok) {
        setLastSendNotice({
          tone: 'success',
          text: `Support email sent via Resend to ${effectiveRecipientEmail}.`,
        });
        toast({
          type: 'success',
          title: 'Support Email Sent',
          description: `Delivered to ${effectiveRecipientEmail}.`,
        });
      } else if (res.data.status === 'preview') {
        const msg =
          res.data.warning ||
          'Saved as preview — add a Resend API key in Inbox Setup to send live emails.';
        setLastSendNotice({ tone: 'warning', text: msg });
        toast({ type: 'warning', title: 'Saved as Preview', description: msg });
      } else {
        const msg = res.data.error || 'Resend rejected the support email.';
        setLastSendNotice({ tone: 'error', text: msg });
        toast({ type: 'error', title: 'Send Failed', description: msg });
      }
    } finally {
      setSending(false);
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (savingConfig) return;
    setSavingConfig(true);
    try {
      const res = await apiFetch<{
        saved?: boolean;
        config?: SupportEmailConfigDto;
        error?: string;
      }>('/api/fortress/support/config', {
        method: 'PUT',
        body: JSON.stringify({
          apiKey: apiKeyInput.trim() || undefined,
          fromEmail: fromEmailInput.trim(),
          fromName: fromNameInput.trim(),
          replyTo: replyToInput.trim(),
        }),
      });

      if (res.ok && res.data.config) {
        setConfig(res.data.config);
        setApiKeyInput('');
        toast({
          type: 'success',
          title: 'Support Inbox Saved',
          description: `Sender set to ${res.data.config.fromName} <${res.data.config.fromEmail}>.`,
        });
      } else {
        toast({
          type: 'error',
          title: 'Save Failed',
          description: res.data.error || 'Could not update Support Inbox settings.',
        });
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const sentCount = history.filter((h) => h.status === 'sent').length;
  const activeUsersCount = recipients.filter((r) => r.activeSessionCount > 0).length;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center">
              <Inbox className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-white tracking-tight">
                Support Inbox
              </h2>
              <p className="text-xs text-[#D8D8D5]">
                Send monochrome Resend support emails with callouts and team notes to registered users.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-mono',
              config?.configured
                ? 'border-[#24262B] bg-[#141518] text-white'
                : 'border-[#24262B] bg-[#141518] text-[#D8D8D5]'
            )}
          >
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full',
                config?.configured ? 'bg-[#D8D8D5]' : 'bg-[#383B42]'
              )}
            />
            {config?.hasDedicatedApiKey
              ? 'Dedicated Resend Key'
              : config?.hasEnvFallbackKey
                ? 'Using RESEND_API_KEY'
                : 'Preview Mode'}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#24262B] pb-3">
        {[
          { id: 'compose' as const, label: 'Compose & Send', icon: Send },
          { id: 'inbox' as const, label: 'Inbox Setup', icon: Settings2 },
          { id: 'history' as const, label: `Sent History (${history.length})`, icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-[#D8D8D5] text-[#08090B]'
                  : 'bg-[#141518] text-[#D8D8D5] border border-[#24262B] hover:text-white hover:border-[#383B42]'
              )}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <div className="ml-auto hidden sm:flex items-center gap-4 text-[11px] font-mono text-[#666A73]">
          <span>{activeUsersCount} signed in now</span>
          <span>{sentCount} delivered</span>
        </div>
      </div>

      {/* COMPOSE & LIVE MONOCHROME PREVIEW */}
      {subTab === 'compose' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Composer Form */}
          <form
            onSubmit={(e) => void handleSendEmail(e)}
            className="xl:col-span-6 rounded-2xl bg-[#141518] border border-[#24262B] p-5 space-y-5"
          >
            {/* Recipient picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#D8D8D5]" />
                  <span>Recipient Account</span>
                </label>
                <button
                  type="button"
                  onClick={() => setOnlyActiveSessions((v) => !v)}
                  className={cn(
                    'text-[11px] font-mono px-2 py-0.5 rounded-md border transition-colors cursor-pointer',
                    onlyActiveSessions
                      ? 'bg-[#D8D8D5] text-[#08090B] border-[#383B42]'
                      : 'bg-[#141518] text-[#D8D8D5] border-[#24262B] hover:text-white'
                  )}
                >
                  {onlyActiveSessions ? 'Logged-in Only' : 'All Users'}
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#666A73] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  placeholder="Search registered users by username or email..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#08090B] border border-[#24262B] text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73]"
                />
              </div>

              <div className="max-h-40 overflow-y-auto rounded-xl border border-[#24262B] bg-[#08090B] divide-y divide-[#24262B]/70">
                {filteredRecipients.length === 0 ? (
                  <p className="text-xs text-[#666A73] p-3 text-center">
                    No matching accounts found.
                  </p>
                ) : (
                  filteredRecipients.slice(0, 40).map((u) => {
                    const selected = selectedUserId === u.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleSelectRecipient(u)}
                        className={cn(
                          'w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer',
                          selected ? 'bg-[#D8D8D5] text-[#08090B]' : 'hover:bg-[#141518] text-white'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold truncate">{u.username}</span>
                            {u.activeSessionCount > 0 && (
                              <span
                                className={cn(
                                  'text-[10px] font-mono px-1.5 py-0.5 rounded',
                                  selected
                                    ? 'bg-[#08090B] text-white'
                                    : 'bg-[#141518] text-white border border-[#24262B]'
                                )}
                              >
                                Online ({u.activeSessionCount})
                              </span>
                            )}
                          </div>
                          <p
                            className={cn(
                              'text-[11px] truncate',
                              selected ? 'text-[#666A73]' : 'text-[#D8D8D5]'
                            )}
                          >
                            {u.email}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'text-[10px] font-mono shrink-0',
                            selected ? 'text-[#666A73]' : 'text-[#666A73]'
                          )}
                        >
                          {formatRelativeTime(u.lastActiveAt)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <Input
                label="Or send directly to email"
                type="email"
                value={customEmail}
                onChange={(e) => {
                  setCustomEmail(e.target.value);
                  if (selectedRecipient && selectedRecipient.email !== e.target.value.trim()) {
                    setSelectedUserId('');
                  }
                }}
                placeholder="user@example.com"
                className="h-10 bg-[#08090B] border-[#24262B]"
              />
            </div>

            {/* Category eyebrow */}
            <div className="space-y-2 border-t border-[#24262B] pt-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white">Category Eyebrow</label>
                <div className="flex flex-wrap gap-1">
                  {CATEGORY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCategory(preset)}
                      className={cn(
                        'px-2 py-0.5 text-[10px] font-mono rounded border transition-colors cursor-pointer',
                        category.toUpperCase() === preset
                          ? 'bg-[#D8D8D5] text-[#08090B] border-[#383B42]'
                          : 'bg-[#141518] text-[#D8D8D5] border-[#24262B] hover:text-white'
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="SUPPORT"
                className="h-10 bg-[#08090B] border-[#24262B] uppercase font-mono text-xs tracking-wider"
              />
            </div>

            <Input
              label="Headline / Email Subject"
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Your request has been reviewed."
              className="h-10 bg-[#08090B] border-[#24262B]"
            />

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#F2F1ED]">Intro Summary Line</label>
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Reference the user or ticket briefly..."
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] px-3.5 py-2.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
              />
            </div>

            {/* Primary white-strip callout */}
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] border-l-[3px] border-[#383B42] p-3.5 space-y-2.5">
              <Input
                label="Primary Box Label"
                type="text"
                value={messageLabel}
                onChange={(e) => setMessageLabel(e.target.value)}
                placeholder="REASON or MESSAGE"
                className="h-9 bg-[#141518] border-[#24262B] uppercase font-mono text-[11px] tracking-wider"
              />
              <textarea
                rows={4}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Write the main support message or decision..."
                className="w-full rounded-xl bg-[#141518] border border-[#24262B] px-3.5 py-2.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
              />
            </div>

            {/* Secondary gray-strip team note */}
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] border-l-[3px] border-l-[#666A73] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#F2F1ED]">Team Note Callout</span>
                <label className="inline-flex items-center gap-2 text-[11px] text-[#D8D8D5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeNote}
                    onChange={(e) => setIncludeNote(e.target.checked)}
                    className="accent-[#D8D8D5]"
                  />
                  <span>Include note</span>
                </label>
              </div>
              {includeNote && (
                <>
                  <Input
                    type="text"
                    value={noteLabel}
                    onChange={(e) => setNoteLabel(e.target.value)}
                    placeholder="NOTE FROM THE TEAM"
                    className="h-9 bg-[#141518] border-[#24262B] uppercase font-mono text-[11px] tracking-wider"
                  />
                  <textarea
                    rows={2}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Optional note from the Naero team..."
                    className="w-full rounded-xl bg-[#141518] border border-[#24262B] px-3.5 py-2.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
                  />
                </>
              )}
            </div>

            {lastSendNotice && (
              <div
                className={cn(
                  'rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2',
                  lastSendNotice.tone === 'success'
                    ? 'bg-[#141518] border-[#383B42] text-white'
                    : lastSendNotice.tone === 'warning'
                      ? 'bg-[#141518] border-[#24262B] text-[#F2F1ED]'
                      : 'bg-[#B51F32]/12 border-[#B51F32]/35 text-[#B51F32]'
                )}
              >
                {lastSendNotice.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-white" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{lastSendNotice.text}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#666A73] truncate">
                From: <span className="text-[#F2F1ED]">{config?.fromName || 'Naero Support'}</span>{' '}
                &lt;{config?.fromEmail || 'support@naero.cyou'}&gt;
              </p>
              <Button
                type="submit"
                variant="premium"
                size="md"
                loading={sending}
                loadingText="Sending..."
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Email</span>
              </Button>
            </div>
          </form>

          {/* Live Monochrome Email Preview (pure JSX — zero dangerouslySetInnerHTML) */}
          <div className="xl:col-span-6 space-y-3 xl:sticky xl:top-24">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Live Email Preview</span>
              <span className="text-[11px] font-mono text-[#666A73]">
                Monochrome · White Strip · Black / Gray
              </span>
            </div>

            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-5 sm:p-7">
              {/* Envelope metadata */}
              <div className="mb-4 pb-3 border-b border-[#24262B] text-[11px] text-[#D8D8D5] space-y-1">
                <p className="truncate">
                  <span className="text-[#666A73] mr-1.5">To:</span>
                  <span className="text-white font-mono">
                    {effectiveRecipientEmail || 'Select a user or enter email'}
                  </span>
                </p>
                <p className="truncate">
                  <span className="text-[#666A73] mr-1.5">Subject:</span>
                  <span className="text-[#F2F1ED]">{headline || '(No subject)'}</span>
                </p>
              </div>

              {/* Brand header above card */}
              <div className="flex items-center gap-2.5 mb-4 pl-0.5">
                <div className="w-7 h-7 rounded-md bg-[#D8D8D5] text-[#08090B] font-black text-sm flex items-center justify-center">
                  N
                </div>
                <span className="text-lg font-extrabold tracking-tight text-white">
                  Naero<span className="text-[#666A73] font-semibold"> Support</span>
                </span>
              </div>

              {/* Main Email Card */}
              <div className="rounded-2xl bg-[#08090B] border border-[#24262B] overflow-hidden shadow-2xl">
                {/* Pure White Top Accent Strip */}
                <div className="h-1 w-full bg-[#D8D8D5]" />

                <div className="p-6 sm:p-8 space-y-6">
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#D8D8D5]">
                      {(category || 'SUPPORT').toUpperCase()}
                    </p>
                    <h3 className="text-2xl sm:text-[28px] font-extrabold tracking-tight leading-tight text-white">
                      {headline || 'Email headline preview'}
                    </h3>
                    {summary.trim() && (
                      <p className="text-sm leading-relaxed text-[#F2F1ED] whitespace-pre-wrap pt-1">
                        {summary}
                      </p>
                    )}
                  </div>

                  {/* Primary Callout Box — White Left Strip */}
                  <div className="rounded-xl bg-[#141518] border border-[#24262B] border-l-[3px] border-[#383B42] p-4 sm:p-5 space-y-2">
                    <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-white">
                      {(messageLabel || 'MESSAGE').toUpperCase()}
                    </p>
                    <p className="text-sm leading-relaxed text-[#F2F1ED] whitespace-pre-wrap">
                      {messageBody || 'Write your main support message...'}
                    </p>
                  </div>

                  {/* Secondary Callout Box — Gray Left Strip */}
                  {includeNote && noteBody.trim() && (
                    <div className="rounded-xl bg-[#141518] border border-[#24262B] border-l-[3px] border-l-[#666A73] p-4 sm:p-5 space-y-2">
                      <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#D8D8D5]">
                        {(noteLabel || 'NOTE FROM THE TEAM').toUpperCase()}
                      </p>
                      <p className="text-sm leading-relaxed text-[#F2F1ED] whitespace-pre-wrap">
                        {noteBody}
                      </p>
                    </div>
                  )}
                </div>

                <div className="px-6 sm:px-8 py-4 bg-[#08090B] border-t border-[#24262B] text-xs text-[#666A73]">
                  Naero Support · Reply directly to this email if you need anything else.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* INBOX SETUP (Resend API Key & Sender Config) */}
      {subTab === 'inbox' && (
        <form
          onSubmit={(e) => void handleSaveConfig(e)}
          className="max-w-2xl rounded-2xl bg-[#141518] border border-[#24262B] p-6 space-y-5"
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#D8D8D5]" />
              <span>Support Resend Inbox Configuration</span>
            </h3>
            <p className="text-xs text-[#D8D8D5] leading-relaxed">
              Store your dedicated Resend API key encrypted inside PostgreSQL (vaulted in{' '}
              <span className="font-mono text-[#F2F1ED]">integration_secrets</span>). If left blank,
              Naero falls back to your server&apos;s <span className="font-mono">RESEND_API_KEY</span>{' '}
              environment variable.
            </p>
          </div>

          <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs flex items-center justify-between gap-3">
            <span className="text-[#D8D8D5]">Current API Key Status</span>
            <span className="font-mono text-white">
              {config?.hasDedicatedApiKey
                ? `Saved (${config.apiKeyPreview})`
                : config?.hasEnvFallbackKey
                  ? 'Fallback: RESEND_API_KEY env'
                  : 'Not configured'}
            </span>
          </div>

          <Input
            label="Support Resend API Key (leave blank to keep saved)"
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="re_xxxxxxxxxxxxxxxxxxxxxxxxx"
            className="h-10 bg-[#08090B] border-[#24262B] font-mono text-xs"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Support Sender Name"
              type="text"
              value={fromNameInput}
              onChange={(e) => setFromNameInput(e.target.value)}
              placeholder="Naero Support"
              className="h-10 bg-[#08090B] border-[#24262B]"
            />
            <Input
              label="Support From Email (verified in Resend)"
              type="email"
              value={fromEmailInput}
              onChange={(e) => setFromEmailInput(e.target.value)}
              placeholder="support@naero.cyou"
              className="h-10 bg-[#08090B] border-[#24262B]"
            />
          </div>

          <Input
            label="Reply-To Email (optional)"
            type="email"
            value={replyToInput}
            onChange={(e) => setReplyToInput(e.target.value)}
            placeholder="support@naero.cyou"
            className="h-10 bg-[#08090B] border-[#24262B]"
          />

          <div className="flex justify-end pt-1">
            <Button type="submit" variant="premium" loading={savingConfig} loadingText="Saving...">
              <span>Save Inbox Settings</span>
            </Button>
          </div>
        </form>
      )}

      {/* SENT HISTORY */}
      {subTab === 'history' && (
        <div className="rounded-2xl bg-[#141518] border border-[#24262B] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#24262B] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#D8D8D5]" />
              <span>Sent Support Emails</span>
            </h3>
            <span className="text-[11px] font-mono text-[#666A73]">
              Showing {history.length} recent record{history.length === 1 ? '' : 's'}
            </span>
          </div>

          {history.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#666A73]">
              No support emails have been sent yet.
            </div>
          ) : (
            <div className="divide-y divide-[#24262B]/70">
              {history.map((item) => (
                <div key={item.id} className="p-4 sm:p-5 space-y-2 hover:bg-[#141518] transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded text-[10px] font-mono uppercase border',
                          item.status === 'sent'
                            ? 'bg-[#D8D8D5] text-[#08090B] border-[#383B42]'
                            : item.status === 'preview'
                              ? 'bg-[#141518] text-[#F2F1ED] border-[#24262B]'
                              : 'bg-[#B51F32]/12 text-[#B51F32] border-[#B51F32]/35'
                        )}
                      >
                        {item.status}
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#D8D8D5]">
                        {item.category}
                      </span>
                      <span className="text-xs font-semibold text-white truncate">
                        {item.subject}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#666A73] tabular-nums">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-[#D8D8D5]">
                    To:{' '}
                    <span className="text-white font-mono">
                      {item.recipientUsername ? `${item.recipientUsername} <${item.recipientEmail}>` : item.recipientEmail}
                    </span>{' '}
                    · Sent by <span className="text-[#F2F1ED]">{item.sentByLabel}</span>
                  </p>
                  <p className="text-xs text-[#F2F1ED] line-clamp-2">{item.messageBody}</p>
                  {item.noteBody && (
                    <p className="text-[11px] text-[#D8D8D5] border-l-2 border-[#24262B] pl-2.5">
                      {item.noteLabel || 'NOTE FROM THE TEAM'}: {item.noteBody}
                    </p>
                  )}
                  {item.errorMessage && (
                    <p className="text-[11px] text-[#B51F32] font-mono">Error: {item.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
