import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type {
  AccessPlanDto,
  AppTab,
  NaeroUser,
  VerificationProvider,
  VerificationProviderSummary,
} from '../../types/naero';
import { WordReveal } from '../motion/MotionPrimitives';
import { DEFAULT_VERIFICATION_PROVIDERS } from '../keys/ProviderPickerModal';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Overlay';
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

interface GetAccessViewProps {
  user: NaeroUser | null;
  onOpenAuth: () => void;
  onNavigate: (tab: AppTab) => void;
}

export function GetAccessView({ user, onOpenAuth, onNavigate }: GetAccessViewProps) {
  const [plans, setPlans] = useState<AccessPlanDto[]>([]);
  const [providers, setProviders] = useState<VerificationProviderSummary[]>(
    DEFAULT_VERIFICATION_PROVIDERS
  );
  const [preferredProvider, setPreferredProvider] = useState<VerificationProvider | null>(() => {
    try {
      const saved = window.localStorage.getItem('naero_preferred_provider');
      if (saved === 'lootlabs' || saved === 'linkvertise' || saved === 'workink') return saved;
    } catch {
      // Ignore storage access errors
    }
    return null;
  });
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<VerificationProvider | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ActiveSessionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [startingPlanId, setStartingPlanId] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    requestedPlanId: string;
    requestedProvider: VerificationProvider;
    existing: ActiveSessionSummary;
  } | null>(null);
  const autoTriggeredRef = useRef(false);
  const stepTwoRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const readGetKeyIntent = useCallback(() => {
    const fallback = {
      provider: null as VerificationProvider | null,
      plan: '' as string,
      duration: null as number | null,
      auto: false,
      launch: false,
      hasExplicitParams: false,
    };
    try {
      const params = new URLSearchParams(window.location.search);
      const rawProv = (params.get('provider') || '').trim().toLowerCase();
      const rawPlan = (params.get('plan') || '').trim().toLowerCase();
      const rawDur = params.get('duration');
      const rawAuto = (params.get('auto') || '').trim().toLowerCase();
      const rawLaunch = (params.get('launch') || '').trim().toLowerCase();

      const hasExplicit = Boolean(rawProv || rawPlan || rawDur || rawAuto || rawLaunch);
      if (hasExplicit) {
        const provider: VerificationProvider | null =
          rawProv === 'lootlabs' || rawProv === 'linkvertise' || rawProv === 'workink'
            ? rawProv
            : rawProv === 'work.ink'
              ? 'workink'
              : null;
        const duration = rawDur && Number.isFinite(Number(rawDur)) ? Number(rawDur) : null;
        const intent = {
          provider,
          plan: rawPlan,
          duration,
          auto: rawAuto === '1' || rawAuto === 'true',
          launch: rawLaunch === '1' || rawLaunch === 'true',
          hasExplicitParams: true,
        };
        if (!user) {
          try {
            window.sessionStorage.setItem('naero_get_key_intent', JSON.stringify(intent));
          } catch {
            // ignore storage errors
          }
        }
        return intent;
      }

      if (user) {
        const stored = window.sessionStorage.getItem('naero_get_key_intent');
        if (stored) {
          const parsed = JSON.parse(stored) as {
            provider?: string | null;
            plan?: string;
            duration?: number | null;
            auto?: boolean;
            launch?: boolean;
          };
          const provider: VerificationProvider | null =
            parsed.provider === 'lootlabs' ||
            parsed.provider === 'linkvertise' ||
            parsed.provider === 'workink'
              ? parsed.provider
              : null;
          return {
            provider,
            plan: typeof parsed.plan === 'string' ? parsed.plan : '',
            duration: typeof parsed.duration === 'number' ? parsed.duration : null,
            auto: Boolean(parsed.auto),
            launch: Boolean(parsed.launch),
            hasExplicitParams: true,
          };
        }
      }
    } catch {
      // ignore URL/storage parsing errors
    }
    return fallback;
  }, [user]);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    const [res, defaultsRes] = await Promise.all([
      apiFetch<{
        plans?: AccessPlanDto[];
        providers?: VerificationProviderSummary[];
        activeSession?: ActiveSessionSummary | null;
      }>('/api/access/plans'),
      apiFetch<{
        defaults?: {
          preferredProvider?: VerificationProvider;
          preferredPlanId?: string;
          preferredPlanSlug?: string;
          preferredDurationHours?: number;
          autoStart?: boolean;
          autoLaunch?: boolean;
        };
      }>('/api/access/get-key-defaults'),
    ]);

    const loadedPlans = res.ok && Array.isArray(res.data.plans) ? res.data.plans : [];
    const loadedProviders =
      res.ok && Array.isArray(res.data.providers)
        ? res.data.providers
        : DEFAULT_VERIFICATION_PROVIDERS;

    if (res.ok && res.data.plans) {
      setPlans(loadedPlans);
      if (Array.isArray(res.data.providers)) {
        setProviders(loadedProviders);
      }
      if (user && res.data.activeSession) {
        setActiveSession(res.data.activeSession);
        setSelectedPlanId((curr) => curr ?? res.data.activeSession?.planId ?? null);
      } else {
        setActiveSession(null);
      }
    }

    const intent = readGetKeyIntent();
    const defaults = defaultsRes.ok ? defaultsRes.data.defaults : undefined;
    const enabledList = loadedProviders.filter((p) => p.enabled);

    const targetProvId =
      intent.provider ??
      (defaults?.preferredProvider &&
      (defaults.preferredProvider === 'lootlabs' ||
        defaults.preferredProvider === 'linkvertise' ||
        defaults.preferredProvider === 'workink')
        ? defaults.preferredProvider
        : null);
    const matchedProvider =
      (targetProvId ? enabledList.find((p) => p.id === targetProvId) : null) ?? null;

    const matchedPlan =
      (intent.plan
        ? loadedPlans.find(
            (p) => p.id.toLowerCase() === intent.plan || p.slug.toLowerCase() === intent.plan
          )
        : null) ??
      (intent.duration
        ? loadedPlans.find((p) => p.durationHours === Math.round(intent.duration!))
        : null) ??
      (defaults?.preferredPlanId
        ? loadedPlans.find((p) => p.id === defaults.preferredPlanId)
        : null) ??
      (defaults?.preferredPlanSlug
        ? loadedPlans.find((p) => p.slug.toLowerCase() === defaults.preferredPlanSlug!.toLowerCase())
        : null) ??
      (defaults?.preferredDurationHours
        ? loadedPlans.find((p) => p.durationHours === defaults.preferredDurationHours)
        : null) ??
      null;

    if (matchedPlan) {
      setSelectedPlanId((curr) => curr ?? matchedPlan.id);
    }

    setLoading(false);

    if (
      user &&
      intent.hasExplicitParams &&
      intent.auto &&
      !autoTriggeredRef.current &&
      matchedPlan
    ) {
      const chosenProv = matchedProvider ?? enabledList[0] ?? null;
      if (!chosenProv) {
        setProviderError('Verification providers are currently paused. Please try again shortly.');
        return;
      }
      autoTriggeredRef.current = true;
      try {
        window.sessionStorage.removeItem('naero_get_key_intent');
      } catch {
        // ignore storage errors
      }
      const existing = res.ok ? res.data.activeSession : null;
      if (
        existing &&
        (existing.planId !== matchedPlan.id ||
          (existing.provider && existing.provider !== chosenProv.id))
      ) {
        setConflictPrompt({
          requestedPlanId: matchedPlan.id,
          requestedProvider: chosenProv.id,
          existing,
        });
        return;
      }
      setBusyProvider(chosenProv.id);
      setStartingPlanId(matchedPlan.id);
      setProviderError(null);
      const sessionRes = await apiFetch<{
        session?: { id: string; status?: string };
        activeSession?: ActiveSessionSummary;
        error?: string;
      }>('/api/access/sessions', {
        method: 'POST',
        body: JSON.stringify({ planId: matchedPlan.id, provider: chosenProv.id, replaceExisting: false }),
      });
      setBusyProvider(null);
      setStartingPlanId(null);

      if (sessionRes.ok) {
        if (intent.launch && sessionRes.data.session?.status !== 'completed') {
          const cpRes = await apiFetch<{ redirectUrl?: string }>(
            '/api/access/sessions/checkpoints/1/start',
            { method: 'POST' }
          );
          if (cpRes.ok && cpRes.data.redirectUrl) {
            try {
              const dest = new URL(cpRes.data.redirectUrl);
              if (dest.protocol === 'https:' || dest.protocol === 'http:') {
                window.location.assign(dest.toString());
                return;
              }
            } catch {
              // Fall back to /verify if redirect URL cannot be parsed
            }
          }
        }
        onNavigate('verify');
        return;
      }

      if (sessionRes.status === 409 && sessionRes.data.activeSession) {
        setConflictPrompt({
          requestedPlanId: matchedPlan.id,
          requestedProvider: chosenProv.id,
          existing: sessionRes.data.activeSession,
        });
        return;
      }

      setProviderError(sessionRes.data.error || 'Please try again.');
    }
  }, [user, onNavigate, readGetKeyIntent]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const enabledProviders = useMemo(
    () => providers.filter((p) => p.enabled),
    [providers]
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? null,
    [plans, selectedPlanId]
  );

  const handleSelectDuration = (plan: AccessPlanDto) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSelectedPlanId(plan.id);
    setProviderError(null);
    window.setTimeout(() => {
      stepTwoRef.current?.scrollIntoView({
        behavior: shouldReduce ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }, 80);
  };

  const handleStartPlan = async (
    planId: string,
    providerId: VerificationProvider,
    replaceExisting = false
  ) => {
    if (!user) {
      onOpenAuth();
      return;
    }

    setPreferredProvider(providerId);
    try {
      window.localStorage.setItem('naero_preferred_provider', providerId);
    } catch {
      // Ignore storage access errors
    }

    setSelectedPlanId(planId);
    setBusyProvider(providerId);
    setStartingPlanId(planId);
    setProviderError(null);
    const res = await apiFetch<{
      session?: { id: string };
      activeSession?: ActiveSessionSummary;
      error?: string;
    }>('/api/access/sessions', {
      method: 'POST',
      body: JSON.stringify({ planId, provider: providerId, replaceExisting }),
    });
    setBusyProvider(null);
    setStartingPlanId(null);

    if (res.ok) {
      setConflictPrompt(null);
      onNavigate('verify');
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

    const msg = res.data.error || 'Please try again.';
    setProviderError(msg);
    toast({
      type: 'error',
      title: 'Unable to Start Verification',
      description: msg,
    });
  };

  const durationSpring = shouldReduce
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 430, damping: 32, mass: 0.72 };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12 lg:py-16 overflow-x-clip">
      <div className="text-center max-w-lg mx-auto mb-10">
        <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#666A73] mb-2.5">
          Checkpoint Verification
        </p>
        <WordReveal
          as="h1"
          text="Get Access Key"
          className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-white [text-wrap:balance]"
        />
        <p className="pb-editorial-body mt-2.5 text-sm text-[#92949A] leading-relaxed">
          {user
            ? 'Choose your key duration first, then select an available verification provider below.'
            : 'Sign in with your Naero account, complete verification, and claim your key.'}
        </p>
      </div>

      {!user ? (
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
          className="pb-panel relative max-w-lg mx-auto rounded-2xl p-6 sm:p-8 text-center overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#666A73]/45 to-transparent"
          />
          <div className="w-12 h-12 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center mx-auto mb-5">
            <Lock className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-semibold text-white">
            Sign In Required
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-[#D8D8D5] max-w-sm mx-auto leading-relaxed">
            Verification sessions and issued license keys are bound directly to your signed-in
            account.
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <Button variant="premium" size="lg" onClick={onOpenAuth} className="w-full sm:w-auto min-w-[210px]">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              <span>Sign In to Get Access</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
            <p className="text-[11px] font-mono text-[#666A73] tabular-nums">
              24h · 48h · 72h verified durations
            </p>
          </div>
        </motion.div>
      ) : (
        <div className="space-y-8">
          {activeSession && (() => {
            const sessionProv =
              providers.find((p) => p.id === activeSession.provider) ??
              providers.find((p) => p.id === preferredProvider) ??
              null;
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
                      <Timer className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-white tabular-nums truncate">
                      {activeSession.completedCheckpoints >= activeSession.requiredCheckpoints
                        ? `Verified: ${activeSession.planName}${sessionProv ? ` · ${sessionProv.label}` : ''}`
                        : `Active: ${activeSession.planName}${sessionProv ? ` · ${sessionProv.label}` : ''} (${activeSession.completedCheckpoints}/${activeSession.requiredCheckpoints})`}
                    </p>
                    <p className="text-[#D8D8D5]">
                      {activeSession.completedCheckpoints >= activeSession.requiredCheckpoints
                        ? 'Verification complete. View your verified status or claim your key.'
                        : 'Server timer running. Resume your redirect verification.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('verify')}>
                    <span>
                      {activeSession.completedCheckpoints >= activeSession.requiredCheckpoints
                        ? 'View Verified Status'
                        : sessionProv
                          ? `Resume ${sessionProv.label}`
                          : 'Resume Verification'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                  {activeSession.completedCheckpoints >= activeSession.requiredCheckpoints && (
                    <Button variant="premium" size="sm" onClick={() => onNavigate('claim')}>
                      <span>Claim Key</span>
                    </Button>
                  )}
                </div>
              </motion.div>
            );
          })()}

          {/* STEP 1 — CHOOSE KEY DURATION */}
          <section aria-labelledby="get-key-step-1" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24262B] pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-6 w-6 items-center justify-center border border-[#B51F32] bg-[#B51F32]/15 font-mono text-[11px] font-semibold text-[#F2F1ED] shrink-0">
                  1
                </span>
                <h2
                  id="get-key-step-1"
                  className="font-display text-base sm:text-lg font-semibold text-[#F2F1ED] tracking-tight"
                >
                  Choose Key Duration
                </h2>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                {selectedPlan ? `${selectedPlan.durationHours}h selected` : 'Select a tier'}
              </span>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
                {[0, 1, 2].map((i) => (
                  <NaeroSkeleton key={i} variant="card" className="h-[244px] rounded-[2px]" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
                {plans.map((plan, idx) => {
                  const selected = selectedPlanId === plan.id;
                  const checkpointLabel = `${plan.checkpointCount} ${plan.checkpointCount === 1 ? 'Checkpoint' : 'Checkpoints'}`;
                  const segmentCount = Math.max(1, Math.min(plan.checkpointCount, 8));
                  return (
                    <motion.button
                      key={plan.id}
                      type="button"
                      aria-pressed={selected}
                      initial={shouldReduce ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.24, delay: idx * 0.04, ease: NAERO_TOKENS.ease }}
                      whileHover={shouldReduce ? undefined : { y: -3 }}
                      whileTap={shouldReduce ? undefined : { scale: 0.99 }}
                      onClick={() => handleSelectDuration(plan)}
                      className={cn(
                        'group relative p-5 sm:p-6 flex flex-col justify-between h-full text-left cursor-pointer overflow-hidden border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
                        selected
                          ? 'border-[#B51F32] bg-[#141518] text-white'
                          : 'bg-[#0D0E10] border-[#24262B] hover:border-[#383B42] hover:bg-[#141518]'
                      )}
                    >
                      {selected && (
                        <motion.div
                          layoutId="access-duration-beam"
                          transition={durationSpring}
                          className="pointer-events-none absolute top-0 inset-x-0 h-[2px] bg-[#B51F32]"
                        />
                      )}

                      <div className="relative z-10 flex flex-col flex-1 w-full">
                        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#24262B]/80">
                          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] tabular-nums">
                            {String(idx + 1).padStart(2, '0')} · Key
                          </span>
                          <AnimatePresence mode="wait">
                            {selected ? (
                              <motion.span
                                key="selected"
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
                                key="idle"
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

                        <div className="pt-5 flex items-baseline gap-2">
                          <span className="font-display text-4xl sm:text-[42px] font-semibold tracking-tight leading-none text-[#F2F1ED] tabular-nums">
                            {plan.durationHours}
                          </span>
                          <span className="text-sm font-medium text-[#92949A]">hours</span>
                        </div>

                        <div className="mt-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#F2F1ED] tabular-nums">
                              <Layers className="w-3.5 h-3.5 text-[#92949A] shrink-0" aria-hidden="true" />
                              <span>{checkpointLabel}</span>
                            </span>
                            <span className="text-[11px] text-[#666A73] whitespace-nowrap">Account-bound</span>
                          </div>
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
                        </div>

                        <p className="mt-4 text-xs text-[#92949A] leading-relaxed">
                          {plan.description}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </section>

          {/* STEP 2 — CHOOSE PROVIDER (REVEALED AFTER DURATION SELECTION) */}
          <div ref={stepTwoRef}>
            <AnimatePresence mode="wait">
              {selectedPlan && (
                <motion.section
                  key={`providers-${selectedPlan.id}`}
                  aria-labelledby="get-key-step-2"
                  initial={shouldReduce ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
                  className="border border-[#24262B] bg-[#141518] p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start sm:items-center justify-between gap-3 border-b border-[#24262B] pb-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex h-6 w-6 items-center justify-center border border-[#B51F32] bg-[#B51F32] font-mono text-[11px] font-semibold text-[#F2F1ED] shrink-0">
                        2
                      </span>
                      <div className="min-w-0">
                        <h2
                          id="get-key-step-2"
                          className="font-display text-base sm:text-lg font-semibold text-[#F2F1ED] tracking-tight"
                        >
                          Choose Provider
                        </h2>
                        <p className="text-xs text-[#92949A] mt-0.5 tabular-nums">
                          Selected: <strong className="text-[#F2F1ED]">{selectedPlan.name}</strong> ({selectedPlan.durationHours}h) · {selectedPlan.checkpointCount}{' '}
                          {selectedPlan.checkpointCount === 1 ? 'checkpoint' : 'checkpoints'}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73] shrink-0">
                      {enabledProviders.length} available
                    </span>
                  </div>

                  {providerError && (
                    <div
                      role="alert"
                      className="border border-[#B51F32]/45 bg-[#B51F32]/12 px-4 py-3 text-xs text-[#F2F1ED] flex items-start gap-2.5"
                    >
                      <AlertCircle className="w-4 h-4 text-[#B51F32] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{providerError}</span>
                    </div>
                  )}

                  {enabledProviders.length === 0 ? (
                    <div className="border border-[#24262B] bg-[#0D0E10] px-5 py-6 text-center space-y-1.5">
                      <p className="text-sm font-medium text-[#F2F1ED]">
                        Verification providers are currently paused
                      </p>
                      <p className="text-xs text-[#92949A]">
                        No checkpoint providers are enabled right now. Please check back shortly.
                      </p>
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
                            onClick={() => void handleStartPlan(selectedPlan.id, prov.id, false)}
                            className={cn(
                              'group relative flex flex-col justify-between gap-4 border p-4 text-left transition-colors duration-200 cursor-pointer',
                              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
                              'disabled:cursor-not-allowed',
                              isBusy
                                ? 'border-[#B51F32] bg-[#1B1D21]'
                                : 'border-[#24262B] bg-[#0D0E10] hover:border-[#B51F32] hover:bg-[#1B1D21]',
                              anyBusy && !isBusy && 'opacity-50'
                            )}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="w-10 h-10 bg-[#141518] border border-[#24262B] group-hover:border-[#383B42] flex items-center justify-center shrink-0 transition-colors">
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
                                  'transition-colors',
                                  isBusy
                                    ? 'text-[#F2F1ED]'
                                    : 'text-[#92949A] group-hover:text-[#F2F1ED]'
                                )}
                              >
                                {isBusy ? 'Starting...' : `Continue with ${prov.label}`}
                              </span>
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B51F32] shrink-0" />
                              ) : (
                                <ArrowRight className="w-3.5 h-3.5 text-[#666A73] group-hover:text-[#B51F32] group-hover:translate-x-0.5 transition-all shrink-0" />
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

          <div className="flex items-center justify-center gap-2 text-[11px] text-[#666A73] text-center">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Server-verified checkpoints with anti-bypass session protection.</span>
          </div>
        </div>
      )}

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
              <Button variant="secondary" size="sm" onClick={() => onNavigate('verify')}>
                Resume Existing
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={Boolean(startingPlanId)}
                onClick={() =>
                  void handleStartPlan(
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
