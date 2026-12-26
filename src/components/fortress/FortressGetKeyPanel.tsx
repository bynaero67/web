import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Save,
  Sparkles,
  Timer,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type {
  AccessPlanDto,
  VerificationProvider,
  VerificationProviderSummary,
} from '../../types/naero';
import { DEFAULT_VERIFICATION_PROVIDERS } from '../keys/ProviderPickerModal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

type SnippetFormat = 'luau' | 'link' | 'html-button' | 'html-card' | 'markdown';

interface GetKeyConfigDto {
  preferredProvider: VerificationProvider;
  preferredPlanId: string;
  preferredPlanSlug: string;
  preferredDurationHours: number;
  autoStart: boolean;
  autoLaunch: boolean;
  buttonLabel: string;
  description: string;
}

const DEFAULT_DESCRIPTION = 'Complete a quick verification to unlock your key.';
const DEFAULT_BUTTON_LABEL = 'Get Key';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeLuaString(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n');
}

function escapeMarkdownText(raw: string): string {
  return raw.replace(/([[\]\\])/g, '\\$1');
}

function sanitizeBaseOrigin(raw: string, fallback: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallback;
    }
    return parsed.origin;
  } catch {
    return fallback;
  }
}

function buildGetKeyUrls(params: {
  origin: string;
  provider: VerificationProvider;
  planSlug: string;
  autoStart: boolean;
  autoLaunch: boolean;
}) {
  const query = new URLSearchParams();
  query.set('provider', params.provider);
  if (params.planSlug) query.set('plan', params.planSlug);
  query.set('auto', params.autoStart ? '1' : '0');
  if (params.autoLaunch) query.set('launch', '1');
  const qs = query.toString();
  return {
    directLink: `${params.origin}/api/get-key?${qs}`,
    pageLink: `${params.origin}/get-access?${qs}`,
  };
}

function buildSnippet(
  format: SnippetFormat,
  input: {
    directLink: string;
    pageLink: string;
    providerLabel: string;
    durationHours: number;
    buttonLabel: string;
    description: string;
  }
): string {
  const safeLabel = input.buttonLabel.trim() || DEFAULT_BUTTON_LABEL;
  const safeDesc = input.description.trim() || DEFAULT_DESCRIPTION;

  switch (format) {
    case 'link':
      return [
        `Direct link (starts verification automatically):`,
        input.directLink,
        ``,
        `Key page link:`,
        input.pageLink,
      ].join('\n');

    case 'luau': {
      const luaUrl = escapeLuaString(input.directLink);
      const luaLabel = escapeLuaString(safeLabel);
      const luaDesc = escapeLuaString(safeDesc);
      const luaProv = escapeLuaString(input.providerLabel);
      return [
        `local GET_KEY_URL = "${luaUrl}"`,
        `local BUTTON_TEXT = "${luaLabel}"`,
        `local DESCRIPTION = "${luaDesc}"`,
        `local PROVIDER = "${luaProv}"`,
        `local DURATION_HOURS = ${Math.max(1, Math.round(input.durationHours))}`,
        ``,
        `local function openGetKey()`,
        `    if type(setclipboard) == "function" then`,
        `        setclipboard(GET_KEY_URL)`,
        `    end`,
        `    pcall(function()`,
        `        game:GetService("StarterGui"):SetCore("SendNotification", {`,
        `            Title = BUTTON_TEXT .. " (" .. DURATION_HOURS .. "h · " .. PROVIDER .. ")",`,
        `            Text = "Link copied to clipboard. " .. DESCRIPTION,`,
        `            Duration = 5,`,
        `        })`,
        `    end)`,
        `    return GET_KEY_URL`,
        `end`,
        ``,
        `-- Call openGetKey() from your Get Key button:`,
        `openGetKey()`,
      ].join('\n');
    }

    case 'html-button':
      return `<a href="${escapeHtml(input.directLink)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:8px;padding:10px 20px;background:#B51F32;color:#F2F1ED;font-family:Inter,system-ui,sans-serif;font-size:14px;font-weight:600;text-decoration:none;border-radius:6px;">${escapeHtml(safeLabel)}</a>`;

    case 'html-card':
      return [
        `<div style="max-width:360px;padding:20px;background:#0D0E10;border:1px solid #24262B;border-radius:10px;color:#F2F1ED;font-family:Inter,system-ui,sans-serif;">`,
        `  <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#92949A;margin-bottom:6px;">${escapeHtml(`${input.durationHours}h Access · ${input.providerLabel}`)}</div>`,
        `  <div style="font-size:18px;font-weight:600;margin-bottom:8px;">${escapeHtml(safeLabel)}</div>`,
        `  <p style="font-size:13px;line-height:1.5;color:#92949A;margin:0 0 16px;">${escapeHtml(safeDesc)}</p>`,
        `  <a href="${escapeHtml(input.directLink)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:10px 18px;background:#B51F32;color:#F2F1ED;font-size:13px;font-weight:600;text-decoration:none;border-radius:6px;">${escapeHtml(safeLabel)}</a>`,
        `</div>`,
      ].join('\n');

    case 'markdown':
      return [
        `### ${safeLabel}`,
        `${safeDesc}`,
        ``,
        `[${escapeMarkdownText(safeLabel)} — ${input.durationHours}h via ${input.providerLabel}](${input.directLink})`,
      ].join('\n');
  }
}

const SNIPPET_TABS: Array<{ id: SnippetFormat; label: string }> = [
  { id: 'luau', label: 'Luau' },
  { id: 'link', label: 'Link' },
  { id: 'html-button', label: 'HTML Button' },
  { id: 'html-card', label: 'HTML Card' },
  { id: 'markdown', label: 'Markdown' },
];

export function FortressGetKeyPanel() {
  const defaultOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://naero.cyou';

  const [originInput, setOriginInput] = useState(defaultOrigin);
  const [plans, setPlans] = useState<AccessPlanDto[]>([]);
  const [providers, setProviders] = useState<VerificationProviderSummary[]>(
    DEFAULT_VERIFICATION_PROVIDERS
  );
  const [preferredProvider, setPreferredProvider] = useState<VerificationProvider>('lootlabs');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [autoStart, setAutoStart] = useState(true);
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [buttonLabel, setButtonLabel] = useState(DEFAULT_BUTTON_LABEL);
  const [description, setDescription] = useState(DEFAULT_DESCRIPTION);
  const [activeFormat, setActiveFormat] = useState<SnippetFormat>('luau');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { toast } = useToast();

  const loadConfig = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{
      config?: GetKeyConfigDto;
      plans?: AccessPlanDto[];
      providers?: VerificationProviderSummary[];
      origin?: string;
    }>('/api/fortress/get-key-config');
    if (res.ok) {
      if (Array.isArray(res.data.plans) && res.data.plans.length > 0) {
        setPlans(res.data.plans);
      }
      if (Array.isArray(res.data.providers) && res.data.providers.length > 0) {
        setProviders(res.data.providers);
      }
      if (res.data.config) {
        setPreferredProvider(res.data.config.preferredProvider);
        setSelectedPlanId(res.data.config.preferredPlanId);
        setAutoStart(res.data.config.autoStart);
        setAutoLaunch(res.data.config.autoLaunch);
        setButtonLabel(res.data.config.buttonLabel || DEFAULT_BUTTON_LABEL);
        setDescription(res.data.config.description || DEFAULT_DESCRIPTION);
      }
      if (res.data.origin) {
        setOriginInput(res.data.origin);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const activePlan = useMemo(() => {
    return (
      plans.find((p) => p.id === selectedPlanId) ??
      plans.find((p) => p.enabled) ??
      plans[0] ??
      null
    );
  }, [plans, selectedPlanId]);

  const activeProviderMeta = useMemo(() => {
    return (
      providers.find((p) => p.id === preferredProvider) ??
      providers[0] ??
      DEFAULT_VERIFICATION_PROVIDERS[0]
    );
  }, [providers, preferredProvider]);

  const resolvedOrigin = useMemo(
    () => sanitizeBaseOrigin(originInput, defaultOrigin),
    [originInput, defaultOrigin]
  );

  const { directLink, pageLink } = useMemo(
    () =>
      buildGetKeyUrls({
        origin: resolvedOrigin,
        provider: preferredProvider,
        planSlug: activePlan?.slug || activePlan?.id || '24h',
        autoStart,
        autoLaunch,
      }),
    [resolvedOrigin, preferredProvider, activePlan, autoStart, autoLaunch]
  );

  const generatedCode = useMemo(
    () =>
      buildSnippet(activeFormat, {
        directLink,
        pageLink,
        providerLabel: activeProviderMeta.label,
        durationHours: activePlan?.durationHours ?? 24,
        buttonLabel,
        description,
      }),
    [activeFormat, directLink, pageLink, activeProviderMeta.label, activePlan, buttonLabel, description]
  );

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast({ type: 'success', title: 'Copied', description: `${label} copied to clipboard.` });
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Unable to copy to clipboard.' });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/get-key-config', {
      method: 'PUT',
      body: JSON.stringify({
        preferredProvider,
        preferredPlanId: activePlan?.id ?? '',
        preferredPlanSlug: activePlan?.slug ?? '24h',
        autoStart,
        autoLaunch,
        buttonLabel: buttonLabel.trim() || DEFAULT_BUTTON_LABEL,
        description: description.trim() || DEFAULT_DESCRIPTION,
      }),
    });
    setSaving(false);
    if (res.ok && res.data.saved) {
      toast({
        type: 'success',
        title: 'Defaults Saved',
        description: 'Preferred provider and duration saved for Get Key links.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data.error || 'Unable to save Get Key defaults.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#24262B] pb-5">
        <div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[#666A73] mb-1">
            <Sparkles className="w-3.5 h-3.5 text-[#B51F32]" aria-hidden="true" />
            <span>Key Link Builder</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[#F2F1ED]">Get Key</h2>
          <p className="text-xs text-[#92949A] mt-1 max-w-2xl leading-relaxed">
            Create a ready-to-share link or snippet for your key page that automatically starts verification with your preferred provider and duration.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={() => void loadConfig()} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
          <Button variant="premium" size="sm" loading={saving} onClick={() => void handleSave()}>
            <Save className="w-3.5 h-3.5" />
            <span>Save Defaults</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Configuration */}
        <div className="lg:col-span-5 space-y-5">
          {/* Preferred Provider */}
          <div className="bg-[#0D0E10] border border-[#24262B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F2F1ED]">Preferred Provider</h3>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73]">
                {activeProviderMeta.enabled ? 'Active' : 'Paused'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {providers.map((prov) => {
                const selected = preferredProvider === prov.id;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => setPreferredProvider(prov.id)}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 p-3 border text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED]'
                        : 'bg-[#141518] border-[#24262B] text-[#92949A] hover:border-[#383B42] hover:text-[#F2F1ED]'
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 bg-[#08090B] border border-[#24262B] flex items-center justify-center shrink-0">
                        <img
                          src={prov.iconUrl}
                          alt={`${prov.label} logo`}
                          className="w-5 h-5 object-contain select-none"
                          draggable={false}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#F2F1ED] truncate">{prov.label}</p>
                        <p className="text-[11px] text-[#666A73] truncate">
                          {prov.enabled ? 'Ready for verification' : 'Currently paused'}
                        </p>
                      </div>
                    </div>
                    {selected && <Check className="w-4 h-4 text-[#B51F32] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preferred Duration */}
          <div className="bg-[#0D0E10] border border-[#24262B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F2F1ED]">Key Duration</h3>
              <Timer className="w-4 h-4 text-[#666A73]" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {plans.length === 0 ? (
                <p className="col-span-full text-xs text-[#666A73]">No access plans available.</p>
              ) : (
                plans.map((plan) => {
                  const selected = activePlan?.id === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={cn(
                        'p-3 border text-left transition-colors cursor-pointer',
                        selected
                          ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED]'
                          : 'bg-[#141518] border-[#24262B] text-[#92949A] hover:border-[#383B42] hover:text-[#F2F1ED]'
                      )}
                    >
                      <p className="font-display text-lg font-semibold text-[#F2F1ED] tabular-nums leading-none">
                        {plan.durationHours}h
                      </p>
                      <p className="text-[11px] text-[#92949A] mt-1.5 truncate">{plan.name}</p>
                      <p className="font-mono text-[10px] text-[#666A73] mt-0.5 tabular-nums">
                        {plan.checkpointCount} {plan.checkpointCount === 1 ? 'step' : 'steps'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Behavior & Text */}
          <div className="bg-[#0D0E10] border border-[#24262B] p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-[#F2F1ED]">Link Options</h3>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[#F2F1ED]">Auto-create verification link</p>
                  <p className="text-[11px] text-[#666A73]">
                    Starts verification automatically using your chosen provider and duration.
                  </p>
                </div>
                <Switch checked={autoStart} onCheckedChange={setAutoStart} />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#24262B]/70">
                <div>
                  <p className="text-xs font-medium text-[#F2F1ED]">Open provider right away</p>
                  <p className="text-[11px] text-[#666A73]">
                    Sends signed-in visitors straight into the first verification step.
                  </p>
                </div>
                <Switch checked={autoLaunch} onCheckedChange={setAutoLaunch} />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#24262B]/70">
              <Input
                label="Site URL"
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                placeholder="https://naero.cyou"
              />
              <Input
                label="Button Label"
                value={buttonLabel}
                onChange={(e) => setButtonLabel(e.target.value)}
                placeholder="Get Key"
                maxLength={64}
              />
              <Input
                label="Description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={DEFAULT_DESCRIPTION}
                maxLength={200}
              />
            </div>
          </div>
        </div>

        {/* Right: Generated Code & Preview */}
        <div className="lg:col-span-7 space-y-5">
          {/* Quick Direct URLs */}
          <div className="bg-[#0D0E10] border border-[#24262B] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#F2F1ED] flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#B51F32]" aria-hidden="true" />
                <span>Generated Key Links</span>
              </h3>
              <a
                href={directLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#D8D8D5] hover:text-white transition-colors"
              >
                <span>Open Link</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="space-y-2.5">
              <div className="bg-[#08090B] border border-[#24262B] px-3 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73]">
                    Auto-Verification Link
                  </p>
                  <p className="font-mono text-xs text-[#F2F1ED] truncate mt-0.5">{directLink}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopy(directLink, 'direct', 'Auto-verification link')}
                  className="shrink-0"
                >
                  {copiedKey === 'direct' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'direct' ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>

              <div className="bg-[#08090B] border border-[#24262B] px-3 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73]">
                    Key System Page
                  </p>
                  <p className="font-mono text-xs text-[#F2F1ED] truncate mt-0.5">{pageLink}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopy(pageLink, 'page', 'Key page link')}
                  className="shrink-0"
                >
                  {copiedKey === 'page' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'page' ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Code Output */}
          <div className="bg-[#0D0E10] border border-[#24262B] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#B51F32]" aria-hidden="true" />
                <span className="font-display text-sm font-semibold text-[#F2F1ED]">Get Key Code</span>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleCopy(generatedCode, 'code', 'Get Key code')}
              >
                {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'code' ? 'Copied' : 'Copy Code'}</span>
              </Button>
            </div>

            <div className="px-4 pt-3 border-b border-[#24262B] flex flex-wrap gap-1.5">
              {SNIPPET_TABS.map((tab) => {
                const active = activeFormat === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFormat(tab.id)}
                    className={cn(
                      'px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] border-b-2 transition-colors cursor-pointer',
                      active
                        ? 'border-[#B51F32] text-[#F2F1ED]'
                        : 'border-transparent text-[#666A73] hover:text-[#D8D8D5]'
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <pre className="p-4 bg-[#08090B] text-xs font-mono text-[#D8D8D5] overflow-x-auto leading-relaxed whitespace-pre-wrap break-all max-h-[360px]">
              <code>{generatedCode}</code>
            </pre>
          </div>

          {/* Safe JSX Live Preview */}
          <div className="bg-[#0D0E10] border border-[#24262B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F2F1ED]">Preview</h3>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73]">
                {activePlan?.durationHours ?? 24}h · {activeProviderMeta.label}
              </span>
            </div>

            <div className="bg-[#08090B] border border-[#24262B] p-5">
              <div className="max-w-sm bg-[#0D0E10] border border-[#24262B] p-5 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A]">
                  {activePlan?.durationHours ?? 24}h Access · {activeProviderMeta.label}
                </p>
                <p className="font-display text-lg font-semibold text-[#F2F1ED]">
                  {buttonLabel.trim() || DEFAULT_BUTTON_LABEL}
                </p>
                <p className="text-xs text-[#92949A] leading-relaxed">
                  {description.trim() || DEFAULT_DESCRIPTION}
                </p>
                <a
                  href={directLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#B51F32] hover:bg-[#C92A3E] text-[#F2F1ED] text-xs font-semibold transition-colors"
                >
                  <span>{buttonLabel.trim() || DEFAULT_BUTTON_LABEL}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
