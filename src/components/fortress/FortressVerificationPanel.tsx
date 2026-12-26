import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type {
  AccessPlanDto,
  CheckpointLinkDto,
  LootlabsSettingsDto,
} from '../../types/naero';
import { NaeroDropdown } from '../dropdowns';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

interface MonitorSession {
  id: string;
  planName: string;
  durationHours: number;
  requiredCheckpoints: number;
  completedCheckpoints: number;
  status: string;
  startedAt: string;
  expiresAt: string;
}

interface MonitorEvent {
  id: number;
  sessionId: string | null;
  checkpointIndex: number | null;
  eventType: string;
  sourceIp: string | null;
  valid: boolean;
  reason: string | null;
  createdAt: string;
}

export function FortressVerificationMonitorPanel() {
  const [sessions, setSessions] = useState<MonitorSession[]>([]);
  const [events, setEvents] = useState<MonitorEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{ sessions?: MonitorSession[]; events?: MonitorEvent[] }>(
      '/api/fortress/verification'
    );
    if (res.ok) {
      setSessions(res.data.sessions ?? []);
      setEvents(res.data.events ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Verification Monitor</h2>
          <p className="text-xs text-[#666A73] mt-0.5">
            Live verification sessions, server-tracked timers, and incoming S2S postback events.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadData()}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#24262B] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">Verification Sessions</h3>
            <span className="text-[11px] font-mono text-[#666A73]">{sessions.length} recent</span>
          </div>
          <div className="divide-y divide-[#24262B]/70 max-h-[460px] overflow-y-auto">
            {sessions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#666A73]">
                No verification sessions recorded yet.
              </div>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-white">{s.planName}</span>
                      <span className="font-mono text-[11px] text-[#666A73]">{s.id.slice(0, 8)}</span>
                    </div>
                    <p className="text-[11px] text-[#D8D8D5] mt-0.5 tabular-nums">
                      Started {new Date(s.startedAt).toLocaleString()} · {s.completedCheckpoints}/
                      {s.requiredCheckpoints} checkpoints
                    </p>
                  </div>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded border text-[11px] capitalize',
                      s.status === 'claimed' || s.status === 'completed'
                        ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                        : s.status === 'active'
                          ? 'bg-[#A8ABB2]/10 border-[#A8ABB2]/30 text-[#A8ABB2]'
                          : 'bg-[#141518] border-[#24262B] text-[#D8D8D5]'
                    )}
                  >
                    {s.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#24262B] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">Postback Event Stream</h3>
            <Activity className="w-3.5 h-3.5 text-[#666A73]" />
          </div>
          <div className="divide-y divide-[#24262B]/70 max-h-[460px] overflow-y-auto">
            {events.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#666A73]">
                No provider postback events received yet.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="px-5 py-3 text-xs flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    {ev.valid ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#F2F1ED] mt-0.5 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[#B51F32] mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="font-mono text-white">{ev.eventType}</p>
                      <p className="text-[11px] text-[#666A73]">
                        {ev.reason || 'ok'}
                        {ev.checkpointIndex ? ` · CP ${ev.checkpointIndex}` : ''}
                        {ev.sourceIp ? ` · ${ev.sourceIp}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-[#666A73] shrink-0">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function FortressCheckpointsPanel() {
  const [plans, setPlans] = useState<AccessPlanDto[]>([]);
  const [links, setLinks] = useState<CheckpointLinkDto[]>([]);
  const [savingLinks, setSavingLinks] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    void Promise.all([
      apiFetch<{ plans?: AccessPlanDto[] }>('/api/fortress/plans'),
      apiFetch<{ settings?: LootlabsSettingsDto }>('/api/fortress/lootlabs'),
    ]).then(([plansRes, llRes]) => {
      if (plansRes.ok && plansRes.data.plans) setPlans(plansRes.data.plans);
      if (llRes.ok && llRes.data.settings) setLinks(llRes.data.settings.checkpointLinks);
    });
  }, []);

  const handleSaveLinks = async (e: FormEvent) => {
    e.preventDefault();
    setSavingLinks(true);
    const res = await apiFetch<{ settings?: LootlabsSettingsDto; error?: string }>(
      '/api/fortress/lootlabs',
      {
        method: 'PUT',
        body: JSON.stringify({ checkpointLinks: links }),
      }
    );
    if (res.ok && res.data.settings) {
      setLinks(res.data.settings.checkpointLinks);
      toast({
        type: 'success',
        title: 'Checkpoint Links Saved',
        description: 'Each checkpoint URL was validated against the redirect allowlist.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Invalid Checkpoint URL',
        description: res.data.error || 'Verify domain is allowlisted and uses HTTPS.',
      });
    }
    setSavingLinks(false);
  };

  const handleUpdatePlan = async (plan: AccessPlanDto) => {
    setSavingPlanId(plan.id);
    const res = await apiFetch<{ plan?: AccessPlanDto; error?: string }>(
      `/api/fortress/plans/${plan.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          name: plan.name,
          durationHours: plan.durationHours,
          checkpointCount: plan.checkpointCount,
          description: plan.description,
          enabled: plan.enabled,
        }),
      }
    );
    if (res.ok) {
      toast({ type: 'success', title: 'Access Plan Updated', description: plan.name });
    } else {
      toast({ type: 'error', title: 'Plan Update Failed', description: res.data.error });
    }
    setSavingPlanId(null);
  };

  return (
    <div className="space-y-6">
      {/* Checkpoint URL Slots */}
      <form
        onSubmit={(e) => void handleSaveLinks(e)}
        className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              LootLabs Checkpoint URLs
            </h2>
            <p className="text-xs text-[#666A73] mt-0.5">
              Optional static fallback links per checkpoint slot. When Fresh Per-User Links is active in the LootLabs tab, a unique link is generated automatically per user.
            </p>
          </div>
          <Button type="submit" variant="primary" size="sm" loading={savingLinks}>
            <Save className="w-3.5 h-3.5" />
            <span>Save Checkpoint Links</span>
          </Button>
        </div>

        <div className="space-y-3">
          {links.map((item, idx) => (
            <div
              key={item.index}
              className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
              <div className="md:col-span-3">
                <Input
                  label={`Slot ${item.index} Label`}
                  value={item.label}
                  onChange={(e) => {
                    const next = [...links];
                    next[idx] = { ...item, label: e.target.value };
                    setLinks(next);
                  }}
                />
              </div>
              <div className="md:col-span-7">
                <Input
                  label="Existing LootLabs Destination URL"
                  type="url"
                  value={item.url}
                  placeholder="https://loot-link.com/s?..."
                  onChange={(e) => {
                    const next = [...links];
                    next[idx] = { ...item, url: e.target.value, enabled: Boolean(e.target.value.trim()) };
                    setLinks(next);
                  }}
                  className="font-mono text-xs"
                />
              </div>
              <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2 pt-4 md:pt-5">
                <span className="text-xs text-[#D8D8D5]">Active</span>
                <Switch
                  checked={item.enabled}
                  onCheckedChange={(checked) => {
                    const next = [...links];
                    next[idx] = { ...item, enabled: checked };
                    setLinks(next);
                  }}
                  aria-label={`Toggle checkpoint ${item.index}`}
                />
              </div>
            </div>
          ))}
        </div>
      </form>

      {/* Access Plan Durations & Checkpoint Requirements */}
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold text-white">Access Plan Rules</h3>
          <p className="text-xs text-[#666A73] mt-0.5">
            Configure key duration and required checkpoint counts shown on /get-access.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((plan, idx) => (
            <div key={plan.id} className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-[#666A73]">{plan.id}</span>
                <Switch
                  checked={plan.enabled}
                  onCheckedChange={(enabled) => {
                    const next = [...plans];
                    next[idx] = { ...plan, enabled };
                    setPlans(next);
                  }}
                />
              </div>
              <Input
                label="Display Name"
                value={plan.name}
                onChange={(e) => {
                  const next = [...plans];
                  next[idx] = { ...plan, name: e.target.value };
                  setPlans(next);
                }}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <Input
                  label="Hours"
                  type="number"
                  min={1}
                  value={String(plan.durationHours)}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...plan, durationHours: Number(e.target.value) || 24 };
                    setPlans(next);
                  }}
                />
                <Input
                  label="Checkpoints"
                  type="number"
                  min={1}
                  max={5}
                  value={String(plan.checkpointCount)}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...plan, checkpointCount: Number(e.target.value) || 2 };
                    setPlans(next);
                  }}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                loading={savingPlanId === plan.id}
                onClick={() => void handleUpdatePlan(plan)}
              >
                Save Plan
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface TestLinkResult {
  ok: boolean;
  mode: 'lootlabs_api' | 'url_encryptor' | 'preview_only';
  generatedLootUrl: string | null;
  encryptedBaseLootUrl?: string | null;
  antiBypassRedirectEndpoint?: string;
  destinationRedirectUrl: string;
  antiBypassVerified: boolean;
  hasAntiBypassToken: boolean;
  paramsUsed?: {
    title: string;
    tierId: number;
    numberOfTasks: number;
    theme: number;
    thumbnail: string | null;
  };
  apiError: string | null;
  latencyMs: number;
}

const TIER_LABELS: Record<number, string> = {
  1: 'Trending & Recommended',
  2: 'Gaming Offers',
  3: 'Profit Maximization',
  4: 'Max Profit & Software',
};

const THEME_LABELS: Record<number, string> = {
  1: 'Classic',
  2: 'Sims',
  3: 'Minecraft',
  4: 'GTA',
  5: 'Space',
};

export function FortressLootlabsAndSettingsPanel({ mode }: { mode: 'lootlabs' | 'settings' }) {
  const [settings, setSettings] = useState<LootlabsSettingsDto | null>(null);
  const [apiTokenInput, setApiTokenInput] = useState('');
  const [postbackSecretInput, setPostbackSecretInput] = useState('');
  const [antiBypassTokenInput, setAntiBypassTokenInput] = useState('');
  const [customLinkTitle, setCustomLinkTitle] = useState('Naero Access');
  const [customBaseLootUrl, setCustomBaseLootUrl] = useState('');
  const [domainsText, setDomainsText] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [revealedAntiBypassToken, setRevealedAntiBypassToken] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingLink, setTestingLink] = useState(false);
  const [testResult, setTestResult] = useState<TestLinkResult | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedAntiBypass, setCopiedAntiBypass] = useState(false);
  const [copiedRedirectUrl, setCopiedRedirectUrl] = useState(false);
  const [copiedGoUrl, setCopiedGoUrl] = useState(false);
  const [copiedLootUrl, setCopiedLootUrl] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    void apiFetch<{ settings?: LootlabsSettingsDto }>('/api/fortress/lootlabs').then((res) => {
      if (res.ok && res.data.settings) {
        setSettings(res.data.settings);
        setDomainsText(res.data.settings.allowedRedirectDomains.join(', '));
      }
    });
  }, []);

  const liveOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://naero.cyou';
  const antiBypassRedirectUrl =
    settings?.antiBypassRedirectEndpoint || `${liveOrigin}/api/access/lootlabs/redirect`;
  const launchFreshRedirectUrl = antiBypassRedirectUrl.replace(
    /\/api\/access\/lootlabs\/redirect$/i,
    '/api/access/lootlabs/go'
  );

  const handleSave = async (
    e: FormEvent,
    options?: { rotateSecret?: boolean; rotateAntiBypass?: boolean }
  ) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    const allowedDomains = domainsText
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);

    const res = await apiFetch<{
      settings?: LootlabsSettingsDto;
      newPostbackSecret?: string;
      newAntiBypassToken?: string;
      error?: string;
    }>('/api/fortress/lootlabs', {
      method: 'PUT',
      body: JSON.stringify({
        enabled: settings.enabled,
        apiToken: apiTokenInput.trim() || undefined,
        postbackSecret: postbackSecretInput.trim() || undefined,
        antiBypassToken: antiBypassTokenInput.trim() || undefined,
        rotatePostbackSecret: Boolean(options?.rotateSecret),
        rotateAntiBypassToken: Boolean(options?.rotateAntiBypass),
        antiBypassEnabled: settings.antiBypassEnabled,
        dynamicLinkEnabled: settings.dynamicLinkEnabled,
        dynamicTierId: settings.dynamicTierId,
        dynamicTaskCount: settings.dynamicTaskCount,
        dynamicTheme: settings.dynamicTheme,
        dynamicThumbnail: settings.dynamicThumbnail?.trim() || '',
        publicVerificationUrl: settings.publicVerificationUrl,
        returnUrl: settings.returnUrl,
        postbackUrl: settings.postbackUrl,
        claimUrl: settings.claimUrl,
        loaderUrl: settings.loaderUrl,
        sessionTtlMinutes: settings.sessionTtlMinutes,
        allowedRedirectDomains: allowedDomains,
      }),
    });

    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      setApiTokenInput('');
      setPostbackSecretInput('');
      setAntiBypassTokenInput('');
      if (res.data.newPostbackSecret) {
        setRevealedSecret(res.data.newPostbackSecret);
      }
      if (res.data.newAntiBypassToken) {
        setRevealedAntiBypassToken(res.data.newAntiBypassToken);
      }
      toast({
        type: 'success',
        title: options?.rotateSecret
          ? 'Postback Secret Rotated'
          : options?.rotateAntiBypass
            ? 'Anti-Bypass Token Generated'
            : 'Configuration Saved',
        description: 'Redirect URL, anti-bypass token, tasks, theme, and ad category saved.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data.error || 'Check URL format and domain allowlist.',
      });
    }
    setSaving(false);
  };

  const handleTestFreshLink = async () => {
    if (!settings) return;
    setTestingLink(true);
    const res = await apiFetch<TestLinkResult & { error?: string }>(
      '/api/fortress/lootlabs/generate-link',
      {
        method: 'POST',
        body: JSON.stringify({
          title: customLinkTitle.trim() || 'Naero Access',
          tierId: settings.dynamicTierId,
          numberOfTasks: settings.dynamicTaskCount,
          theme: settings.dynamicTheme,
          thumbnail: settings.dynamicThumbnail?.trim() || undefined,
          baseLootUrl: customBaseLootUrl.trim() || undefined,
        }),
      }
    );
    setTestingLink(false);
    if (res.ok && res.data.destinationRedirectUrl) {
      setTestResult(res.data);
      toast({
        type: res.data.generatedLootUrl || res.data.encryptedBaseLootUrl ? 'success' : 'info',
        title: res.data.generatedLootUrl
          ? 'Fresh LootLabs Link Created'
          : res.data.encryptedBaseLootUrl
            ? 'Anti-Bypass Encrypted Redirect Ready'
            : 'Signed Redirect Preview Ready',
        description: res.data.generatedLootUrl
          ? `${res.data.paramsUsed?.numberOfTasks ?? settings.dynamicTaskCount} tasks · ${THEME_LABELS[res.data.paramsUsed?.theme ?? settings.dynamicTheme] || 'Custom'} theme · ${res.data.latencyMs}ms.`
          : res.data.apiError || 'Signed server-side anti-bypass redirect endpoint verified.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Link Generation Failed',
        description: res.data.error || 'Unable to generate fresh LootLabs link.',
      });
    }
  };

  if (!settings) {
    return <div className="text-xs text-[#666A73] py-8">Loading configuration...</div>;
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {mode === 'lootlabs' && (
              <img
                src="/assets/providers/lootlabs.png"
                alt="LootLabs logo"
                className="w-10 h-10 object-contain shrink-0 select-none"
                draggable={false}
              />
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-white">
                {mode === 'lootlabs'
                  ? 'LootLabs Integration, Anti-Bypass Redirect & Fresh Links'
                  : 'Redirect, Return & Security Settings'}
              </h2>
              <p className="text-xs text-[#666A73] mt-0.5">
                {mode === 'lootlabs'
                  ? 'Configure your API token, customize ad category, tasks, and theme, and use the server-side redirect URL for anti-bypass verification.'
                  : 'Configure validated public URLs, anti-bypass session expiration, and allowed redirect domains.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-[#F2F1ED]">
              Integration {settings.enabled ? 'Enabled' : 'Paused'}
            </span>
            <Switch
              checked={settings.enabled}
              onCheckedChange={(enabled) => setSettings({ ...settings, enabled })}
            />
          </div>
        </div>

        {mode === 'lootlabs' ? (
          <>
            {(!settings.enabled || !settings.hasApiToken) && (
              <div className="rounded-xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 px-4 py-3 text-xs text-[#92949A] leading-relaxed">
                {!settings.enabled && !settings.hasApiToken
                  ? 'LootLabs verification is paused and no API token is saved yet. Paste your LootLabs API token below, turn "Integration Paused" ON, and click Save Settings to activate checkpoint links on /verify.'
                  : !settings.enabled
                    ? 'LootLabs verification is currently paused. Toggle the switch in the top-right ON and click Save Settings so users can open checkpoint links on /verify.'
                    : 'Paste your LootLabs API token below and click Save Settings to automatically generate fresh LootLabs links for every checkpoint.'}
              </div>
            )}

            {/* Live Anti-Bypass Redirect Endpoints (REAL 302 REDIRECTS) */}
            <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/30 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    <span>Anti-Bypass Redirect Endpoints (Server 302)</span>
                  </p>
                  <p className="text-[11px] text-[#D8D8D5] mt-0.5">
                    Real server-side redirects — not static links. Returning users are verified by HMAC signature &amp; single-use nonce before redirecting to <code className="text-[#F2F1ED]">/verify</code> or <code className="text-[#F2F1ED]">/claim</code>.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSettings({ ...settings, returnUrl: antiBypassRedirectUrl });
                    toast({
                      type: 'success',
                      title: 'Return URL Updated',
                      description: 'Set to the live Anti-Bypass Redirect endpoint. Click Save Settings to persist.',
                    });
                  }}
                >
                  <span>Use as Return URL</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-[#F2F1ED] font-semibold block">
                      Anti-Bypass Callback Redirect (Destination locked inside LootLabs)
                    </span>
                    <code className="font-mono text-xs text-white break-all select-all">
                      {antiBypassRedirectUrl}
                    </code>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(antiBypassRedirectUrl);
                      setCopiedRedirectUrl(true);
                      setTimeout(() => setCopiedRedirectUrl(false), 1500);
                    }}
                  >
                    {copiedRedirectUrl ? (
                      <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedRedirectUrl ? 'Copied' : 'Copy Redirect'}</span>
                  </Button>
                </div>

                <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-[#D8D8D5] font-semibold block">
                      Fresh LootLabs Launch Redirect (Mints a fresh link per click &amp; 302 redirects)
                    </span>
                    <code className="font-mono text-xs text-[#F2F1ED] break-all select-all">
                      {launchFreshRedirectUrl}
                    </code>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(launchFreshRedirectUrl);
                      setCopiedGoUrl(true);
                      setTimeout(() => setCopiedGoUrl(false), 1500);
                    }}
                  >
                    {copiedGoUrl ? (
                      <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedGoUrl ? 'Copied' : 'Copy Launch URL'}</span>
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label={
                  settings.hasApiToken
                    ? 'LootLabs API Token (Configured — leave blank to keep)'
                    : 'LootLabs API Token'
                }
                type="password"
                value={apiTokenInput}
                onChange={(e) => setApiTokenInput(e.target.value)}
                placeholder="Paste LootLabs API token..."
              />
              <Input
                label={
                  settings.hasPostbackSecret
                    ? `Postback Secret (${settings.postbackSecretPreview || 'Configured'})`
                    : 'Postback Secret Token (Auto-generated if left blank)'
                }
                type="password"
                value={postbackSecretInput}
                onChange={(e) => setPostbackSecretInput(e.target.value)}
                placeholder="Leave blank or click Generate Random Secret..."
              />
            </div>

            {/* Ad Category / Tasks / Theme + Fresh Link Generator */}
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    <span>Fresh Link Customizer (Tasks, Theme &amp; Ad Category)</span>
                  </p>
                  <p className="text-[11px] text-[#666A73] mt-0.5">
                    Every user gets a newly created LootLabs Content Locker link using these exact settings pointing to your Anti-Bypass Redirect endpoint.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-[#D8D8D5]">Fresh Link Per User</span>
                  <Switch
                    checked={settings.dynamicLinkEnabled}
                    onCheckedChange={(dynamicLinkEnabled) =>
                      setSettings({ ...settings, dynamicLinkEnabled })
                    }
                    aria-label="Create fresh link per user"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <NaeroDropdown
                  label="Ad Category (Tier)"
                  value={String(settings.dynamicTierId)}
                  onChange={(v) => setSettings({ ...settings, dynamicTierId: Number(v) || 1 })}
                  options={[
                    { value: '1', label: '1 · Trending & Recommended' },
                    { value: '2', label: '2 · Gaming Offers' },
                    { value: '3', label: '3 · Profit Maximization' },
                    { value: '4', label: '4 · Max Profit & Software' },
                  ]}
                />

                <NaeroDropdown
                  label="Number of Tasks (1–5)"
                  value={String(settings.dynamicTaskCount)}
                  onChange={(v) => setSettings({ ...settings, dynamicTaskCount: Number(v) || 3 })}
                  options={[1, 2, 3, 4, 5].map((n) => ({
                    value: String(n),
                    label: `${n} ${n === 1 ? 'Task' : 'Tasks'}`,
                  }))}
                />

                <NaeroDropdown
                  label="Locker Theme"
                  value={String(settings.dynamicTheme)}
                  onChange={(v) => setSettings({ ...settings, dynamicTheme: Number(v) || 1 })}
                  options={[
                    { value: '1', label: '1 · Classic' },
                    { value: '2', label: '2 · Sims' },
                    { value: '3', label: '3 · Minecraft' },
                    { value: '4', label: '4 · GTA' },
                    { value: '5', label: '5 · Space' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label="Anti-Bypass Return Redirect URL"
                  type="url"
                  value={settings.returnUrl}
                  onChange={(e) => setSettings({ ...settings, returnUrl: e.target.value })}
                  placeholder={antiBypassRedirectUrl}
                  leftIcon={<Link2 className="w-3.5 h-3.5" />}
                  className="font-mono text-xs"
                />
                <Input
                  label="Locker Thumbnail URL (Optional HTTPS)"
                  type="url"
                  value={settings.dynamicThumbnail || ''}
                  onChange={(e) => setSettings({ ...settings, dynamicThumbnail: e.target.value })}
                  placeholder="https://example.com/naero-thumb.png"
                  className="font-mono text-xs"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-[#24262B]">
                <Input
                  label="On-Demand Link Title (Max 30 chars)"
                  type="text"
                  maxLength={30}
                  value={customLinkTitle}
                  onChange={(e) => setCustomLinkTitle(e.target.value)}
                  placeholder="Naero Access"
                />
                <Input
                  label="Optional Base LootLabs URL (for url_encryptor anti-bypass)"
                  type="url"
                  value={customBaseLootUrl}
                  onChange={(e) => setCustomBaseLootUrl(e.target.value)}
                  placeholder="https://loot-link.com/s?yourcode"
                  className="font-mono text-xs"
                />
              </div>
            </div>

            {/* Anti-Bypass Token Box */}
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    <span>Anti-Bypass Token</span>
                  </p>
                  <p className="text-[11px] text-[#666A73] mt-0.5">
                    Signs each user&apos;s fresh Redirect URL with a single-use account-bound token so skipped or shared links cannot claim a key.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-[#D8D8D5]">Enforce Anti-Bypass</span>
                  <Switch
                    checked={settings.antiBypassEnabled}
                    onCheckedChange={(antiBypassEnabled) =>
                      setSettings({ ...settings, antiBypassEnabled })
                    }
                    aria-label="Enforce anti-bypass token"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <Input
                    label={
                      settings.hasAntiBypassToken
                        ? `Anti-Bypass Token (${settings.antiBypassTokenPreview || 'Configured — leave blank to keep'})`
                        : 'Anti-Bypass Token (Custom or Generated)'
                    }
                    type="password"
                    value={antiBypassTokenInput}
                    onChange={(e) => setAntiBypassTokenInput(e.target.value)}
                    placeholder="Enter your custom anti-bypass token or click Generate Token..."
                    className="font-mono text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={saving}
                    onClick={(e) => void handleSave(e, { rotateAntiBypass: true })}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{settings.hasAntiBypassToken ? 'Rotate Token' : 'Generate Token'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={testingLink}
                    onClick={() => void handleTestFreshLink()}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Generate Fresh Link</span>
                  </Button>
                </div>
              </div>
            </div>

            {revealedAntiBypassToken && (
              <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs min-w-0">
                  <p className="font-semibold text-[#F2F1ED]">
                    New Anti-Bypass Token Saved (Shown Once)
                  </p>
                  <code className="font-mono text-white block mt-1 break-all select-all">
                    {revealedAntiBypassToken}
                  </code>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(revealedAntiBypassToken);
                    setCopiedAntiBypass(true);
                    setTimeout(() => setCopiedAntiBypass(false), 1500);
                  }}
                >
                  {copiedAntiBypass ? (
                    <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedAntiBypass ? 'Copied Token' : 'Copy Token'}</span>
                </Button>
              </div>
            )}

            {testResult && (
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    {testResult.generatedLootUrl || testResult.encryptedBaseLootUrl ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#F2F1ED]" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#A8ABB2]" />
                    )}
                    <span>
                      {testResult.generatedLootUrl
                        ? `Live LootLabs Fresh Link Created (${testResult.latencyMs}ms)`
                        : testResult.encryptedBaseLootUrl
                          ? 'Encrypted Anti-Bypass LootLabs Link Created'
                          : 'Per-User Anti-Bypass Redirect Preview'}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded border text-[11px]',
                      testResult.antiBypassVerified
                        ? 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                        : 'bg-[#B51F32]/12 border-[#B51F32]/35 text-[#B51F32]'
                    )}
                  >
                    {testResult.antiBypassVerified ? 'Anti-Bypass Verified' : 'Check Signing'}
                  </span>
                </div>

                {testResult.paramsUsed && (
                  <p className="text-[11px] text-[#D8D8D5]">
                    Params: <span className="text-white">{testResult.paramsUsed.numberOfTasks} tasks</span>
                    {' · '}
                    <span className="text-white">
                      {THEME_LABELS[testResult.paramsUsed.theme] || `Theme ${testResult.paramsUsed.theme}`}
                    </span>
                    {' · '}
                    <span className="text-white">
                      {TIER_LABELS[testResult.paramsUsed.tierId] || `Tier ${testResult.paramsUsed.tierId}`}
                    </span>
                  </p>
                )}

                {testResult.generatedLootUrl && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-[#141518] border border-[#B51F32]/30 p-2.5">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-[#F2F1ED] block">
                        Fresh LootLabs Content Locker Link
                      </span>
                      <code className="font-mono text-[11px] text-[#F2F1ED] break-all select-all">
                        {testResult.generatedLootUrl}
                      </code>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(testResult.generatedLootUrl!);
                        setCopiedLootUrl(true);
                        setTimeout(() => setCopiedLootUrl(false), 1500);
                      }}
                    >
                      {copiedLootUrl ? (
                        <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedLootUrl ? 'Copied' : 'Copy Link'}</span>
                    </Button>
                  </div>
                )}

                {testResult.encryptedBaseLootUrl && (
                  <div className="rounded-lg bg-[#141518] border border-[#24262B] p-2.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#D8D8D5] block">
                      Encrypted Anti-Bypass Base Link (url_encryptor)
                    </span>
                    <code className="font-mono text-[11px] text-[#F2F1ED] break-all select-all">
                      {testResult.encryptedBaseLootUrl}
                    </code>
                  </div>
                )}

                <div>
                  <span className="text-[11px] text-[#666A73] block">
                    Signed Anti-Bypass Redirect Target (verified server-side on 302):
                  </span>
                  <code className="font-mono text-[11px] text-[#D8D8D5] break-all select-all">
                    {testResult.destinationRedirectUrl}
                  </code>
                </div>
                {testResult.apiError && (
                  <p className="text-[11px] text-[#92949A]">Note: {testResult.apiError}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] p-4">
              <div className="text-xs min-w-0 flex-1">
                <p className="font-medium text-white flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#F2F1ED]" />
                  <span>Postback Endpoint Format</span>
                </p>
                <code className="block font-mono text-[11px] text-[#D8D8D5] mt-1 break-all">
                  {settings.postbackUrl}?click_id=&#123;puid&#125;&amp;unique_id=&#123;unique_id&#125;&amp;ip=&#123;ip&#125;&amp;secret={revealedSecret || 'YOUR_SECRET'}
                </code>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={saving}
                onClick={(e) => void handleSave(e, { rotateSecret: true })}
              >
                {settings.hasPostbackSecret ? 'Rotate Random Secret' : 'Generate Random Secret'}
              </Button>
            </div>

            {revealedSecret && (
              <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs min-w-0">
                  <p className="font-semibold text-[#F2F1ED]">
                    Random Postback Secret Generated (Copy into LootLabs or LOOTLABS_POSTBACK_SECRET)
                  </p>
                  <code className="font-mono text-white block mt-1 break-all select-all">{revealedSecret}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(revealedSecret);
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1500);
                    }}
                  >
                    {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSecret ? 'Copied Secret' : 'Copy Secret'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      const fullUrl = `${settings.postbackUrl}?click_id={puid}&unique_id={unique_id}&ip={ip}&secret=${encodeURIComponent(revealedSecret)}`;
                      await navigator.clipboard.writeText(fullUrl);
                      toast({
                        type: 'success',
                        title: 'Postback URL Copied',
                        description: 'Ready to paste directly inside LootLabs dashboard.',
                      });
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Full URL</span>
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Public Verification URL"
              value={settings.publicVerificationUrl}
              onChange={(e) =>
                setSettings({ ...settings, publicVerificationUrl: e.target.value })
              }
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
            <Input
              label="LootLabs Redirect / Return URL"
              value={settings.returnUrl}
              onChange={(e) => setSettings({ ...settings, returnUrl: e.target.value })}
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
            <Input
              label="Postback URL"
              value={settings.postbackUrl}
              onChange={(e) => setSettings({ ...settings, postbackUrl: e.target.value })}
              leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
            <Input
              label="Claim URL"
              value={settings.claimUrl}
              onChange={(e) => setSettings({ ...settings, claimUrl: e.target.value })}
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
            <Input
              label="Loader URL"
              value={settings.loaderUrl}
              onChange={(e) => setSettings({ ...settings, loaderUrl: e.target.value })}
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
            <Input
              label="Verification Session Expiration (Minutes)"
              type="number"
              min={5}
              max={240}
              value={String(settings.sessionTtlMinutes)}
              onChange={(e) =>
                setSettings({ ...settings, sessionTtlMinutes: Number(e.target.value) || 45 })
              }
            />
            <div className="md:col-span-2">
              <Input
                label="Allowed Redirect Domains (comma-separated allowlist)"
                value={domainsText}
                onChange={(e) => setDomainsText(e.target.value)}
                placeholder="lootlabs.gg, loot-link.com, lootdest.org, naero.cyou"
                className="font-mono text-xs"
              />
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="md" loading={saving}>
            <Save className="w-4 h-4" />
            <span>Save Settings</span>
          </Button>
        </div>
      </div>
    </form>
  );
}
