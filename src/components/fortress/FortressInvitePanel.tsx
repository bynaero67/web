import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Hash,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { cn } from '../../lib/designSystem';
import { NaeroDropdown } from '../dropdowns';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

interface InviteChannel {
  id: string;
  name: string;
  parentName: string | null;
  type: number;
}

interface ManagedInviteItem {
  code: string;
  discordUrl: string;
  channelId: string;
  channelName: string;
  inviterName: string;
  uses: number;
  maxUses: number;
  maxAge: number;
  temporary: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  clean: {
    slug: string;
    title: string;
    description: string;
    imageUrl: string;
  } | null;
}

interface GuildInviteOverview {
  guildId: string;
  guildName: string;
  guildIconUrl: string | null;
  vanityUrlCode: string | null;
  channels: InviteChannel[];
  invites: ManagedInviteItem[];
}

const EXPIRY_OPTIONS = [
  { value: '0', label: 'Never expires' },
  { value: '1800', label: '30 minutes' },
  { value: '3600', label: '1 hour' },
  { value: '21600', label: '6 hours' },
  { value: '43200', label: '12 hours' },
  { value: '86400', label: '1 day' },
  { value: '604800', label: '7 days' },
];

function formatMaxAge(seconds: number): string {
  if (!seconds || seconds <= 0) return 'Never';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

export function FortressInvitePanel() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [overview, setOverview] = useState<GuildInviteOverview | null>(null);

  // Create form state
  const [channelId, setChannelId] = useState('');
  const [maxAge, setMaxAge] = useState('0');
  const [maxUses, setMaxUses] = useState('0');
  const [temporary, setTemporary] = useState(false);
  const [slug, setSlug] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [creating, setCreating] = useState(false);

  // Item actions
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [revokingCode, setRevokingCode] = useState<string | null>(null);
  const [aliasingCode, setAliasingCode] = useState<string | null>(null);
  const [aliasSlugDraft, setAliasSlugDraft] = useState('');
  const [aliasTitleDraft, setAliasTitleDraft] = useState('');
  const [savingAlias, setSavingAlias] = useState(false);

  const origin = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.origin;
  }, []);

  const fetchInvites = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<GuildInviteOverview & { error?: string }>('/api/fortress/bot/invites');
      if (!res.ok || res.data?.error) {
        setLoadError(res.data?.error || 'Could not load Discord server invites.');
        return;
      }
      setOverview(res.data);
      setChannelId((prev) => {
        if (prev && res.data!.channels.some((c) => c.id === prev)) return prev;
        return res.data!.channels[0]?.id || '';
      });
      setTitle((prev) => prev || res.data!.guildName || '');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchInvites();
  }, [fetchInvites]);

  const copyText = async (value: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast({ type: 'success', title: 'Copied', description: `${label} copied to clipboard.` });
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Could not access clipboard.' });
    }
  };

  const handleCreate = async () => {
    if (!channelId) {
      toast({ type: 'warning', title: 'Pick a Channel', description: 'Select a target Discord channel first.' });
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch<{ ok?: boolean; invite?: ManagedInviteItem; error?: string }>(
        '/api/fortress/bot/invites',
        {
          method: 'POST',
          body: JSON.stringify({
            channelId,
            maxAge: Number(maxAge) || 0,
            maxUses: Number(maxUses) || 0,
            temporary,
            slug: slug.trim() || undefined,
            title: title.trim() || undefined,
            description: description.trim() || undefined,
            imageUrl: imageUrl.trim() || undefined,
          }),
        }
      );

      if (!res.ok || !res.data?.invite) {
        toast({
          type: 'error',
          title: 'Invite Failed',
          description: res.data?.error || 'Could not create server invite.',
        });
        return;
      }

      const created = res.data.invite;
      setOverview((prev) =>
        prev
          ? { ...prev, invites: [created, ...prev.invites.filter((i) => i.code !== created.code)] }
          : prev
      );
      setSlug('');
      const cleanUrl = created.clean ? `${origin}/invite/${created.clean.slug}` : created.discordUrl;
      toast({
        type: 'success',
        title: 'Clean Invite Created',
        description: cleanUrl,
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Invite Failed',
        description: err instanceof Error ? err.message : 'Network error.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (code: string) => {
    setRevokingCode(code);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(`/api/fortress/bot/invites/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      });
      if (!res.ok || res.data?.error) {
        toast({ type: 'error', title: 'Revoke Failed', description: res.data?.error || 'Could not delete invite.' });
        return;
      }
      setOverview((prev) =>
        prev ? { ...prev, invites: prev.invites.filter((i) => i.code !== code) } : prev
      );
      toast({ type: 'info', title: 'Invite Revoked', description: `Removed invite code ${code}.` });
    } finally {
      setRevokingCode(null);
    }
  };

  const handleSaveAlias = async (code: string) => {
    if (!aliasSlugDraft.trim()) {
      toast({ type: 'warning', title: 'Slug Required', description: 'Enter a short link slug like "join".' });
      return;
    }
    setSavingAlias(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        clean?: { slug: string; title: string; description: string; imageUrl?: string };
        error?: string;
      }>(`/api/fortress/bot/invites/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          slug: aliasSlugDraft.trim(),
          title: aliasTitleDraft.trim() || overview?.guildName || undefined,
        }),
      });
      if (!res.ok || !res.data?.clean) {
        toast({
          type: 'error',
          title: 'Save Failed',
          description: res.data?.error || 'Could not update clean link.',
        });
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              invites: prev.invites.map((inv) =>
                inv.code === code
                  ? {
                      ...inv,
                      clean: {
                        slug: res.data!.clean!.slug,
                        title: res.data!.clean!.title,
                        description: res.data!.clean!.description,
                        imageUrl: res.data!.clean!.imageUrl || '',
                      },
                    }
                  : inv
              ),
            }
          : prev
      );
      setAliasingCode(null);
      toast({ type: 'success', title: 'Clean Link Saved', description: `/invite/${res.data.clean.slug}` });
    } finally {
      setSavingAlias(false);
    }
  };

  const previewTitle = title.trim() || overview?.guildName || 'Naero';
  const previewDesc = description.trim();
  const previewImg = imageUrl.trim() || overview?.guildIconUrl || BRAND.logoSrc;
  const previewSlug = slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-') || 'join';

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center">
              <UserPlus className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-white tracking-tight">INVITE</h2>
              <p className="text-xs text-[#666A73]">
                Create clean Discord server invite links without the &ldquo;invited you to join&rdquo; text preview.
              </p>
            </div>
          </div>
        </div>

        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={() => void fetchInvites()}
        >
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          <span>Refresh</span>
        </Button>
      </div>

      {loadError && (
        <div className="rounded-xl bg-[rgba(224,93,93,0.12)] border border-[#E05D5D]/35 px-4 py-3 text-xs text-[#F2A6A6]">
          {loadError}
        </div>
      )}

      {/* Generator + Live Clean Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-white">Create Server Invite</h3>
            {overview?.guildName && (
              <span className="text-[11px] font-mono text-[#666A73] truncate max-w-[200px]">
                {overview.guildName}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NaeroDropdown
              label="Target Channel"
              searchable
              disabled={!overview || overview.channels.length === 0}
              value={channelId}
              onChange={setChannelId}
              placeholder={loading ? 'Loading channels...' : 'Select channel'}
              options={(overview?.channels ?? []).map((ch) => ({
                value: ch.id,
                label: ch.type === 2 ? `VC · ${ch.name}` : `#${ch.name}`,
                description: ch.parentName || undefined,
              }))}
            />

            <NaeroDropdown
              label="Expires After"
              value={maxAge}
              onChange={setMaxAge}
              options={EXPIRY_OPTIONS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Max Uses (0 = Unlimited)"
              type="number"
              min={0}
              max={100}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder="0"
            />

            <Input
              label="Clean Link Slug (optional)"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="e.g. join"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Preview Title (clean, no 'invited you')"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={overview?.guildName || 'Naero'}
            />

            <Input
              label="Preview Image URL (optional)"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Uses server icon by default"
            />
          </div>

          <div>
            <label htmlFor="invite-desc" className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
              Preview Description (optional)
            </label>
            <textarea
              id="invite-desc"
              rows={2}
              maxLength={220}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Leave blank for just the title and icon."
              className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <label className="inline-flex items-center gap-2.5 text-xs text-[#F2F1ED] cursor-pointer">
              <Switch checked={temporary} onCheckedChange={setTemporary} />
              <span>Temporary membership</span>
            </label>

            <Button
              variant="premium"
              size="md"
              loading={creating}
              loadingText="Creating..."
              disabled={!channelId || loading}
              onClick={() => void handleCreate()}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Invite</span>
            </Button>
          </div>
        </div>

        {/* Clean Card Preview */}
        <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Link Preview</h3>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#F2F1ED]">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>No &ldquo;invited you to&rdquo; text</span>
              </span>
            </div>

            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
              <p className="text-[11px] font-mono text-[#7C8CFF] truncate">
                {origin}/invite/{previewSlug}
              </p>

              <div className="rounded-lg bg-[#1A1B22] border-l-2 border-[#D8D8D5] p-3 flex items-center gap-3">
                <img
                  src={previewImg}
                  alt={previewTitle}
                  className="w-12 h-12 rounded-lg object-cover border border-[#24262B] shrink-0 bg-[#08090B]"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = BRAND.logoSrc;
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">{previewTitle}</p>
                  {previewDesc && (
                    <p className="text-[11px] text-[#D8D8D5] line-clamp-2 mt-0.5">{previewDesc}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#666A73] leading-relaxed">
            Share the clean <span className="font-mono text-[#D8D8D5]">/invite/&lt;slug&gt;</span> link in Discord, Telegram, or anywhere else. Link previews show only your clean card, and clicking sends people straight to the Discord server.
          </p>
        </div>
      </div>

      {/* Active Server Invites */}
      <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-sm font-semibold text-white">Active Invites</h3>
          <span className="font-mono text-[11px] text-[#666A73] tabular-nums">
            {overview?.invites.length ?? 0} total
          </span>
        </div>

        {loading && !overview ? (
          <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-8 text-center text-xs text-[#666A73]">
            Loading active server invites...
          </div>
        ) : !overview || overview.invites.length === 0 ? (
          <div className="rounded-xl bg-[#08090B] border border-dashed border-[#24262B] p-8 text-center space-y-1.5">
            <Link2 className="w-5 h-5 text-[#666A73] mx-auto" aria-hidden="true" />
            <p className="text-xs text-[#D8D8D5]">No active invites yet</p>
            <p className="text-[11px] text-[#666A73]">Create one above to get a clean shareable server link.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {overview.invites.map((inv) => {
              const cleanUrl = inv.clean ? `${origin}/invite/${inv.clean.slug}` : null;
              const isAliasing = aliasingCode === inv.code;
              return (
                <div
                  key={inv.code}
                  className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-white">
                          <Hash className="w-3.5 h-3.5 text-[#666A73]" aria-hidden="true" />
                          <span>{inv.channelName}</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#D8D8D5]">{inv.code}</span>
                        <span className="text-[11px] text-[#666A73] tabular-nums">
                          {inv.uses}/{inv.maxUses === 0 ? '∞' : inv.maxUses} uses
                        </span>
                        <span className="text-[11px] text-[#666A73]">
                          · Exp: {formatMaxAge(inv.maxAge)}
                        </span>
                      </div>

                      {cleanUrl ? (
                        <p className="text-xs font-mono text-[#F2F1ED] truncate">{cleanUrl}</p>
                      ) : (
                        <p className="text-[11px] text-[#666A73]">
                          No clean slug yet — assign one to hide the &ldquo;invited you to&rdquo; card.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {cleanUrl ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void copyText(cleanUrl, `clean-${inv.code}`, 'Clean link')}
                        >
                          {copiedKey === `clean-${inv.code}` ? (
                            <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>Copy Clean</span>
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setAliasingCode(isAliasing ? null : inv.code);
                            setAliasSlugDraft(inv.code.toLowerCase());
                            setAliasTitleDraft(overview.guildName);
                          }}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Make Clean</span>
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void copyText(inv.discordUrl, `raw-${inv.code}`, 'discord.gg link')}
                      >
                        {copiedKey === `raw-${inv.code}` ? (
                          <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )}
                        <span>discord.gg</span>
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        loading={revokingCode === inv.code}
                        onClick={() => void handleRevoke(inv.code)}
                        aria-label={`Revoke invite ${inv.code}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#E07A7A]" />
                      </Button>
                    </div>
                  </div>

                  {isAliasing && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#24262B]">
                      <Input
                        label="Clean Slug"
                        value={aliasSlugDraft}
                        onChange={(e) => setAliasSlugDraft(e.target.value)}
                        placeholder="join"
                      />
                      <Input
                        label="Preview Title"
                        value={aliasTitleDraft}
                        onChange={(e) => setAliasTitleDraft(e.target.value)}
                        placeholder={overview.guildName}
                      />
                      <div className="flex items-end gap-2">
                        <Button
                          variant="premium"
                          size="sm"
                          loading={savingAlias}
                          onClick={() => void handleSaveAlias(inv.code)}
                        >
                          Save Link
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setAliasingCode(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
