import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  History,
  KeyRound,
  Link2,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
  User,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import {
  DEFAULT_PROFILE_CUSTOMIZATION,
  ensureProfileFontsLoaded,
  sanitizeProfileCustomization,
  type ProfileCustomization,
} from '../../lib/profileCustomization';
import { ProfileCardPreview } from '../profile/ProfileCardPreview';
import { ProfileCustomizer } from '../profile/ProfileCustomizer';
import type {
  AccountDashboardResponse,
  AppTab,
  DashboardHwidRequest,
  DashboardVerificationItem,
  DiscordClaimedKey,
  DiscordProfileSummary,
  NaeroLicenseKey,
  NaeroUser,
} from '../../types/naero';
import { DiscordLogo } from './DiscordView';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Overlay';
import { useToast } from '../ui/Toast';

interface DashboardViewProps {
  user: NaeroUser | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onNavigate: (tab: AppTab) => void;
  onRefreshSession?: () => Promise<void>;
}

function formatCountdown(expiresIso: string, nowMs: number): {
  label: string;
  expired: boolean;
  percentLeft: number;
  createdFallbackMs: number;
} {
  const expMs = new Date(expiresIso).getTime();
  const remaining = Math.max(0, expMs - nowMs);
  if (remaining <= 0) {
    return { label: 'Expired', expired: true, percentLeft: 0, createdFallbackMs: 24 * 3_600_000 };
  }
  const totalSec = Math.floor(remaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const label = days > 0 ? `${days}d ${pad(hrs)}h ${pad(mins)}m` : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  const pct = Math.min(100, Math.max(2, (remaining / (24 * 3_600_000)) * 100));
  return { label, expired: false, percentLeft: pct, createdFallbackMs: 24 * 3_600_000 };
}

function computeProgress(createdIso: string | null, expiresIso: string, nowMs: number): number {
  const expMs = new Date(expiresIso).getTime();
  const startMs = createdIso ? new Date(createdIso).getTime() : expMs - 24 * 3_600_000;
  const total = Math.max(60_000, expMs - startMs);
  const left = Math.max(0, expMs - nowMs);
  return Math.min(100, Math.max(0, (left / total) * 100));
}

function maskKeyValue(value: string): string {
  if (!value || value.length <= 8) return value;
  return `${value.slice(0, 6)}••••••${value.slice(-4)}`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getStatusPillClasses(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'claimed' || s === 'completed' || s === 'resolved') {
    return 'bg-[#F2F1ED]/12 text-[#F2F1ED] border-[#B51F32]/30';
  }
  if (s === 'reviewing' || s === 'open' || s === 'in_progress') {
    return 'bg-[#92949A]/12 text-[#92949A] border-[#92949A]/30';
  }
  if (s === 'revoked' || s === 'failed' || s === 'expired' || s === 'abandoned') {
    return 'bg-[#B51F32]/10 text-[#B51F32] border-[#B51F32]/25';
  }
  return 'bg-[#24262B] text-[#D8D8D5] border-[#383B42]';
}

export function DashboardView({
  user,
  onOpenAuth,
  onNavigate,
  onRefreshSession,
}: DashboardViewProps) {
  const [keys, setKeys] = useState<NaeroLicenseKey[]>([]);
  const [discordKeys, setDiscordKeys] = useState<DiscordClaimedKey[]>([]);
  const [discordProfile, setDiscordProfile] = useState<DiscordProfileSummary | null>(user?.discord ?? null);
  const [verificationHistory, setVerificationHistory] = useState<DashboardVerificationItem[]>([]);
  const [hwidRequests, setHwidRequests] = useState<DashboardHwidRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingDiscord, setSyncingDiscord] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLoader, setCopiedLoader] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [profileCustomization, setProfileCustomization] = useState<ProfileCustomization>(
    DEFAULT_PROFILE_CUSTOMIZATION
  );
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // HWID reset modal state
  const [hwidModalOpen, setHwidModalOpen] = useState(false);
  const [selectedHwidKeyId, setSelectedHwidKeyId] = useState('');
  const [hwidReason, setHwidReason] = useState('');
  const [submittingHwid, setSubmittingHwid] = useState(false);

  // Revoke confirmation modal state
  const [revokeTarget, setRevokeTarget] = useState<NaeroLicenseKey | null>(null);
  const [revoking, setRevoking] = useState(false);

  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  // Lazy-load optional custom profile fonts once on Dashboard mount
  useEffect(() => {
    ensureProfileFontsLoaded();
  }, []);

  // Live 1-second tick for active key countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadDashboard = useCallback(async (quiet = false) => {
    if (!user) {
      setKeys([]);
      setDiscordKeys([]);
      setDiscordProfile(null);
      setVerificationHistory([]);
      setHwidRequests([]);
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    const res = await apiFetch<AccountDashboardResponse & { error?: string }>('/api/account/dashboard');
    if (res.ok) {
      setKeys(res.data.keys ?? []);
      setDiscordKeys(res.data.discordKeys ?? []);
      setDiscordProfile(res.data.discordProfile ?? user.discord ?? null);
      setVerificationHistory(res.data.verificationHistory ?? []);
      setHwidRequests(res.data.hwidRequests ?? []);
      if (res.data.profileCustomization) {
        setProfileCustomization(sanitizeProfileCustomization(res.data.profileCustomization));
      }
    } else if (!quiet) {
      toast({
        type: 'error',
        title: 'Unable to Load Dashboard',
        description: res.data?.error || 'Please refresh and try again.',
      });
    }
    setLoading(false);
  }, [toast, user]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activeAccountKeys = useMemo(
    () =>
      keys.filter(
        (k) =>
          k.status.toLowerCase() === 'active' &&
          new Date(k.expiresAt).getTime() > nowMs
      ),
    [keys, nowMs]
  );

  const activeDiscordKeys = useMemo(
    () =>
      discordKeys.filter(
        (k) =>
          k.status.toLowerCase() === 'active' &&
          (!k.expiresAt || new Date(k.expiresAt).getTime() > nowMs)
      ),
    [discordKeys, nowMs]
  );

  const spotlightKey = useMemo(() => {
    const sortedAccount = [...activeAccountKeys].sort(
      (a, b) => new Date(b.expiresAt).getTime() - new Date(a.expiresAt).getTime()
    );
    if (sortedAccount.length > 0) {
      return {
        kind: 'account' as const,
        id: sortedAccount[0].id,
        keyValue: sortedAccount[0].keyValue,
        tier: sortedAccount[0].tier,
        expiresAt: sortedAccount[0].expiresAt,
        createdAt: sortedAccount[0].createdAt,
        hwidBound: sortedAccount[0].hwidBound,
      };
    }
    const sortedDiscord = [...activeDiscordKeys]
      .filter((k) => Boolean(k.expiresAt))
      .sort(
        (a, b) =>
          new Date(b.expiresAt || 0).getTime() - new Date(a.expiresAt || 0).getTime()
      );
    if (sortedDiscord.length > 0) {
      return {
        kind: 'discord' as const,
        id: `dc:${sortedDiscord[0].keyPreview}`,
        keyValue: sortedDiscord[0].keyValue,
        tier: sortedDiscord[0].tier,
        expiresAt: sortedDiscord[0].expiresAt!,
        createdAt: sortedDiscord[0].claimedAt,
        hwidBound: false,
      };
    }
    return null;
  }, [activeAccountKeys, activeDiscordKeys]);

  const resettableKeys = useMemo(
    () => keys.filter((k) => k.status.toLowerCase() !== 'revoked'),
    [keys]
  );

  const openHwidCount = useMemo(
    () => hwidRequests.filter((r) => r.status === 'open' || r.status === 'reviewing').length,
    [hwidRequests]
  );

  const completedVerifications = useMemo(
    () =>
      verificationHistory.filter(
        (v) => v.status === 'completed' || v.status === 'claimed'
      ).length,
    [verificationHistory]
  );

  const copyValue = async (id: string, value: string, label = 'Key') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
      toast({ type: 'success', title: `${label} Copied`, description: 'Ready to paste.' });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Please copy manually.' });
    }
  };

  const handleCopyLoader = async () => {
    try {
      const res = await apiFetch<{ loadstring?: string }>('/api/loader?format=json');
      const snippet = res.ok && res.data.loadstring ? res.data.loadstring : BRAND.defaultLoadstring;
      await navigator.clipboard.writeText(snippet);
      setCopiedLoader(true);
      setTimeout(() => setCopiedLoader(false), 1800);
      toast({
        type: 'success',
        title: 'Loader Copied',
        description: 'Paste it straight into your Roblox executor.',
      });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Open the Loader page to copy.' });
    }
  };

  const handleSyncDiscord = async () => {
    setSyncingDiscord(true);
    const res = await apiFetch<{
      linked?: boolean;
      profile?: DiscordProfileSummary;
      claimedKeys?: DiscordClaimedKey[];
      error?: string;
    }>('/api/auth/discord/refresh', { method: 'POST' });
    if (res.ok && res.data.linked) {
      if (res.data.profile) setDiscordProfile(res.data.profile);
      if (Array.isArray(res.data.claimedKeys)) setDiscordKeys(res.data.claimedKeys);
      await onRefreshSession?.();
      toast({
        type: 'success',
        title: 'Discord Synced',
        description: res.data.profile?.highestRole
          ? `Role updated: ${res.data.profile.highestRole.name}`
          : 'Profile and server roles refreshed.',
      });
    } else {
      toast({
        type: 'info',
        title: 'Link Discord',
        description: res.data?.error || 'Sign in with Discord once to link your roles and keys.',
      });
    }
    setSyncingDiscord(false);
  };

  const openHwidResetModal = (preselectKeyId?: string) => {
    const fallback = preselectKeyId || activeAccountKeys[0]?.id || resettableKeys[0]?.id || '';
    setSelectedHwidKeyId(fallback);
    setHwidReason('');
    setHwidModalOpen(true);
  };

  const handleSubmitHwidReset = async () => {
    if (!selectedHwidKeyId) return;
    setSubmittingHwid(true);
    const res = await apiFetch<{ request?: DashboardHwidRequest; error?: string }>(
      '/api/account/hwid-reset-request',
      {
        method: 'POST',
        body: JSON.stringify({
          keyId: selectedHwidKeyId,
          reason: hwidReason.trim(),
        }),
      }
    );
    if (res.ok && res.data.request) {
      setHwidRequests((prev) => [res.data.request!, ...prev]);
      setHwidModalOpen(false);
      toast({
        type: 'success',
        title: 'HWID Reset Requested',
        description: `Ticket ${res.data.request.ticketCode} sent to Naero staff.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Request Failed',
        description: res.data?.error || 'Could not submit HWID reset request.',
      });
    }
    setSubmittingHwid(false);
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    const res = await apiFetch<{ revoked?: boolean; error?: string }>(
      `/api/keys/${encodeURIComponent(revokeTarget.id)}/revoke`,
      { method: 'POST' }
    );
    if (res.ok) {
      setKeys((prev) =>
        prev.map((k) => (k.id === revokeTarget.id ? { ...k, status: 'revoked' } : k))
      );
      toast({
        type: 'success',
        title: 'Key Revoked',
        description: 'The selected key has been deactivated.',
      });
      setRevokeTarget(null);
    } else {
      toast({
        type: 'error',
        title: 'Revoke Failed',
        description: res.data?.error || 'Unable to revoke this key.',
      });
    }
    setRevoking(false);
  };

  // Signed-out gate
  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, ease: NAERO_TOKENS.ease }}
          className="pb-panel rounded-3xl p-8 sm:p-10 text-center"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#24262B] border border-[#383B42]/60 flex items-center justify-center mb-5">
            <Lock className="w-5 h-5 text-[#D8D8D5]" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F2F1ED]">
            Your Personal Dashboard
          </h1>
          <p className="mt-2.5 text-sm text-[#666A73] leading-relaxed max-w-md mx-auto">
            Sign in to view your active key countdown, linked Discord role badge, request HWID resets, and track your verification history.
          </p>
          <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              variant="primary"
              size="lg"
              className="w-full sm:w-auto"
              onClick={() => onOpenAuth('login')}
            >
              Sign In
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="w-full sm:w-auto"
              onClick={() => onOpenAuth('register')}
            >
              Create Account
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  const spotlightCountdown = spotlightKey
    ? formatCountdown(spotlightKey.expiresAt, nowMs)
    : null;
  const spotlightPercent = spotlightKey
    ? computeProgress(spotlightKey.createdAt, spotlightKey.expiresAt, nowMs)
    : 0;
  const displayName = discordProfile?.displayName || user.username;
  const provider = user.lastAuthProvider === 'discord' ? 'discord' : 'email';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Header / Live Customized Profile Hero Card */}
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
      >
        <ProfileCardPreview
          customization={profileCustomization}
          displayName={displayName}
          usernameHandle={discordProfile ? `@${discordProfile.username}` : user.email}
          joinedLabel={formatShortDate(user.createdAt)}
          provider={provider}
          emailVerified={user.emailVerified}
          discordProfile={discordProfile}
          actions={
            <>
              <Button
                variant={customizerOpen ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setCustomizerOpen((prev) => !prev)}
                className="flex-1 sm:flex-initial"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>{customizerOpen ? 'Hide Style' : 'Profile Style'}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCopyLoader()}
                className="flex-1 sm:flex-initial"
              >
                {copiedLoader ? (
                  <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                ) : (
                  <Terminal className="w-3.5 h-3.5" />
                )}
                <span>{copiedLoader ? 'Copied Loader' : 'Copy Loader'}</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => onNavigate('get-access')}
                className="flex-1 sm:flex-initial"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Get New Key</span>
              </Button>
            </>
          }
        />
      </motion.div>

      {/* Expandable Banner, Font & Nitro Name Style Editor */}
      <AnimatePresence initial={false}>
        {customizerOpen && (
          <ProfileCustomizer
            savedCustomization={profileCustomization}
            displayName={displayName}
            usernameHandle={discordProfile ? `@${discordProfile.username}` : user.email}
            joinedLabel={formatShortDate(user.createdAt)}
            provider={provider}
            emailVerified={user.emailVerified}
            discordProfile={discordProfile}
            onSaved={(next) => {
              setProfileCustomization(next);
              void onRefreshSession?.();
            }}
            onClose={() => setCustomizerOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Active Key Spotlight + Quick Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.05, ease: NAERO_TOKENS.ease }}
          className="pb-panel lg:col-span-8 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          {loading ? (
            <div className="space-y-4">
              <div className="h-5 w-40 rounded-lg naero-skeleton" />
              <div className="h-12 w-full rounded-xl naero-skeleton" />
              <div className="h-2 w-full rounded-full naero-skeleton" />
            </div>
          ) : spotlightKey && spotlightCountdown ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#666A73]">
                    <span className="w-2 h-2 rounded-full bg-[#F2F1ED]" />
                    <span>Active Key · {spotlightKey.tier}</span>
                  </div>
                  <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F1ED] tabular-nums">
                    {spotlightCountdown.label}
                  </p>
                  <p className="text-xs text-[#666A73] mt-0.5">
                    Expires {formatDateTime(spotlightKey.expiresAt)}
                  </p>
                </div>

                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border',
                    spotlightKey.hwidBound
                      ? 'bg-[#A8ABB2]/10 text-[#A8ABB2] border-[#A8ABB2]/25'
                      : 'bg-[#24262B] text-[#D8D8D5] border-[#383B42]'
                  )}
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{spotlightKey.hwidBound ? 'HWID Bound' : 'Not Bound Yet'}</span>
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-2xl bg-[#08090B] border border-[#24262B] p-3">
                  <code className="flex-1 min-w-0 font-mono text-sm text-[#F2F1ED] tracking-wide truncate px-1">
                    {revealedIds[spotlightKey.id]
                      ? spotlightKey.keyValue
                      : maskKeyValue(spotlightKey.keyValue)}
                  </code>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={revealedIds[spotlightKey.id] ? 'Hide key' : 'Reveal key'}
                      onClick={() =>
                        setRevealedIds((prev) => ({
                          ...prev,
                          [spotlightKey.id]: !prev[spotlightKey.id],
                        }))
                      }
                    >
                      {revealedIds[spotlightKey.id] ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span className="sm:hidden">
                        {revealedIds[spotlightKey.id] ? 'Hide' : 'Show'}
                      </span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        void copyValue(spotlightKey.id, spotlightKey.keyValue, 'Active Key')
                      }
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        {copiedId === spotlightKey.id ? (
                          <motion.span
                            key="check"
                            initial={{ scale: 0.7, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.7, opacity: 0 }}
                            transition={{ duration: 0.14 }}
                            className="inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Copied
                          </motion.span>
                        ) : (
                          <motion.span
                            key="copy"
                            initial={{ scale: 0.7, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.7, opacity: 0 }}
                            transition={{ duration: 0.14 }}
                            className="inline-flex items-center gap-1.5"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy Key
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </Button>
                  </div>
                </div>

                <div>
                  <div className="h-1.5 w-full rounded-full bg-[#08090B] border border-[#24262B] overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-[#D8D8D5] origin-left"
                      initial={false}
                      animate={{ scaleX: spotlightPercent / 100 }}
                      transition={{ duration: 0.4, ease: NAERO_TOKENS.ease }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      openHwidResetModal(
                        spotlightKey.kind === 'account' ? spotlightKey.id : undefined
                      )
                    }
                    disabled={resettableKeys.length === 0}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D8D8D5] hover:text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Request HWID Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('keys')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#666A73] hover:text-[#F2F1ED] transition-colors cursor-pointer"
                  >
                    <span>Open Keys Portal</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                  No active key yet
                </h2>
                <p className="mt-1 text-sm text-[#666A73] max-w-md">
                  Complete a quick verification checkpoint to unlock a fresh key with a live countdown here.
                </p>
              </div>
              <Button variant="primary" size="md" onClick={() => onNavigate('get-access')}>
                <KeyRound className="w-4 h-4" />
                <span>Get Free Key</span>
              </Button>
            </div>
          )}
        </motion.section>

        {/* Quick Stats Stack */}
        <motion.aside
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.09, ease: NAERO_TOKENS.ease }}
          className="lg:col-span-4 grid grid-cols-3 lg:grid-cols-1 gap-3"
        >
          <div className="rounded-2xl bg-[#141518]/90 border border-[#24262B] p-4 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-[#666A73]">Active Keys</span>
            <p className="mt-1.5 font-display text-2xl font-semibold text-[#F2F1ED] tabular-nums">
              {loading ? '—' : activeAccountKeys.length + activeDiscordKeys.length}
            </p>
          </div>
          <div className="rounded-2xl bg-[#141518]/90 border border-[#24262B] p-4 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-[#666A73]">Verifications</span>
            <p className="mt-1.5 font-display text-2xl font-semibold text-[#F2F1ED] tabular-nums">
              {loading ? '—' : completedVerifications}
            </p>
          </div>
          <div className="rounded-2xl bg-[#141518]/90 border border-[#24262B] p-4 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-[#666A73]">Open HWID Resets</span>
            <p className="mt-1.5 font-display text-2xl font-semibold text-[#F2F1ED] tabular-nums">
              {loading ? '—' : openHwidCount}
            </p>
          </div>
        </motion.aside>
      </div>

      {/* Linked Accounts + Your Keys */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Linked Accounts */}
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.12, ease: NAERO_TOKENS.ease }}
          className="lg:col-span-4 rounded-3xl bg-[#141518]/90 border border-[#24262B] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#D8D8D5]" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#F2F1ED]">
                Linked Accounts
              </h2>
            </div>
            {discordProfile && (
              <Button
                variant="ghost"
                size="sm"
                loading={syncingDiscord}
                onClick={() => void handleSyncDiscord()}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync</span>
              </Button>
            )}
          </div>

          <div className="space-y-3">
            {/* Email */}
            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
                <User className="w-4 h-4 text-[#D8D8D5]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#F2F1ED]">Naero Account</p>
                <p className="text-[11px] text-[#666A73] truncate">{user.email}</p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium border bg-[#F2F1ED]/10 text-[#F2F1ED] border-[#B51F32]/25 shrink-0">
                Active
              </span>
            </div>

            {/* Discord */}
            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
                  <DiscordLogo className="w-4 h-4 text-[#A8ABB2]" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[#F2F1ED]">Discord</p>
                  <p className="text-[11px] text-[#666A73] truncate">
                    {discordProfile ? `@${discordProfile.username}` : 'Not linked yet'}
                  </p>
                </div>
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0',
                    discordProfile
                      ? 'bg-[#F2F1ED]/10 text-[#F2F1ED] border-[#B51F32]/25'
                      : 'bg-[#24262B] text-[#666A73] border-[#383B42]'
                  )}
                >
                  {discordProfile ? 'Linked' : 'Unlinked'}
                </span>
              </div>

              {discordProfile ? (
                <div className="pt-2 border-t border-[#24262B] space-y-2">
                  {discordProfile.serverName && (
                    <p className="text-[11px] text-[#666A73]">
                      Server: <span className="text-[#D8D8D5]">{discordProfile.serverName}</span>
                    </p>
                  )}
                  {discordProfile.roles && discordProfile.roles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {discordProfile.roles.slice(0, 6).map((role) => (
                        <span
                          key={role.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] border bg-[#141518]"
                          style={{
                            borderColor: `${role.colorHex}55`,
                            color: '#E5E7EB',
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: role.colorHex }}
                          />
                          <span className="truncate max-w-[120px]">{role.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => onOpenAuth('login')}
                >
                  <DiscordLogo className="w-3.5 h-3.5 text-[#A8ABB2]" />
                  <span>Connect Discord</span>
                </Button>
              )}
            </div>
          </div>
        </motion.section>

        {/* Keys List */}
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.15, ease: NAERO_TOKENS.ease }}
          className="lg:col-span-8 rounded-3xl bg-[#141518]/90 border border-[#24262B] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#D8D8D5]" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#F2F1ED]">
                Your Keys ({keys.length + discordKeys.length})
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={resettableKeys.length === 0}
              onClick={() => openHwidResetModal()}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Request HWID Reset</span>
            </Button>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-16 rounded-2xl naero-skeleton" />
              ))}
            </div>
          ) : keys.length === 0 && discordKeys.length === 0 ? (
            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-8 text-center">
              <p className="text-sm font-medium text-[#F2F1ED]">No keys on your account</p>
              <p className="mt-1 text-xs text-[#666A73]">
                Grab a free key via verification or claim one through our Discord bot.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {keys.map((k) => {
                const cd = formatCountdown(k.expiresAt, nowMs);
                const revealed = Boolean(revealedIds[k.id]);
                const effectiveStatus =
                  k.status.toLowerCase() === 'active' && cd.expired ? 'expired' : k.status;
                return (
                  <div
                    key={k.id}
                    className="rounded-2xl bg-[#08090B] border border-[#24262B] hover:border-[#383B42] p-3.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono text-xs sm:text-sm text-[#F2F1ED] truncate">
                          {revealed ? k.keyValue : maskKeyValue(k.keyValue)}
                        </code>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10px] font-medium border capitalize',
                            getStatusPillClasses(effectiveStatus)
                          )}
                        >
                          {effectiveStatus}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#666A73]">
                        <span>{k.tier}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{cd.label}</span>
                        {k.hwidBound && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#A8ABB2]">HWID Bound</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={revealed ? 'Hide key' : 'Reveal key'}
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [k.id]: !prev[k.id] }))
                        }
                      >
                        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void copyValue(k.id, k.keyValue)}
                      >
                        {copiedId === k.id ? (
                          <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedId === k.id ? 'Copied' : 'Copy'}
                        </span>
                      </Button>
                      {effectiveStatus.toLowerCase() !== 'revoked' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Revoke key"
                          onClick={() => setRevokeTarget(k)}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#666A73] hover:text-[#B51F32]" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}

              {discordKeys.map((dk) => {
                const dkId = `dc-${dk.keyPreview}`;
                const revealed = Boolean(revealedIds[dkId]);
                return (
                  <div
                    key={dkId}
                    className="rounded-2xl bg-[#08090B] border border-[#24262B] hover:border-[#383B42] p-3.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono text-xs sm:text-sm text-[#F2F1ED] truncate">
                          {revealed ? dk.keyValue : dk.keyPreview || maskKeyValue(dk.keyValue)}
                        </code>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10px] font-medium border capitalize',
                            getStatusPillClasses(dk.status)
                          )}
                        >
                          {dk.status}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border border-[#383B42] text-[#A8ABB2] bg-[#141518]">
                          <DiscordLogo className="w-2.5 h-2.5" />
                          Discord
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#666A73]">
                        {dk.tier}
                        {dk.expiresAt ? ` · ${formatCountdown(dk.expiresAt, nowMs).label}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={revealed ? 'Hide key' : 'Reveal key'}
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [dkId]: !prev[dkId] }))
                        }
                      >
                        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void copyValue(dkId, dk.keyValue, 'Discord Key')}
                      >
                        {copiedId === dkId ? (
                          <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.section>
      </div>

      {/* Verification History + HWID Reset Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.18, ease: NAERO_TOKENS.ease }}
          className="rounded-3xl bg-[#141518]/90 border border-[#24262B] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#D8D8D5]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#F2F1ED]">
              Recent Verification History
            </h2>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-14 rounded-2xl naero-skeleton" />
              ))}
            </div>
          ) : verificationHistory.length === 0 ? (
            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-6 text-center text-xs text-[#666A73]">
              No verification sessions yet. Start one from Get New Key.
            </div>
          ) : (
            <div className="divide-y divide-[#24262B] rounded-2xl bg-[#08090B] border border-[#24262B] overflow-hidden">
              {verificationHistory.slice(0, 8).map((v) => (
                <div
                  key={v.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#F2F1ED] truncate">
                      {v.planName}
                    </p>
                    <p className="text-[11px] text-[#666A73] mt-0.5 flex items-center gap-1.5">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{formatDateTime(v.startedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {v.completedCheckpoints}/{v.requiredCheckpoints} steps
                      </span>
                    </p>
                  </div>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[10px] font-medium border capitalize shrink-0',
                      getStatusPillClasses(v.status)
                    )}
                  >
                    {v.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </motion.section>

        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: shouldReduce ? 0 : 0.21, ease: NAERO_TOKENS.ease }}
          className="rounded-3xl bg-[#141518]/90 border border-[#24262B] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#D8D8D5]" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#F2F1ED]">
                HWID Reset Requests
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={resettableKeys.length === 0}
              onClick={() => openHwidResetModal()}
            >
              New Request
            </Button>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-14 rounded-2xl naero-skeleton" />
              ))}
            </div>
          ) : hwidRequests.length === 0 ? (
            <div className="rounded-2xl bg-[#08090B] border border-[#24262B] p-6 text-center text-xs text-[#666A73]">
              No HWID reset requests submitted. Switched PCs or executors? Request a reset anytime.
            </div>
          ) : (
            <div className="divide-y divide-[#24262B] rounded-2xl bg-[#08090B] border border-[#24262B] overflow-hidden">
              {hwidRequests.slice(0, 8).map((r) => (
                <div key={r.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[#D8D8D5]">{r.ticketCode}</span>
                      {r.keyPrefix && (
                        <span className="text-[11px] text-[#666A73]">· {r.keyPrefix}…</span>
                      )}
                    </div>
                    <p className="text-xs text-[#F2F1ED] mt-0.5 line-clamp-2">{r.reason}</p>
                    <p className="text-[11px] text-[#666A73] mt-0.5">
                      {formatDateTime(r.createdAt)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[10px] font-medium border capitalize shrink-0',
                      getStatusPillClasses(r.status)
                    )}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </motion.section>
      </div>

      {/* HWID Reset Request Modal */}
      <Dialog
        open={hwidModalOpen}
        onClose={() => !submittingHwid && setHwidModalOpen(false)}
        title="Request HWID Reset"
        subtitle="Staff will review and clear the hardware binding for your selected key."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="hwid-key-select" className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
              Select Key
            </label>
            <select
              id="hwid-key-select"
              value={selectedHwidKeyId}
              onChange={(e) => setSelectedHwidKeyId(e.target.value)}
              className="w-full h-10 rounded-xl bg-[#08090B] border border-[#24262B] px-3 text-sm text-[#F2F1ED] focus:outline-none focus:border-[#666A73]"
            >
              {resettableKeys.map((k) => (
                <option key={k.id} value={k.id}>
                  {maskKeyValue(k.keyValue)} — {k.tier}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hwid-reason" className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
              Reason (optional)
            </label>
            <textarea
              id="hwid-reason"
              rows={3}
              maxLength={400}
              value={hwidReason}
              onChange={(e) => setHwidReason(e.target.value)}
              placeholder="e.g. Switched to a new PC or reinstalled Windows."
              className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 text-sm text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-none"
            />
            <p className="mt-1 text-right text-[11px] text-[#666A73]">
              {hwidReason.length}/400
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={submittingHwid}
              onClick={() => setHwidModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={submittingHwid}
              loadingText="Submitting..."
              disabled={!selectedHwidKeyId}
              onClick={() => void handleSubmitHwidReset()}
            >
              Submit Request
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Revoke Key Confirmation Modal */}
      <Dialog
        open={Boolean(revokeTarget)}
        onClose={() => !revoking && setRevokeTarget(null)}
        title="Revoke Key"
        subtitle="This immediately deactivates the key and cannot be undone."
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          {revokeTarget && (
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-xs text-[#F2F1ED] text-center">
              {maskKeyValue(revokeTarget.keyValue)}
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={revoking}
              onClick={() => setRevokeTarget(null)}
            >
              Keep Key
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={revoking}
              loadingText="Revoking..."
              onClick={() => void handleConfirmRevoke()}
            >
              Revoke Key
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
