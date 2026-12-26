import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { CheckpointLinkDto, MonetizationProviderSettingsDto } from '../../types/naero';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

interface ProviderTestResult {
  ok: boolean;
  mode: 'full_script_dynamic' | 'link_with_callback' | 'unconfigured';
  previewUrl: string | null;
  callbackUrl: string;
  launchRedirectUrl?: string;
  publisherId: string | null;
  hasAntiBypassToken: boolean;
  hasApiKey: boolean;
  error: string | null;
}

function isSafeHttpsOrHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const PROVIDER_UI: Record<
  'linkvertise' | 'workink',
  {
    label: string;
    iconUrl: string;
    subtitle: string;
    linkPlaceholder: string;
    linkLabel: string;
    launchSubtitle: string;
    apiPlaceholder: string;
    domainHint: string;
  }
> = {
  linkvertise: {
    label: 'Linkvertise',
    iconUrl: '/assets/providers/linkvertise.png',
    subtitle:
      'Paste your Linkvertise Full Script API snippet to auto-generate dynamic links through the server 302 redirect with anti-bypass verification.',
    linkLabel: 'Default / Fallback Linkvertise URL (Optional)',
    linkPlaceholder: 'https://linkvertise.com/123456/naero-key',
    launchSubtitle:
      'Auto-generates a fresh Linkvertise dynamic link via Full Script API per click & 302 redirects.',
    apiPlaceholder:
      '<script src="https://publisher.linkvertise.com/cdn/linkvertise.js"></script><script>linkvertise(123456, {whitelist: [], blacklist: [""]});</script>',
    domainHint: 'linkvertise.com, link-to.net, link-hub.net, link-target.net',
  },
  workink: {
    label: 'Work.ink',
    iconUrl: '/assets/providers/workink.png',
    subtitle:
      'Connect your Work.ink API key, default redirect link, and anti-bypass key token with server-side token validation.',
    linkLabel: 'Default Work.ink Link URL (Redirect Target)',
    linkPlaceholder: 'https://work.ink/your-code/naero',
    launchSubtitle:
      '302 redirects users to your default Work.ink link with the signed anti-bypass callback attached.',
    apiPlaceholder: 'Paste your Work.ink API key...',
    domainHint: 'work.ink, www.work.ink, workink.net',
  },
};

export function FortressProviderConfigPanel({
  provider,
}: {
  provider: 'linkvertise' | 'workink';
}) {
  const ui = PROVIDER_UI[provider];
  const [settings, setSettings] = useState<MonetizationProviderSettingsDto | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [fullScriptInput, setFullScriptInput] = useState('');
  const [destinationInput, setDestinationInput] = useState('');
  const [antiBypassTokenInput, setAntiBypassTokenInput] = useState('');
  const [domainsText, setDomainsText] = useState('');
  const [checkpoints, setCheckpoints] = useState<CheckpointLinkDto[]>([]);
  const [revealedAntiBypassToken, setRevealedAntiBypassToken] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [copiedLaunch, setCopiedLaunch] = useState(false);
  const [copiedAutoLink, setCopiedAutoLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const { toast } = useToast();

  const loadSettings = useCallback(async () => {
    const res = await apiFetch<{ settings?: MonetizationProviderSettingsDto; error?: string }>(
      `/api/fortress/providers/${provider}`
    );
    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      setDomainsText(res.data.settings.allowedRedirectDomains.join(', '));
      setCheckpoints(
        res.data.settings.checkpointLinks.length > 0
          ? res.data.settings.checkpointLinks
          : [
              { index: 1, label: 'Checkpoint 1', url: '', enabled: true },
              { index: 2, label: 'Checkpoint 2', url: '', enabled: true },
              { index: 3, label: 'Checkpoint 3', url: '', enabled: true },
            ]
      );
      setTestResult(null);
      setRevealedAntiBypassToken(null);
      setApiKeyInput('');
      setFullScriptInput('');
      setDestinationInput('');
      setAntiBypassTokenInput('');
    }
  }, [provider]);

  useEffect(() => {
    setSettings(null);
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (
    e?: FormEvent,
    options?: {
      rotateAntiBypass?: boolean;
      clearApiKey?: boolean;
      clearFullScriptApi?: boolean;
      clearAntiBypassToken?: boolean;
    }
  ) => {
    if (e) e.preventDefault();
    if (!settings) return;
    setSaving(true);
    const allowedDomains = domainsText
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);

    const res = await apiFetch<{
      settings?: MonetizationProviderSettingsDto;
      newAntiBypassToken?: string;
      error?: string;
    }>(`/api/fortress/providers/${provider}`, {
      method: 'PUT',
      body: JSON.stringify({
        enabled: settings.enabled,
        apiKey: provider === 'workink' ? apiKeyInput.trim() || undefined : undefined,
        clearApiKey: Boolean(options?.clearApiKey),
        fullScriptApi:
          provider === 'linkvertise' ? fullScriptInput.trim() || undefined : undefined,
        clearFullScriptApi: Boolean(options?.clearFullScriptApi),
        linkUrl: settings.linkUrl.trim(),
        antiBypassToken: antiBypassTokenInput.trim() || undefined,
        rotateAntiBypassToken: Boolean(options?.rotateAntiBypass),
        clearAntiBypassToken: Boolean(options?.clearAntiBypassToken),
        antiBypassEnabled: settings.antiBypassEnabled,
        allowedRedirectDomains: allowedDomains,
        checkpointLinks: checkpoints,
      }),
    });

    setSaving(false);
    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      setDomainsText(res.data.settings.allowedRedirectDomains.join(', '));
      setCheckpoints(res.data.settings.checkpointLinks);
      setApiKeyInput('');
      setFullScriptInput('');
      setAntiBypassTokenInput('');
      if (res.data.newAntiBypassToken) {
        setRevealedAntiBypassToken(res.data.newAntiBypassToken);
      }
      toast({
        type: 'success',
        title: options?.rotateAntiBypass
          ? `${ui.label} Anti-Bypass Token Generated`
          : `${ui.label} Settings Saved`,
        description:
          provider === 'linkvertise' && res.data.settings.publisherId
            ? `Auto-link ready for Publisher ID ${res.data.settings.publisherId}.`
            : `${ui.label} credentials & redirect rules updated safely.`,
      });
    } else {
      toast({
        type: 'error',
        title: `Failed to Save ${ui.label}`,
        description: res.data.error || 'Check URL format and pasted credentials.',
      });
    }
  };

  const handleGenerateLink = async () => {
    setTesting(true);
    const res = await apiFetch<ProviderTestResult & { error?: string }>(
      `/api/fortress/providers/${provider}/generate-link`,
      {
        method: 'POST',
        body: JSON.stringify({
          fullScriptApi:
            provider === 'linkvertise' ? fullScriptInput.trim() || undefined : undefined,
          destinationUrl: destinationInput.trim() || undefined,
        }),
      }
    );
    setTesting(false);
    if (res.ok) {
      setTestResult(res.data);
      toast({
        type: res.data.ok ? 'success' : 'warning',
        title: res.data.ok
          ? `${ui.label} Redirect Ready`
          : `${ui.label} Not Yet Configured`,
        description:
          res.data.error ||
          (res.data.mode === 'full_script_dynamic'
            ? `Dynamic Full Script link generated for Publisher ${res.data.publisherId}.`
            : 'Signed anti-bypass callback URL attached to your default link.'),
      });
    } else {
      toast({
        type: 'error',
        title: 'Link Generation Failed',
        description: res.data.error || `Unable to generate ${ui.label} link.`,
      });
    }
  };

  if (!settings) {
    return (
      <div className="rounded-2xl bg-[#141518]/70 border border-[#24262B] p-8 text-xs text-[#666A73]">
        Loading {ui.label} configuration...
      </div>
    );
  }

  const launchRedirectEndpoint =
    settings.defaultLaunchRedirectEndpoint ||
    settings.antiBypassRedirectEndpoint.replace(
      new RegExp(`/api/access/${provider}/redirect$`, 'i'),
      `/api/access/${provider}/go`
    );

  const detectedPreviewId = (() => {
    if (provider !== 'linkvertise') return null;
    const raw = fullScriptInput.trim();
    if (!raw) return settings.publisherId;
    if (/^\d{3,12}$/.test(raw)) return raw;
    const m = raw.match(/linkvertise\s*\(\s*['"]?(\d{3,12})['"]?/i);
    if (m?.[1]) return m[1];
    const u = raw.match(/(?:linkvertise\.com|link-to\.net|link-hub\.net|link-target\.net)\/(\d{3,12})(?:[/?#]|$)/i);
    return u?.[1] ?? settings.publisherId;
  })();

  const needsSetup =
    !settings.enabled ||
    (provider === 'linkvertise'
      ? !settings.publisherId && !settings.linkUrl.trim()
      : !settings.linkUrl.trim());

  const activeAutoLink =
    provider === 'linkvertise'
      ? testResult?.ok && testResult.previewUrl
        ? testResult.previewUrl
        : settings.autoGeneratedLinkUrl || null
      : null;

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-4 sm:p-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src={ui.iconUrl}
              alt={`${ui.label} logo`}
              className="w-10 h-10 object-contain shrink-0 select-none"
              draggable={false}
            />
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-white">
                {ui.label} Integration &amp; Anti-Bypass
              </h2>
              <p className="text-xs text-[#666A73] mt-0.5 leading-relaxed">{ui.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-[#F2F1ED]">
              Integration {settings.enabled ? 'Enabled' : 'Paused'}
            </span>
            <Switch
              checked={settings.enabled}
              onCheckedChange={(enabled) => setSettings({ ...settings, enabled })}
            />
          </div>
        </div>

        {needsSetup && (
          <div className="rounded-xl bg-[rgba(214,173,114,0.10)] border border-[#92949A]/35 px-4 py-3 text-xs text-[#92949A] leading-relaxed">
            {provider === 'linkvertise'
              ? !settings.publisherId && !settings.linkUrl.trim()
                ? 'Paste your Linkvertise Full Script API below (or a fallback Linkvertise URL), toggle Integration ON, and save to enable auto-generated Linkvertise links on Get Key.'
                : 'Linkvertise is currently paused. Toggle Integration ON and click Save Settings so users can pick Linkvertise.'
              : !settings.linkUrl.trim()
                ? 'Paste your default Work.ink link URL and API key below, toggle Integration ON, and save to enable Work.ink on Get Key.'
                : 'Work.ink is currently paused. Toggle Integration ON and click Save Settings so users can pick Work.ink.'}
          </div>
        )}

        {/* Default Redirect & Anti-Bypass Endpoints (Server 302) */}
        <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/30 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#F2F1ED]" />
              <span>{ui.label} Redirect Endpoints (Server 302)</span>
            </p>
            <p className="text-[11px] text-[#D8D8D5] mt-0.5">
              {ui.launchSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {/* Anti-Bypass Callback Endpoint */}
            <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase tracking-wider text-[#F2F1ED] font-semibold block">
                  Anti-Bypass Callback Redirect (Destination locked after completion)
                </span>
                <code className="font-mono text-xs text-white break-all select-all">
                  {settings.antiBypassRedirectEndpoint}
                </code>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(settings.antiBypassRedirectEndpoint);
                  setCopiedCallback(true);
                  setTimeout(() => setCopiedCallback(false), 1500);
                }}
                className="shrink-0"
              >
                {copiedCallback ? (
                  <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedCallback ? 'Copied' : 'Copy Callback'}</span>
              </Button>
            </div>

            {/* Default Launch Redirect Endpoint */}
            <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase tracking-wider text-[#D8D8D5] font-semibold block">
                  Default {ui.label} Launch Redirect (Server 302)
                </span>
                <code className="font-mono text-xs text-[#F2F1ED] break-all select-all">
                  {launchRedirectEndpoint}
                </code>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(launchRedirectEndpoint);
                    setCopiedLaunch(true);
                    setTimeout(() => setCopiedLaunch(false), 1500);
                  }}
                >
                  {copiedLaunch ? (
                    <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedLaunch ? 'Copied' : 'Copy Launch URL'}</span>
                </Button>
                {isSafeHttpsOrHttpUrl(launchRedirectEndpoint) && (
                  <a
                    href={launchRedirectEndpoint}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#A8ABB2] hover:text-white px-2 py-1"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Provider-Specific Credentials */}
        {provider === 'linkvertise' ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-[#FF9900]" />
                  <span>Full Script API Snippet (Auto-Link Generator)</span>
                </label>
                <div className="flex items-center gap-2">
                  {detectedPreviewId ? (
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#F2F1ED]/10 border border-[#B51F32]/30 text-[#F2F1ED]">
                      Publisher ID: {detectedPreviewId}
                    </span>
                  ) : settings.hasFullScriptApi ? (
                    <span className="font-mono text-[11px] text-[#D8D8D5]">
                      {settings.fullScriptApiPreview || 'Saved'}
                    </span>
                  ) : null}
                  {settings.hasFullScriptApi && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleSave(undefined, { clearFullScriptApi: true })}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#B51F32]" />
                    </Button>
                  )}
                </div>
              </div>

              <textarea
                rows={4}
                value={fullScriptInput}
                onChange={(e) => setFullScriptInput(e.target.value)}
                placeholder={
                  settings.hasFullScriptApi
                    ? 'Full Script API saved (leave blank to keep, or paste a new snippet to replace)...'
                    : ui.apiPlaceholder
                }
                className="w-full rounded-xl bg-[#18191E] border border-[#24262B] px-3.5 py-2.5 font-mono text-xs text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#A8ABB2] resize-y"
              />
              <p className="text-[11px] text-[#666A73] leading-relaxed">
                Stored encrypted on the server and parsed for your numeric Publisher ID to automatically generate official <code className="text-[#D8D8D5]">link-to.net</code> dynamic links — never injected raw into user browsers.
              </p>

              {/* Auto-make Linkvertise link controls */}
              <div className="pt-2 border-t border-[#24262B] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <Input
                      label="Destination URL for Auto-Generated Link (Optional)"
                      type="url"
                      value={destinationInput}
                      onChange={(e) => setDestinationInput(e.target.value)}
                      placeholder={settings.antiBypassRedirectEndpoint}
                      className="font-mono text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={testing}
                    onClick={() => void handleGenerateLink()}
                    className="shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Auto-Generate Link</span>
                  </Button>
                </div>

                {activeAutoLink && (
                  <div className="rounded-lg bg-[#141518] border border-[#B51F32]/30 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-[#F2F1ED] font-semibold block">
                        Auto-Generated Linkvertise Dynamic Link (Full Script API)
                      </span>
                      <code className="font-mono text-[11px] text-[#F2F1ED] break-all select-all">
                        {activeAutoLink}
                      </code>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(activeAutoLink);
                          setCopiedAutoLink(true);
                          setTimeout(() => setCopiedAutoLink(false), 1500);
                        }}
                      >
                        {copiedAutoLink ? (
                          <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedAutoLink ? 'Copied' : 'Copy Link'}</span>
                      </Button>
                      {isSafeHttpsOrHttpUrl(activeAutoLink) && (
                        <a
                          href={activeAutoLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-[#A8ABB2] hover:text-white px-2 py-1"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <Input
              label={ui.linkLabel}
              type="url"
              value={settings.linkUrl}
              onChange={(e) => setSettings({ ...settings, linkUrl: e.target.value })}
              placeholder={ui.linkPlaceholder}
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Input
                label={
                  settings.hasApiKey
                    ? `Work.ink API Key (${settings.apiKeyPreview || 'Configured — leave blank to keep'})`
                    : 'Work.ink API Key'
                }
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={ui.apiPlaceholder}
                leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                className="font-mono text-xs"
              />
              {settings.hasApiKey && (
                <button
                  type="button"
                  onClick={() => void handleSave(undefined, { clearApiKey: true })}
                  className="text-[11px] text-[#B51F32] hover:underline cursor-pointer"
                >
                  Clear saved API key
                </button>
              )}
            </div>

            <Input
              label={ui.linkLabel}
              type="url"
              value={settings.linkUrl}
              onChange={(e) => setSettings({ ...settings, linkUrl: e.target.value })}
              placeholder={ui.linkPlaceholder}
              leftIcon={<Link2 className="w-3.5 h-3.5" />}
              className="font-mono text-xs"
            />
          </div>
        )}

        {/* Anti-Bypass Key Token */}
        <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F2F1ED]" />
                <span>Anti-Bypass Key Token</span>
              </p>
              <p className="text-[11px] text-[#666A73] mt-0.5">
                {provider === 'linkvertise'
                  ? 'Paste your Linkvertise Anti-Bypass token or generate a random signing key to block skipped/replayed links.'
                  : 'Signs every user session with a single-use nonce and validates Work.ink completion tokens server-side.'}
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
                    ? `Anti-Bypass Key Token (${settings.antiBypassTokenPreview || 'Configured — leave blank to keep'})`
                    : 'Anti-Bypass Key Token (Custom or Generated)'
                }
                type="password"
                value={antiBypassTokenInput}
                onChange={(e) => setAntiBypassTokenInput(e.target.value)}
                placeholder="Paste your anti-bypass key token or click Generate Token..."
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
                loading={testing}
                onClick={() => void handleGenerateLink()}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Test Link</span>
              </Button>
            </div>
          </div>
        </div>

        {revealedAntiBypassToken && (
          <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs min-w-0">
              <p className="font-semibold text-[#F2F1ED]">
                New Anti-Bypass Key Token Saved (Shown Once)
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
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 1500);
              }}
              className="shrink-0"
            >
              {copiedToken ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedToken ? 'Copied' : 'Copy'}</span>
            </Button>
          </div>
        )}

        {testResult?.ok && testResult.previewUrl && provider !== 'linkvertise' && (
          <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F2F1ED]">
                Test Redirect Preview (Default Work.ink Link + Signed Callback)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(testResult.previewUrl!);
                    setCopiedPreview(true);
                    setTimeout(() => setCopiedPreview(false), 1500);
                  }}
                >
                  {copiedPreview ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedPreview ? 'Copied' : 'Copy URL'}</span>
                </Button>
                {isSafeHttpsOrHttpUrl(testResult.previewUrl) && (
                  <a
                    href={testResult.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#A8ABB2] hover:text-white"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
            <code className="block font-mono text-[11px] text-[#D8D8D5] break-all">
              {testResult.previewUrl}
            </code>
          </div>
        )}

        {/* Optional Per-Checkpoint Override Links */}
        <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-white">
              Per-Checkpoint Links (Optional Overrides)
            </p>
            <p className="text-[11px] text-[#666A73] mt-0.5">
              Leave blank to use your main {ui.label}{' '}
              {provider === 'linkvertise' ? 'Full Script API / default link' : 'default link'} for every checkpoint.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {checkpoints.map((cp, idx) => (
              <Input
                key={cp.index}
                label={`Checkpoint ${cp.index} URL`}
                type="url"
                value={cp.url}
                onChange={(e) => {
                  const next = [...checkpoints];
                  next[idx] = { ...cp, url: e.target.value };
                  setCheckpoints(next);
                }}
                placeholder={ui.linkPlaceholder}
                className="font-mono text-xs"
              />
            ))}
          </div>
        </div>

        {/* Allowed Redirect Domains */}
        <Input
          label="Allowed Redirect Domains (comma-separated)"
          value={domainsText}
          onChange={(e) => setDomainsText(e.target.value)}
          placeholder={ui.domainHint}
          className="font-mono text-xs"
        />

        <div className="flex justify-end pt-1">
          <Button type="submit" variant="premium" size="md" loading={saving}>
            <Save className="w-4 h-4" />
            <span>Save {ui.label} Settings</span>
          </Button>
        </div>
      </div>
    </form>
  );
}
