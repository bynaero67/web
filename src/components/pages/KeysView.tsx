import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, CheckCircle2, Copy, KeyRound, Loader2, Lock, RefreshCw, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type {
  AccessPlanDto,
  AppTab,
  DiscordClaimedKey,
  DiscordProfileSummary,
  NaeroLicenseKey,
  NaeroUser,
  VerificationProvider,
  VerificationProviderSummary,
} from '../../types/naero';
import { WordReveal } from '../motion/MotionPrimitives';
import { DEFAULT_VERIFICATION_PROVIDERS } from '../keys/ProviderPickerModal';
import { DiscordLogo } from './DiscordView';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Overlay';
import { Switch } from '../ui/Switch';
import { NaeroSkeleton } from '../ui/NaeroFeedback';
import { useToast } from '../ui/Toast';

interface ActiveSessionSummary {
  id: string;
  planId: string;
  planName: string;
  provider?: string;
  status: string;
  completedCheckpoints: number;
  requiredCheckpoints: number;
  elapsedSeconds: number;
  remainingSeconds: number;
}

interface KeysViewProps {
  user: NaeroUser | null;
  onOpenAuth: () => void;
  onNavigate?: (tab: AppTab) => void;
  onOpenGetAccess?: () => void;
}

const FALLBACK_PROVIDERS: VerificationProviderSummary[] = DEFAULT_VERIFICATION_PROVIDERS;

const FALLBACK_DURATIONS: AccessPlanDto[] = [
  {
    id: 'plan-24h',
    slug: '24h',
    name: '24 Hour Access',
    durationHours: 24,
    checkpointCount: 1,
    description: 'Standard full-day access across supported Naero scripts.',
    enabled: true,
    sortOrder: 1,
  },
  {
    id: 'plan-48h',
    slug: '48h',
    name: '48 Hour Access',
    durationHours: 48,
    checkpointCount: 2,
    description: 'Two-day extended session with fewer key renewals.',
    enabled: true,
    sortOrder: 2,
  },
  {
    id: 'plan-72h',
    slug: '72h',
    name: '72 Hour Access',
    durationHours: 72,
    checkpointCount: 3,
    description: 'Maximum 3-day execution pass bound to your account.',
    enabled: true,
    sortOrder: 3,
  },
];

function formatExpiry(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hours = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

export function KeysView({ user, onOpenAuth, onNavigate, onOpenGetAccess }: KeysViewProps) {
  const [keys, setKeys] = useState<NaeroLicenseKey[]>([]);
  const [discordKeys, setDiscordKeys] = useState<DiscordClaimedKey[]>([]);
  const [discordProfile, setDiscordProfile] = useState<DiscordProfileSummary | null>(user?.discord ?? null);
  const [syncingDiscord, setSyncingDiscord] = useState(false);
  const [plans, setPlans] = useState<AccessPlanDto[]>(FALLBACK_DURATIONS);
  const [providers, setProviders] = useState<VerificationProviderSummary[]>(FALLBACK_PROVIDERS);
  const [lootlabsEnabled, setLootlabsEnabled] = useState(false);
  const [activeSession, setActiveSession] = useState<ActiveSessionSummary | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<VerificationProvider | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hideRevoked, setHideRevoked] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<{
    requestedPlanId: string;
    requestedProvider: VerificationProvider;
    existing: ActiveSessionSummary;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stepTwoRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const loadPortal = useCallback(async () => {
    if (!user) {
      setKeys([]);
      setDiscordKeys([]);
      setDiscordProfile(null);
      setActiveSession(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const [keysRes, plansRes] = await Promise.all([
      apiFetch<{
        keys?: NaeroLicenseKey[];
        discordKeys?: DiscordClaimedKey[];
        discordProfile?: DiscordProfileSummary | null;
        error?: string;
      }>('/api/keys'),
      apiFetch<{
        plans?: AccessPlanDto[];
        providers?: VerificationProviderSummary[];
        lootlabsEnabled?: boolean;
        activeSession?: ActiveSessionSummary | null;
      }>('/api/access/plans'),
    ]);

    if (keysRes.ok && keysRes.data.keys) {
      setKeys(keysRes.data.keys);
      setDiscordKeys(keysRes.data.discordKeys ?? []);
      setDiscordProfile(keysRes.data.discordProfile ?? user.discord ?? null);
    } else if (!keysRes.ok) {
      setError(keysRes.data.error || 'Unable to load keys.');
    }

    if (plansRes.ok) {
      if (Array.isArray(plansRes.data.plans) && plansRes.data.plans.length > 0) {
        setPlans(plansRes.data.plans);
        setSelectedPlanId((curr) =>
          curr && plansRes.data.plans!.some((p) => p.id === curr) ? curr : null
        );
      }
      if (Array.isArray(plansRes.data.providers) && plansRes.data.providers.length > 0) {
        setProviders(plansRes.data.providers);
      }
      setLootlabsEnabled(Boolean(plansRes.data.lootlabsEnabled));
      setActiveSession(plansRes.data.activeSession ?? null);
    }

    setLoading(false);
  }, [user]);

  const handleSyncDiscordProfile = async () => {
    setSyncingDiscord(true);
    const res = await apiFetch<{
      linked?: boolean;
      profile?: DiscordProfileSummary | null;
      claimedKeys?: DiscordClaimedKey[];
      error?: string;
    }>('/api/auth/discord/profile');
    if (res.ok && res.data.profile) {
      setDiscordProfile(res.data.profile);
      setDiscordKeys(res.data.claimedKeys ?? []);
      toast({
        type: 'success',
        title: 'Synced from Discord Bot',
        description: `Updated role, avatar, and ${res.data.claimedKeys?.length ?? 0} claimed key(s).`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Sync Failed',
        description: res.data.error || 'Could not refresh Discord member info.',
      });
    }
    setSyncingDiscord(false);
  };

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const selectedPlan = useMemo(
    () => (selectedPlanId ? plans.find((p) => p.id === selectedPlanId) ?? null : null),
    [plans, selectedPlanId]
  );

  const enabledProviders = useMemo(
    () => providers.filter((p) => p.enabled),
    [providers]
  );

  const anyProviderEnabled = useMemo(
    () => enabledProviders.length > 0 || lootlabsEnabled,
    [enabledProviders.length, lootlabsEnabled]
  );

  const handleStartVerification = async (
    planId: string,
    providerId: VerificationProvider,
    replaceExisting = false
  ) => {
    try {
      window.localStorage.setItem('naero_preferred_provider', providerId);
    } catch {
      // Ignore storage access errors
    }
    setBusyProvider(providerId);
    setGenerating(true);
    setPickerError(null);
    setError(null);
    const res = await apiFetch<{
      session?: { id: string };
      activeSession?: ActiveSessionSummary;
      error?: string;
    }>('/api/access/sessions', {
      method: 'POST',
      body: JSON.stringify({
        planId,
        provider: providerId,
        replaceExisting,
      }),
    });
    setBusyProvider(null);
    setGenerating(false);

    if (res.ok) {
      setConflictPrompt(null);
      if (onNavigate) {
        onNavigate('verify');
      } else {
        onOpenGetAccess?.();
      }
      return;
    }

    if (res.status === 409 && res.data.activeSession) {
      setConflictPrompt({
        requestedPlanId: planId,
        requestedProvider: providerId,
        existing: res.data.activeSession,
      });
      return;
    }

    const msg = res.data.error || 'Unable to start verification.';
    setPickerError(msg);
    setError(msg);
    toast({ type: 'error', title: 'Verification Failed', description: msg });
  };

  const handleGenerateDirect = async (durationHours: number) => {
    setGenerating(true);
    setPickerError(null);
    setError(null);
    const res = await apiFetch<{ key?: NaeroLicenseKey; error?: string }>('/api/keys/generate', {
      method: 'POST',
      body: JSON.stringify({ durationHours }),
    });
    if (res.ok && res.data.key) {
      setKeys((prev) => [res.data.key!, ...prev]);
      toast({
        type: 'success',
        title: `${durationHours}h Access Key Issued`,
        description: res.data.key.keyValue,
      });
    } else {
      const msg = res.data.error || 'Failed to generate access key.';
      setPickerError(msg);
      setError(msg);
      toast({ type: 'error', title: 'Key Generation Failed', description: msg });
    }
    setGenerating(false);
  };

  const handleSelectDuration = (plan: AccessPlanDto) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSelectedPlanId(plan.id);
    setPickerError(null);
    window.setTimeout(() => {
      stepTwoRef.current?.scrollIntoView({
        behavior: shouldReduce ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }, 80);
  };

  const handleRevoke = async (item: NaeroLicenseKey) => {
    setRevokingId(item.id);
    const res = await apiFetch<{ revoked?: boolean; error?: string }>(`/api/keys/${item.id}/revoke`, {
      method: 'POST',
    });
    if (res.ok) {
      setKeys((prev) => prev.map((k) => (k.id === item.id ? { ...k, status: 'revoked' } : k)));
      toast({
        type: 'info',
        title: 'Key Revoked',
        description: `${item.keyValue} is no longer active.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Revoke Failed',
        description: res.data.error || 'Unable to revoke key.',
      });
    }
    setRevokingId(null);
  };

  const handleCopy = async (item: NaeroLicenseKey) => {
    try {
      await navigator.clipboard.writeText(item.keyValue);
      setCopiedId(item.id);
      toast({
        type: 'success',
        title: 'Key Copied',
        description: item.keyValue,
        dedupeKey: `copy-${item.id}`,
      });
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      toast({ type: 'error', title: 'Clipboard Error', description: 'Copy key manually.' });
    }
  };

  const displayedKeys = hideRevoked ? keys.filter((k) => k.status === 'active') : keys;
  const activeCount = keys.filter(
    (k) => k.status === 'active' && new Date(k.expiresAt).getTime() > Date.now()
  ).length;

  const durationSpring = shouldReduce
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 430, damping: 32, mass: 0.72 };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12 lg:py-16 overflow-x-clip">
      {/* Header */}
      <div className="text-center max-w-xl mx-auto mb-10">
        <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#666A73] mb-2.5">
          Naero Key System
        </p>
        <WordReveal
          as="h1"
          text="Get Your Access Key"
          className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-white [text-wrap:balance]"
        />
        <p className="pb-editorial-body mt-3 text-sm sm:text-[15px] text-[#92949A] leading-relaxed">
          {user
            ? `Signed in as ${user.username}. Pick a duration tier below to activate your session.`
            : 'Sign in with your Naero account to pick a key duration and manage your active keys.'}
        </p>
      </div>

      {/* Sign-In Gate */}
      {!user ? (
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
          className="pb-panel relative max-w-lg mx-auto rounded-2xl p-8 text-center overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#666A73]/45 to-transparent"
          />
          <div className="w-12 h-12 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center mx-auto mb-5">
            <Lock className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-semibold text-white">
            Account Sign-In Required
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-[#D8D8D5] max-w-sm mx-auto leading-relaxed">
            Every key is linked to your account to keep your active hours and Loader access synced.
          </p>

          <div className="mt-6 flex flex-col items-center gap-3">
            <Button variant="premium" size="lg" onClick={onOpenAuth} className="w-full sm:w-auto min-w-[210px]">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              <span>Sign In to Get Key</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
            <p className="text-[11px] font-mono text-[#666A73] tabular-nums">
              24h · 48h · 72h tiers available after sign-in
            </p>
          </div>
        </motion.div>
      ) : (
        <div className="space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-4 py-3 text-sm text-[#B51F32]"
            >
              {error}
            </div>
          )}

          {discordProfile && (
            <motion.div
              initial={shouldReduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl bg-[#141518]/95 border border-[#5865F2]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative w-14 h-14 rounded-2xl p-1 bg-[#24262B]/50 border border-[#24262B] shrink-0">
                  <img
                    src={discordProfile.avatarUrl || BRAND.logoSrc}
                    alt={discordProfile.displayName}
                    className="w-full h-full rounded-xl object-cover"
                  />
                  {discordProfile.inServer && (
                    <span
                      title="Verified in Discord Server"
                      className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#F2F1ED] border-2 border-[#24262B]"
                    />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-base font-semibold text-white truncate">
                      {discordProfile.displayName}
                    </p>
                    <span className="text-xs font-mono text-[#D8D8D5] truncate">
                      @{discordProfile.username}
                    </span>
                    {discordProfile.inServer && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#F2F1ED]/10 border border-[#B51F32]/30 text-[#F2F1ED]">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        <span>In Server</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {discordProfile.highestRole ? (
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-md border border-[#24262B] bg-[#24262B]/40 text-white"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: discordProfile.highestRole.colorHex }}
                        />
                        <span>{discordProfile.highestRole.name}</span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#D8D8D5]">Discord Member</span>
                    )}
                    {discordProfile.roles.slice(1, 5).map((r) => (
                      <span
                        key={r.id}
                        className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-[#141518] border border-[#24262B] text-[#F2F1ED]"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: r.colorHex }}
                        />
                        <span>{r.name}</span>
                      </span>
                    ))}
                    <span className="text-[10px] font-mono text-[#666A73] pl-1">
                      {discordKeys.length} Discord key{discordKeys.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>
              </div>

              <Button
                variant="secondary"
                size="sm"
                loading={syncingDiscord}
                loadingText="Syncing..."
                onClick={() => void handleSyncDiscordProfile()}
                className="shrink-0"
              >
                <DiscordLogo className="w-3.5 h-3.5 text-[#5865F2]" />
                <span>Sync from Bot</span>
              </Button>
            </motion.div>
          )}

          {anyProviderEnabled && activeSession && (() => {
            const sessionProv = providers.find((p) => p.id === activeSession.provider) ?? null;
            return (
              <motion.div
                initial={shouldReduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-[#141518]/95 border border-[#383B42] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3.5 text-xs min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#08090B] border border-[#24262B] flex items-center justify-center shrink-0">
                    {sessionProv ? (
                      <img
                        src={sessionProv.iconUrl}
                        alt={`${sessionProv.label} logo`}
                        className="w-6 h-6 object-contain select-none"
                        draggable={false}
                      />
                    ) : (
                      <KeyRound className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-white tabular-nums truncate">
                      {activeSession.planName}
                      {sessionProv ? ` · ${sessionProv.label}` : ''}
                    </p>
                    <p className="text-[#D8D8D5] tabular-nums">
                      {activeSession.completedCheckpoints}/{activeSession.requiredCheckpoints}{' '}
                      checkpoints complete · Resume right where you left off.
                    </p>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => (onNavigate ? onNavigate('verify') : onOpenGetAccess?.())}
                  className="shrink-0 w-full sm:w-auto"
                >
                  <span>{sessionProv ? `Resume ${sessionProv.label}` : 'Resume Verification'}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              </motion.div>
            );
          })()}

          {/* STEP 1 — CHOOSE KEY DURATION, THEN INLINE STEP 2 — CHOOSE PROVIDER */}
          <div className="pb-panel rounded-2xl p-4 sm:p-6 space-y-6">
            <section aria-labelledby="keys-step-1" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24262B] pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex h-6 w-6 items-center justify-center border border-[#B51F32] bg-[#B51F32]/15 font-mono text-[11px] font-semibold text-[#F2F1ED] shrink-0">
                    1
                  </span>
                  <h2
                    id="keys-step-1"
                    className="font-display text-base sm:text-lg font-semibold text-[#F2F1ED] tracking-tight"
                  >
                    Choose Key Duration
                  </h2>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                  {selectedPlan ? `${selectedPlan.durationHours}h selected` : 'Select a duration first'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch" role="list" aria-label="Key duration">
                {plans.map((plan, idx) => {
                  const selected = selectedPlanId === plan.id;
                  const checkpointLabel = `${plan.checkpointCount} ${plan.checkpointCount === 1 ? 'Checkpoint' : 'Checkpoints'}`;
                  const segmentCount = Math.max(1, Math.min(plan.checkpointCount, 8));
                  return (
                    <motion.button
                      key={plan.id}
                      type="button"
                      role="listitem"
                      aria-pressed={selected}
                      whileHover={shouldReduce ? undefined : { y: -3 }}
                      whileTap={shouldReduce ? undefined : { scale: 0.99 }}
                      transition={durationSpring}
                      onClick={() => handleSelectDuration(plan)}
                      className={cn(
                        'group relative text-left p-5 sm:p-6 flex flex-col justify-between h-full cursor-pointer select-none overflow-hidden border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
                        selected
                          ? 'border-[#B51F32] bg-[#1B1D21] text-white'
                          : 'bg-[#0D0E10] border-[#24262B] text-[#D8D8D5] hover:border-[#383B42] hover:bg-[#141518] hover:text-white'
                      )}
                    >
                      {selected && (
                        <motion.div
                          layoutId="keys-duration-beam"
                          transition={durationSpring}
                          className="pointer-events-none absolute top-0 inset-x-0 h-[2px] bg-[#B51F32]"
                        />
                      )}

                      <div className="relative z-10 flex flex-col justify-between flex-1 gap-5">
                        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#24262B]/80">
                          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] tabular-nums">
                            {String(idx + 1).padStart(2, '0')} · Key Tier
                          </span>
                          <div className="h-4 flex items-center">
                            <AnimatePresence mode="wait">
                              {selected ? (
                                <motion.span
                                  key="active-check"
                                  initial={shouldReduce ? false : { opacity: 0, scale: 0.85 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                                  transition={{ duration: 0.15, ease: NAERO_TOKENS.ease }}
                                  className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[#B51F32] whitespace-nowrap shrink-0"
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Selected</span>
                                </motion.span>
                              ) : (
                                <motion.span
                                  key="idle-select"
                                  initial={shouldReduce ? false : { opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.14 }}
                                  className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#666A73] group-hover:text-[#D8D8D5] transition-colors whitespace-nowrap shrink-0"
                                >
                                  Select
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>

                        <div className="flex items-baseline gap-2">
                          <span className="font-display text-4xl sm:text-[42px] font-semibold tracking-tight leading-none text-[#F2F1ED] tabular-nums">
                            {plan.durationHours}
                          </span>
                          <span className="text-sm font-medium text-[#92949A]">hours</span>
                        </div>

                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#F2F1ED] tabular-nums whitespace-nowrap">
                              {anyProviderEnabled ? checkpointLabel : 'Instant access'}
                            </span>
                            <span className="text-[11px] text-[#666A73] whitespace-nowrap">Account-bound</span>
                          </div>
                          {anyProviderEnabled && (
                            <div
                              className="grid gap-1.5"
                              style={{ gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))` }}
                              aria-hidden="true"
                            >
                              {Array.from({ length: segmentCount }).map((_, segIdx) => (
                                <span
                                  key={segIdx}
                                  className={cn(
                                    'h-1 transition-colors duration-200',
                                    selected ? 'bg-[#B51F32]' : 'bg-[#24262B] group-hover:bg-[#383B42]'
                                  )}
                                />
                              ))}
                            </div>
                          )}
                        </div>

                        <p className="text-xs text-[#92949A] leading-relaxed mt-auto">
                          {plan.description}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </section>

            {/* STEP 2 — CHOOSE PROVIDER (REVEALED INLINE AFTER DURATION SELECTION) */}
            <div ref={stepTwoRef}>
              <AnimatePresence mode="wait">
                {selectedPlan && (
                  <motion.section
                    key={`keys-providers-${selectedPlan.id}`}
                    aria-labelledby="keys-step-2"
                    initial={shouldReduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                    transition={{ duration: 0.26, ease: NAERO_TOKENS.ease }}
                    className="border border-[#24262B] bg-[#0D0E10] p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start sm:items-center justify-between gap-3 border-b border-[#24262B] pb-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="inline-flex h-6 w-6 items-center justify-center border border-[#B51F32] bg-[#B51F32] font-mono text-[11px] font-semibold text-[#F2F1ED] shrink-0">
                          2
                        </span>
                        <div className="min-w-0">
                          <h3
                            id="keys-step-2"
                            className="font-display text-base font-semibold text-[#F2F1ED] tracking-tight"
                          >
                            Choose Provider
                          </h3>
                          <p className="text-xs text-[#92949A] mt-0.5 tabular-nums">
                            Selected: <strong className="text-[#F2F1ED]">{selectedPlan.durationHours}-Hour Key</strong> · {selectedPlan.checkpointCount}{' '}
                            {selectedPlan.checkpointCount === 1 ? 'checkpoint' : 'checkpoints'}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73] shrink-0">
                        {enabledProviders.length} available
                      </span>
                    </div>

                    {pickerError && (
                      <div
                        role="alert"
                        className="border border-[#B51F32]/45 bg-[#B51F32]/12 px-4 py-3 text-xs text-[#F2F1ED]"
                      >
                        {pickerError}
                      </div>
                    )}

                    {enabledProviders.length === 0 ? (
                      <div className="border border-[#24262B] bg-[#141518] px-4 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#D8D8D5]">
                        <span>Verification providers are currently paused by an admin.</span>
                        <Button
                          type="button"
                          variant="premium"
                          size="sm"
                          loading={generating && !busyProvider}
                          loadingText="Generating..."
                          onClick={() => void handleGenerateDirect(selectedPlan.durationHours)}
                          className="shrink-0 w-full sm:w-auto"
                        >
                          <span>Get {selectedPlan.durationHours}h Key Directly</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {enabledProviders.map((prov) => {
                          const isBusy = busyProvider === prov.id;
                          const anyBusy = busyProvider !== null;
                          return (
                            <motion.button
                              key={prov.id}
                              type="button"
                              disabled={anyBusy}
                              whileHover={shouldReduce || anyBusy ? undefined : { y: -2 }}
                              whileTap={shouldReduce || anyBusy ? undefined : { scale: 0.985 }}
                              onClick={() => void handleStartVerification(selectedPlan.id, prov.id, false)}
                              className={cn(
                                'group relative flex flex-col justify-between gap-4 border p-4 text-left transition-colors duration-200 cursor-pointer',
                                'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
                                'disabled:cursor-not-allowed',
                                isBusy
                                  ? 'border-[#B51F32] bg-[#1B1D21]'
                                  : 'border-[#24262B] bg-[#141518] hover:border-[#B51F32] hover:bg-[#1B1D21]',
                                anyBusy && !isBusy && 'opacity-50'
                              )}
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="w-10 h-10 bg-[#08090B] border border-[#24262B] group-hover:border-[#383B42] flex items-center justify-center shrink-0 transition-colors">
                                  <img
                                    src={prov.iconUrl}
                                    alt={`${prov.label} logo`}
                                    className="w-6 h-6 object-contain select-none"
                                    draggable={false}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-[#F2F1ED] truncate">
                                    {prov.label}
                                  </p>
                                  <p className="text-[11px] text-[#92949A] leading-snug mt-0.5 line-clamp-2">
                                    {prov.description || 'Server-verified checkpoint redirect'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-2.5 border-t border-[#24262B]/80 text-[11px] font-mono uppercase tracking-[0.12em]">
                                <span
                                  className={cn(
                                    'transition-colors truncate',
                                    isBusy ? 'text-[#F2F1ED]' : 'text-[#92949A] group-hover:text-[#F2F1ED]'
                                  )}
                                >
                                  {isBusy ? 'Starting...' : `Continue with ${prov.label}`}
                                </span>
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B51F32] shrink-0" aria-hidden="true" />
                                ) : (
                                  <ArrowRight className="w-3.5 h-3.5 text-[#666A73] group-hover:text-[#B51F32] group-hover:translate-x-0.5 transition-all shrink-0" aria-hidden="true" />
                                )}
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    )}
                  </motion.section>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Your Keys List */}
          <div className="pb-panel rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-baseline gap-2.5">
                <h2 className="font-display text-base font-semibold text-white">Your Keys</h2>
                <span className="text-xs font-mono text-[#666A73] tabular-nums">
                  {activeCount} active
                </span>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#D8D8D5]">Active only</span>
                  <Switch
                    checked={hideRevoked}
                    onCheckedChange={setHideRevoked}
                    aria-label="Filter active keys only"
                  />
                </div>
                <Button variant="ghost" size="sm" onClick={() => void loadPortal()}>
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </Button>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              {loading ? (
                <div className="space-y-3">
                  <NaeroSkeleton variant="card" className="h-[88px] rounded-xl" />
                  <NaeroSkeleton variant="card" className="h-[88px] rounded-xl" />
                </div>
              ) : displayedKeys.length === 0 ? (
                <div className="py-10 px-4 text-center">
                  <KeyRound className="w-7 h-7 text-[#666A73] mx-auto mb-2.5" aria-hidden="true" />
                  <p className="text-sm font-medium text-white">No keys yet</p>
                  <p className="mt-1 text-xs text-[#666A73]">
                    Select a duration above to generate your first account-bound key.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <AnimatePresence initial={false}>
                    {displayedKeys.map((item) => {
                      const isExpired = new Date(item.expiresAt).getTime() <= Date.now();
                      const effectiveStatus =
                        item.status !== 'active' ? item.status : isExpired ? 'expired' : 'active';
                      return (
                        <motion.div
                          key={item.id}
                          layout={!shouldReduce}
                          initial={shouldReduce ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                          transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
                          className={cn(
                            'rounded-xl bg-[#08090B]/90 border px-4 py-3.5 transition-colors duration-200',
                            effectiveStatus === 'active'
                              ? 'border-[#24262B] hover:border-[#383B42]'
                              : 'border-[#24262B]/60 opacity-80'
                          )}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#D8D8D5] tabular-nums">
                                <span className="font-medium text-white">{item.tier}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={cn(
                                    'font-medium',
                                    effectiveStatus === 'active' ? 'text-[#F2F1ED]' : 'text-[#666A73]'
                                  )}
                                >
                                  {effectiveStatus === 'active'
                                    ? 'Active'
                                    : effectiveStatus === 'revoked'
                                      ? 'Revoked'
                                      : 'Expired'}
                                </span>
                                {effectiveStatus === 'active' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#92949A]">{formatExpiry(item.expiresAt)}</span>
                                  </>
                                )}
                              </div>

                              <code className="block font-mono text-sm font-medium text-[#F2F1ED] tracking-wide break-all select-all">
                                {item.keyValue}
                              </code>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 sm:pl-3">
                              <Button variant="secondary" size="sm" onClick={() => void handleCopy(item)}>
                                {copiedId === item.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </Button>

                              {effectiveStatus === 'active' && (
                                <Button
                                  variant="danger"
                                  size="sm"
                                  loading={revokingId === item.id}
                                  loadingText="Revoking"
                                  onClick={() => void handleRevoke(item)}
                                  aria-label={`Revoke key ${item.keyValue}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Revoke</span>
                                </Button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>

          {/* Claimed Discord Bot Keys */}
          {discordProfile && (
            <div className="rounded-2xl bg-[#141518]/90 border border-[#5865F2]/30 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <DiscordLogo className="w-4 h-4 text-[#5865F2]" />
                  <h2 className="font-display text-base font-semibold text-white">
                    Claimed Discord Keys
                  </h2>
                  <span className="text-xs font-mono text-[#666A73] tabular-nums">
                    {discordKeys.length} found
                  </span>
                </div>
                <span className="text-[11px] font-mono text-[#D8D8D5]">
                  ID: {discordProfile.discordId}
                </span>
              </div>

              <div className="p-4 sm:p-5">
                {discordKeys.length === 0 ? (
                  <div className="py-8 px-4 text-center">
                    <p className="text-sm font-medium text-white">No keys claimed in Discord yet</p>
                    <p className="mt-1 text-xs text-[#666A73]">
                      Claim a key inside <span className="font-mono text-[#D8D8D5]">#claim-a-key</span> with the bot and click Sync from Bot above.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {discordKeys.map((dk) => (
                      <div
                        key={`${dk.source}-${dk.keyValue}`}
                        className="rounded-xl bg-[#08090B]/90 border border-[#24262B] hover:border-[#383B42] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-200"
                      >
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#D8D8D5] tabular-nums">
                            <span className="font-medium text-white">{dk.tier}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                'font-medium',
                                dk.status === 'active' || dk.status === 'claimed'
                                  ? 'text-[#F2F1ED]'
                                  : 'text-[#666A73]'
                              )}
                            >
                              {dk.expiresAt ? formatExpiry(dk.expiresAt) : dk.status}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#92949A]">
                              {dk.source === 'discord_bot' ? 'Discord Bot' : 'Bot Bridge'}
                            </span>
                          </div>
                          <code className="block font-mono text-sm font-medium text-[#F2F1ED] tracking-wide break-all select-all">
                            {dk.keyValue}
                          </code>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            void navigator.clipboard.writeText(dk.keyValue).then(() => {
                              setCopiedId(`dc-${dk.keyValue}`);
                              toast({ type: 'success', title: 'Discord Key Copied', description: dk.keyValue });
                              setTimeout(() => setCopiedId(null), 1500);
                            });
                          }}
                        >
                          {copiedId === `dc-${dk.keyValue}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}



      {/* Conflict Prompt */}
      <Dialog
        open={Boolean(conflictPrompt)}
        onClose={() => setConflictPrompt(null)}
        title="Active Verification Session Found"
        subtitle="Cannot switch plans silently mid-session."
        maxWidthClass="max-w-md"
      >
        {conflictPrompt && (
          <div className="space-y-4 text-xs text-[#D8D8D5]">
            <p className="leading-relaxed">
              You currently have an active{' '}
              <strong className="text-white">{conflictPrompt.existing.planName}</strong> session (
              {conflictPrompt.existing.completedCheckpoints}/
              {conflictPrompt.existing.requiredCheckpoints} checkpoints completed).
            </p>
            <div className="flex flex-col sm:flex-row justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => (onNavigate ? onNavigate('verify') : onOpenGetAccess?.())}
              >
                Resume Existing
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={generating}
                onClick={() =>
                  void handleStartVerification(
                    conflictPrompt.requestedPlanId,
                    conflictPrompt.requestedProvider,
                    true
                  )
                }
              >
                Abandon &amp; Start New Plan
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
