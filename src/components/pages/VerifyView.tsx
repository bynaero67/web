import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type {
  AppTab,
  VerificationCheckpointDto,
  VerificationSessionDto,
} from '../../types/naero';
import { Button } from '../ui/Button';
import { ProgressBar } from '../ui/Controls';
import { useToast } from '../ui/Toast';

interface VerifyViewProps {
  onNavigate: (tab: AppTab) => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VerifyView({ onNavigate }: VerifyViewProps) {
  const [session, setSession] = useState<VerificationSessionDto | null>(null);
  const [checkpoints, setCheckpoints] = useState<VerificationCheckpointDto[]>([]);
  const [lootlabsEnabled, setLootlabsEnabled] = useState(false);
  const [dynamicLinkReady, setDynamicLinkReady] = useState(false);
  const [providerLabel, setProviderLabel] = useState('');
  const [providerIconUrl, setProviderIconUrl] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [loading, setLoading] = useState(true);
  const [launchingIdx, setLaunchingIdx] = useState<number | null>(null);
  const [lastRedirectUrl, setLastRedirectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returnBanner, setReturnBanner] = useState<{
    kind: 'verified' | 'error';
    title: string;
    description: string;
  } | null>(null);
  const lastSyncAtRef = useRef<number>(Date.now());
  const baseElapsedRef = useRef<number>(0);
  const baseRemainingRef = useRef<number>(0);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const fetchSessionState = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const res = await apiFetch<{
      lootlabsEnabled?: boolean;
      dynamicLinkReady?: boolean;
      providerLabel?: string;
      providerIconUrl?: string;
      session?: VerificationSessionDto;
      checkpoints?: VerificationCheckpointDto[];
      elapsedSeconds?: number;
      remainingSeconds?: number;
      error?: string;
    }>('/api/access/sessions/current');

    if (res.ok && res.data.session) {
      setSession(res.data.session);
      setCheckpoints(res.data.checkpoints ?? []);
      setLootlabsEnabled(Boolean(res.data.lootlabsEnabled));
      setDynamicLinkReady(Boolean(res.data.dynamicLinkReady));
      if (res.data.providerLabel) setProviderLabel(res.data.providerLabel);
      if (res.data.providerIconUrl) setProviderIconUrl(res.data.providerIconUrl);
      const elapsed = res.data.elapsedSeconds ?? 0;
      const remaining = res.data.remainingSeconds ?? 0;
      baseElapsedRef.current = elapsed;
      baseRemainingRef.current = remaining;
      lastSyncAtRef.current = Date.now();
      setElapsedSeconds(elapsed);
      setRemainingSeconds(remaining);
      setError(null);
    } else {
      setSession(null);
      setCheckpoints([]);
      setError(res.data.error || 'No active verification session found.');
    }
    if (!silent) setLoading(false);
  }, []);

  const returnVerifiedRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ab = params.get('ab')?.trim();
    const verifiedFlag = params.get('verified');
    const doneFlag = params.get('done');
    const abError = params.get('ab_error')?.trim();
    const cpParam = Number(params.get('cp'));
    const clickId = params.get('click_id')?.trim() || undefined;

    const runInit = async () => {
      if (abError && !returnVerifiedRef.current) {
        returnVerifiedRef.current = true;
        window.history.replaceState(null, '', window.location.pathname);
        setReturnBanner({
          kind: 'error',
          title: 'Verification Not Accepted',
          description: abError,
        });
        toast({
          type: 'warning',
          title: 'Anti-Bypass Verification Rejected',
          description: abError,
        });
      } else if (verifiedFlag === '1' && !returnVerifiedRef.current) {
        returnVerifiedRef.current = true;
        window.history.replaceState(null, '', window.location.pathname);
        const isAllDone = doneFlag === '1';
        const title = isAllDone
          ? 'Verification Complete'
          : Number.isInteger(cpParam) && cpParam >= 1
            ? `Checkpoint ${cpParam} Verified`
            : 'Checkpoint Verified';
        const description = isAllDone
          ? 'All checkpoints passed server-side anti-bypass verification. You can now claim your access key.'
          : 'Server-side anti-bypass redirect confirmed. Continue with the next checkpoint.';
        setReturnBanner({
          kind: 'verified',
          title,
          description,
        });
        toast({
          type: 'success',
          title,
          description,
        });
      } else if (ab && Number.isInteger(cpParam) && cpParam >= 1 && !returnVerifiedRef.current) {
        returnVerifiedRef.current = true;
        window.history.replaceState(null, '', window.location.pathname);
        const verifyRes = await apiFetch<{
          ok?: boolean;
          alreadyCompleted?: boolean;
          message?: string;
          error?: string;
          allCompleted?: boolean;
        }>(`/api/access/sessions/checkpoints/${cpParam}/verify-return`, {
          method: 'POST',
          body: JSON.stringify({ ab, clickId }),
        });

        if (verifyRes.ok && !verifyRes.data.alreadyCompleted) {
          const title = verifyRes.data.allCompleted
            ? 'Verification Complete'
            : `Checkpoint ${cpParam} Verified`;
          const description =
            verifyRes.data.message || 'Server-side anti-bypass verification passed.';
          setReturnBanner({
            kind: 'verified',
            title,
            description,
          });
          toast({
            type: 'success',
            title,
            description,
          });
        } else if (!verifyRes.ok) {
          const description =
            verifyRes.data.message ||
            verifyRes.data.error ||
            'Unable to verify checkpoint return token.';
          setReturnBanner({
            kind: 'error',
            title: 'Return Verification Rejected',
            description,
          });
          toast({
            type: 'warning',
            title: 'Return Verification Rejected',
            description,
          });
        }
      }
      await fetchSessionState(false);
    };

    void runInit();

    const onFocus = () => {
      void fetchSessionState(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchSessionState, toast]);

  // Poll backend for S2S postback completions while active
  useEffect(() => {
    if (!session || session.status !== 'active') return;
    const poll = setInterval(() => {
      void fetchSessionState(true);
    }, 5000);
    return () => clearInterval(poll);
  }, [session, fetchSessionState]);

  // Display tick anchored strictly to server-provided startedAt / elapsedSeconds
  useEffect(() => {
    if (!session || (session.status !== 'active' && session.status !== 'completed')) return;
    const tick = setInterval(() => {
      const delta = Math.floor((Date.now() - lastSyncAtRef.current) / 1000);
      setElapsedSeconds(baseElapsedRef.current + delta);
      setRemainingSeconds(Math.max(0, baseRemainingRef.current - delta));
    }, 1000);
    return () => clearInterval(tick);
  }, [session]);

  const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
    lootlabs: 'LootLabs',
    linkvertise: 'Linkvertise',
    workink: 'Work.ink',
  };
  const resolvedProviderLabel =
    providerLabel ||
    (session?.provider
      ? PROVIDER_DISPLAY_NAMES[session.provider.toLowerCase()] || session.provider
      : '') ||
    'Provider';

  const currentCheckpoint = checkpoints.find(
    (c) => c.status === 'available' || c.status === 'in_progress'
  );

  const handleContinueCheckpoint = async (index: number) => {
    const targetCp = checkpoints.find((c) => c.index === index);
    if (!lootlabsEnabled) {
      const description = `${resolvedProviderLabel} verification is currently paused in Admin → Access Flow → ${resolvedProviderLabel}.`;
      setReturnBanner({
        kind: 'error',
        title: `${resolvedProviderLabel} Verification Paused`,
        description,
      });
      toast({
        type: 'warning',
        title: `${resolvedProviderLabel} Verification Paused`,
        description,
      });
      return;
    }

    if (targetCp && !targetCp.configured && !dynamicLinkReady) {
      const description = `Checkpoint ${index} has no ${resolvedProviderLabel} credentials or link configured yet. Configure it in Admin → Access Flow → ${resolvedProviderLabel}.`;
      setReturnBanner({
        kind: 'error',
        title: `Checkpoint ${index} Not Configured`,
        description,
      });
      toast({
        type: 'warning',
        title: `Checkpoint ${index} Not Configured`,
        description,
      });
      return;
    }

    setLaunchingIdx(index);
    setLastRedirectUrl(null);
    setReturnBanner((prev) => (prev?.kind === 'error' ? null : prev));
    try {
      const res = await apiFetch<{
        redirectUrl?: string;
        dynamicGenerated?: boolean;
        linkMode?: 'lootlabs_api' | 'url_encryptor' | 'static_fallback';
        warning?: string | null;
        error?: string;
      }>(`/api/access/sessions/checkpoints/${index}/start`, { method: 'POST' });

      if (res.ok && res.data.redirectUrl) {
        setLastRedirectUrl(res.data.redirectUrl);
        if (res.data.warning && res.data.linkMode === 'static_fallback') {
          toast({
            type: 'warning',
            title: 'Using Fallback Checkpoint Link',
            description: res.data.warning,
          });
        }
        await fetchSessionState(true);
        window.location.assign(res.data.redirectUrl);
        return;
      }

      const description =
        res.data.error || `Unable to launch ${resolvedProviderLabel} redirect destination.`;
      setReturnBanner({
        kind: 'error',
        title: 'Checkpoint Unavailable',
        description,
      });
      toast({
        type: 'warning',
        title: 'Checkpoint Unavailable',
        description,
      });
    } catch {
      const description = `Network error while opening your ${resolvedProviderLabel} link. Please try again.`;
      setReturnBanner({
        kind: 'error',
        title: 'Could Not Reach Server',
        description,
      });
      toast({
        type: 'error',
        title: 'Could Not Reach Server',
        description,
      });
    } finally {
      setLaunchingIdx(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-10rem)] flex items-center justify-center px-4">
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] px-6 py-5 text-xs text-[#D8D8D5]">
          Checking your server verification status...
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-[calc(100vh-10rem)] flex items-center justify-center px-4 py-12">
        <div className="pb-panel w-full max-w-md rounded-2xl p-7 text-center space-y-5">
          {returnBanner?.kind === 'error' ? (
            <div className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-4 py-3 text-left flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#B51F32] shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-[#B51F32]">{returnBanner.title}</p>
                <p className="text-[11px] text-[#B51F32]/90 leading-relaxed">
                  {returnBanner.description}
                </p>
              </div>
            </div>
          ) : (
            <AlertCircle className="w-8 h-8 text-[#D8D8D5] mx-auto" />
          )}

          <div className="space-y-2">
            <h1 className="font-display text-lg font-semibold text-white">
              Not Verified Yet
            </h1>
            <p className="text-xs text-[#D8D8D5] leading-relaxed">
              {error ||
                'Pick a key duration and choose your preferred provider on Get Access. Once completed, return here to confirm your status and claim your key.'}
            </p>
          </div>

          <Button variant="premium" size="md" onClick={() => onNavigate('get-access')}>
            <span>Choose Key &amp; Provider</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    );
  }

  const progressPct =
    session.requiredCheckpoints > 0
      ? Math.round((session.completedCheckpoints / session.requiredCheckpoints) * 100)
      : 0;
  const isCompleted = session.status === 'completed';
  const isClaimed = session.status === 'claimed';
  const isExpired = session.status === 'expired';

  const flowSteps = [
    ...checkpoints.map((cp) => ({
      key: `cp-${cp.index}`,
      label: `CP ${cp.index}`,
      done: cp.status === 'completed',
      active: cp.status === 'available' || cp.status === 'in_progress',
    })),
    {
      key: 'claim',
      label: 'Claim Key',
      done: isClaimed,
      active: isCompleted,
    },
  ];

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-12 lg:py-16 overflow-x-clip">
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
        className="pb-panel rounded-2xl p-4 sm:p-7 space-y-6"
      >
        {/* Top Meta Bar with Prominent Selected Provider */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#24262B] pb-5">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#08090B] border border-[#24262B] flex items-center justify-center shrink-0">
              {providerIconUrl ? (
                <img
                  src={providerIconUrl}
                  alt={`${resolvedProviderLabel} logo`}
                  className="w-7 h-7 object-contain shrink-0 select-none"
                  draggable={false}
                />
              ) : (
                <ExternalLink className="w-5 h-5 text-[#92949A]" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#D8D8D5] mb-0.5">
                <span className="font-medium text-white">{resolvedProviderLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {isClaimed
                    ? 'Verified & Claimed'
                    : isCompleted
                      ? 'Verification Complete'
                      : isExpired
                        ? 'Session Expired'
                        : 'Selected Provider'}
                </span>
              </div>
              <h1 className="font-display text-xl font-bold text-white truncate">
                {session.planName} Access
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isClaimed && !isCompleted && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('keys')}
              >
                <span>Switch Provider</span>
              </Button>
            )}
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-3 py-1.5 text-right">
              <span className="block text-[10px] text-[#666A73]">Elapsed</span>
              <span className="font-mono text-xs font-semibold text-white tabular-nums flex items-center gap-1.5">
                <Clock className="w-3 h-3 text-[#D8D8D5]" aria-hidden="true" />
                {formatClock(elapsedSeconds)}
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void fetchSessionState(false)}
              aria-label="Refresh verification status"
            >
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Dedicated Verified / Error Status Banner */}
        {returnBanner && (
          <div
            role="status"
            className={cn(
              'rounded-xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
              returnBanner.kind === 'verified'
                ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30'
                : 'bg-[#B51F32]/12 border-[#B51F32]/35'
            )}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {returnBanner.kind === 'verified' ? (
                <CheckCircle2 className="w-4 h-4 text-[#F2F1ED] shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-[#B51F32] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p
                  className={cn(
                    'text-xs font-semibold',
                    returnBanner.kind === 'verified' ? 'text-[#F2F1ED]' : 'text-[#B51F32]'
                  )}
                >
                  {returnBanner.title}
                </p>
                <p
                  className={cn(
                    'text-[11px] leading-relaxed mt-0.5',
                    returnBanner.kind === 'verified' ? 'text-[#F2F1ED]/85' : 'text-[#B51F32]/85'
                  )}
                >
                  {returnBanner.description}
                </p>
              </div>
            </div>
            {returnBanner.kind === 'error' && currentCheckpoint && (
              <Button
                variant="secondary"
                size="sm"
                loading={launchingIdx === currentCheckpoint.index}
                onClick={() => void handleContinueCheckpoint(currentCheckpoint.index)}
                className="shrink-0"
              >
                <span>Open {resolvedProviderLabel}</span>
                <ExternalLink className="w-3 h-3" />
              </Button>
            )}
          </div>
        )}

        {/* Clear inline notice if selected provider is paused or missing credentials */}
        {!session.canClaim && (!lootlabsEnabled || (currentCheckpoint && !currentCheckpoint.configured && !dynamicLinkReady)) && !returnBanner && (
          <div className="rounded-xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 px-4 py-3 flex items-start gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 text-[#92949A] shrink-0 mt-0.5" />
            <p className="text-[#92949A]/90 leading-relaxed">
              {!lootlabsEnabled
                ? `${resolvedProviderLabel} verification is paused right now. Turn it on in Admin → Access Flow → ${resolvedProviderLabel} or switch providers.`
                : `No ${resolvedProviderLabel} credentials or checkpoint URL are configured yet. Configure ${resolvedProviderLabel} in Admin → Access Flow → ${resolvedProviderLabel}.`}
            </p>
          </div>
        )}

        {/* Direct fallback link when redirecting inside an embedded frame */}
        {lastRedirectUrl && (
          <div className="rounded-xl bg-[#141518] border border-[#24262B] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[#F2F1ED]">
              {resolvedProviderLabel} link ready. If redirect didn&apos;t start automatically:
            </span>
            <a
              href={lastRedirectUrl}
              target="_top"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-white underline underline-offset-4 hover:text-[#F2F1ED]"
            >
              <span>Open {resolvedProviderLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* Prominent Completion Hero when all checkpoints are verified */}
        {session.canClaim && (
          <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F2F1ED]/20 border border-[#B51F32]/30 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5 text-[#F2F1ED]" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {isClaimed ? 'Verified & Key Claimed' : 'Verification Complete'}
                </h2>
                <p className="text-xs text-[#F2F1ED]/85 leading-relaxed mt-0.5">
                  {isClaimed
                    ? `Your ${resolvedProviderLabel} verification passed and your license key has been issued.`
                    : `All ${session.requiredCheckpoints} ${resolvedProviderLabel} checkpoints passed server-side anti-bypass verification.`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isClaimed ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('keys')}>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Key Portal</span>
                  </Button>
                  <Button variant="premium" size="sm" onClick={() => onNavigate('claim')}>
                    <span>View Key</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </>
              ) : (
                <Button variant="premium" size="md" onClick={() => onNavigate('claim')}>
                  <span>Claim Access Key</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Step-by-Step Checkpoints Flow Strip */}
        <div
          className={cn(
            'grid gap-2',
            flowSteps.length <= 3
              ? 'grid-cols-3'
              : flowSteps.length === 4
                ? 'grid-cols-2 sm:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3'
          )}
        >
          {flowSteps.map((step, i) => {
            const isCheckpointStep = step.key.startsWith('cp-');
            const cpIndex = isCheckpointStep ? Number(step.key.slice(3)) : null;
            const clickable =
              (isCheckpointStep && step.active && cpIndex !== null) ||
              (step.key === 'claim' && isCompleted);

            if (clickable) {
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => {
                    if (step.key === 'claim') onNavigate('claim');
                    else if (cpIndex !== null) void handleContinueCheckpoint(cpIndex);
                  }}
                  className={cn(
                    'rounded-lg border px-2.5 py-2 flex items-center gap-2 text-[11px] cursor-pointer transition-colors hover:border-[#383B42] text-left',
                    step.done
                      ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                      : 'bg-[#141518] border-[#383B42] text-white'
                  )}
                >
                  <span
                    className={cn(
                      'w-4 h-4 rounded-full text-[10px] font-mono flex items-center justify-center shrink-0',
                      step.done
                        ? 'bg-[#F2F1ED]/25 text-[#F2F1ED]'
                        : 'bg-[#D8D8D5] text-[#08090B] font-semibold'
                    )}
                  >
                    {step.done ? '✓' : i + 1}
                  </span>
                  <span className="truncate font-medium">{step.label}</span>
                </button>
              );
            }

            return (
              <div
                key={step.key}
                className={cn(
                  'rounded-lg border px-2.5 py-2 flex items-center gap-2 text-[11px]',
                  step.done
                    ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                    : step.active
                      ? 'bg-[#141518] border-[#383B42] text-white'
                      : 'bg-[#08090B] border-[#24262B] text-[#666A73]'
                )}
              >
                <span
                  className={cn(
                    'w-4 h-4 rounded-full text-[10px] font-mono flex items-center justify-center shrink-0',
                    step.done
                      ? 'bg-[#F2F1ED]/25 text-[#F2F1ED]'
                      : step.active
                        ? 'bg-[#D8D8D5] text-[#08090B] font-semibold'
                        : 'bg-[#141518] text-[#666A73]'
                  )}
                >
                  {step.done ? '✓' : i + 1}
                </span>
                <span className="truncate font-medium">{step.label}</span>
              </div>
            );
          })}
        </div>

        {/* Overall Progress Bar */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            <span className="font-medium text-[#F2F1ED]">
              {session.completedCheckpoints} of {session.requiredCheckpoints} checkpoints verified
            </span>
            <span className="font-mono text-[#D8D8D5] tabular-nums">
              {progressPct}% · Window expires in {formatClock(remainingSeconds)}
            </span>
          </div>
          <ProgressBar value={progressPct} />
        </div>

        {/* Sequential Checkpoints List */}
        <div className="space-y-2.5">
          {checkpoints.map((cp) => {
            const cpCompleted = cp.status === 'completed';
            const cpCurrent = cp.status === 'available' || cp.status === 'in_progress';
            const cpLocked = cp.status === 'locked';

            return (
              <div
                key={cp.index}
                className={cn(
                  'rounded-xl border px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors',
                  cpCompleted
                    ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30'
                    : cpCurrent
                      ? 'bg-[#141518] border-[#383B42]'
                      : 'bg-[#08090B] border-[#24262B] opacity-70'
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={cn(
                      'w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 font-mono text-xs',
                      cpCompleted
                        ? 'bg-[#F2F1ED]/20 border-[#B51F32]/30 text-[#F2F1ED]'
                        : cpCurrent
                          ? 'bg-[#D8D8D5] text-[#08090B] border-[#383B42] font-semibold'
                          : 'bg-[#141518] border-[#24262B] text-[#666A73]'
                    )}
                  >
                    {cpCompleted ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : cpLocked ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      cp.index
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      Checkpoint {cp.index}
                      {cp.title && cp.title !== `Checkpoint ${cp.index}` ? ` — ${cp.title}` : ''}
                    </p>
                    <p className="text-[11px] text-[#D8D8D5]">
                      {cpCompleted
                        ? cp.dynamicGenerated
                          ? `Verified via ${resolvedProviderLabel}`
                          : 'Verified via server check'
                        : cpCurrent
                          ? !lootlabsEnabled
                            ? `${resolvedProviderLabel} verification paused by admin`
                            : !cp.configured
                              ? `Awaiting ${resolvedProviderLabel} credentials or checkpoint URL in Admin`
                              : cp.status === 'in_progress'
                                ? cp.dynamicGenerated
                                  ? `${resolvedProviderLabel} link open — finish tasks or reopen link`
                                  : `Waiting for ${resolvedProviderLabel} redirect completion`
                                : dynamicLinkReady
                                  ? `Ready to open ${resolvedProviderLabel}`
                                  : `Ready to open ${resolvedProviderLabel} checkpoint`
                          : 'Complete previous checkpoint first'}
                    </p>
                  </div>
                </div>

                {cpCompleted ? (
                  <span className="text-[11px] font-medium text-[#F2F1ED] shrink-0">
                    Verified
                  </span>
                ) : cpCurrent ? (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={launchingIdx === cp.index}
                    loadingText={`Opening ${resolvedProviderLabel}...`}
                    onClick={() => void handleContinueCheckpoint(cp.index)}
                    className="shrink-0 w-full sm:w-auto"
                  >
                    <span>Open {resolvedProviderLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </Button>
                ) : (
                  <span className="text-[11px] text-[#666A73] shrink-0">Locked</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Ad disclaimer notice shown before starting a checkpoint */}
        {!isCompleted && !isClaimed && !isExpired && (
          <div
            role="note"
            className="rounded-xl border border-[#B51F32] bg-transparent px-4 py-3 text-xs font-medium text-[#B51F32] leading-relaxed"
          >
            We do not make or create any of these ads all ads are made by the provider.
          </div>
        )}

        {/* Footer Action */}
        <div className="pt-2 border-t border-[#24262B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isCompleted ? (
            <>
              <span className="text-xs text-[#F2F1ED] font-medium">
                Confirmed by server anti-bypass redirect.
              </span>
              <Button variant="premium" size="md" onClick={() => onNavigate('claim')}>
                <span>Claim Access Key</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </>
          ) : isClaimed ? (
            <>
              <span className="text-xs text-[#F2F1ED] font-medium">
                Key already issued for this verified session.
              </span>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('get-access')}>
                <span>Start Another Session</span>
              </Button>
            </>
          ) : isExpired ? (
            <>
              <span className="text-xs text-[#B51F32]">
                Session expired before {resolvedProviderLabel} verification finished.
              </span>
              <Button variant="primary" size="md" onClick={() => onNavigate('get-access')}>
                <span>Start New Session</span>
              </Button>
            </>
          ) : (
            <>
              <span className="text-[11px] text-[#666A73]">
                After finishing {resolvedProviderLabel} tasks, you&apos;ll redirect back to this page automatically to confirm verification.
              </span>
              {currentCheckpoint && (
                <Button
                  variant="premium"
                  size="md"
                  loading={launchingIdx === currentCheckpoint.index}
                  loadingText={`Opening ${resolvedProviderLabel}...`}
                  onClick={() => void handleContinueCheckpoint(currentCheckpoint.index)}
                  className="shrink-0 w-full sm:w-auto"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    Open {resolvedProviderLabel} · CP {currentCheckpoint.index}
                  </span>
                </Button>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
