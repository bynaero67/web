import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn } from '../../../lib/designSystem';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Controls';
import { Switch } from '../../ui/Switch';
import { useToast } from '../../ui/Toast';
import {
  BRIDGE_PANEL_CLASS,
  BRIDGE_SURFACE_CLASS,
  BridgeSkeletonCard,
  type RbxBridgeConfigDto,
} from './shared';

interface CredentialsSummary {
  hasAuthToken: boolean;
  authTokenPreview: string | null;
  hasClientToken: boolean;
  clientTokenPreview: string | null;
  hasMcpToken?: boolean;
  mcpTokenPreview?: string | null;
}

const DEFAULT_CFG: RbxBridgeConfigDto = {
  serverUrl: '',
  healthPath: '/health',
  sessionsPath: '',
  autoRefresh: true,
  refreshIntervalSeconds: 15,
  heartbeatTimeoutSeconds: 90,
  retryAttempts: 3,
  retryDelaySeconds: 5,
  protocol: 'HTTPS / JSON',
  clientIdentifier: 'naero-rbx-client',
};

export function RbxBridgeConfigPanel() {
  const [config, setConfig] = useState<RbxBridgeConfigDto>(DEFAULT_CFG);
  const [credentials, setCredentials] = useState<CredentialsSummary>({
    hasAuthToken: false,
    authTokenPreview: null,
    hasClientToken: false,
    clientTokenPreview: null,
  });
  const [authTokenInput, setAuthTokenInput] = useState('');
  const [clearAuthToken, setClearAuthToken] = useState(false);
  const [freshClientToken, setFreshClientToken] = useState<string | null>(null);
  const [freshMcpToken, setFreshMcpToken] = useState<string | null>(null);
  const [mcpUrl, setMcpUrl] = useState('');
  const [loadstringTemplate, setLoadstringTemplate] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedMcpToken, setCopiedMcpToken] = useState(false);
  const [copiedLoadstring, setCopiedLoadstring] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotatingMcp, setRotatingMcp] = useState(false);
  const { toast } = useToast();

  const loadConfig = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{
      config: RbxBridgeConfigDto;
      mcpUrl?: string;
      loadstring?: string;
      credentials: CredentialsSummary;
      error?: string;
    }>('/api/fortress/rbx-bridge/config');
    if (res.ok) {
      setConfig(res.data.config);
      setCredentials(res.data.credentials);
      if (res.data.mcpUrl) setMcpUrl(res.data.mcpUrl);
      if (res.data.loadstring) setLoadstringTemplate(res.data.loadstring);
    } else {
      toast({
        type: 'error',
        title: 'Unable to load configuration',
        description: res.data?.error || 'Verify your Fortress admin session.',
      });
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    setSaving(true);
    const res = await apiFetch<{
      saved?: boolean;
      config?: RbxBridgeConfigDto;
      credentials?: CredentialsSummary;
      error?: string;
    }>('/api/fortress/rbx-bridge/config', {
      method: 'PUT',
      body: JSON.stringify({
        ...config,
        ...(authTokenInput.trim() ? { authToken: authTokenInput.trim() } : {}),
        ...(clearAuthToken ? { clearAuthToken: true } : {}),
      }),
    });
    if (res.ok && res.data.config) {
      setConfig(res.data.config);
      if (res.data.credentials) setCredentials(res.data.credentials);
      setAuthTokenInput('');
      setClearAuthToken(false);
      toast({ type: 'success', title: 'Configuration saved', description: 'RBX Bridge settings updated.' });
    } else {
      toast({
        type: 'error',
        title: 'Save failed',
        description: res.data?.error || 'Check your server URL and try again.',
      });
    }
    setSaving(false);
  };

  const handleTest = async () => {
    setTesting(true);
    const res = await apiFetch<{
      check?: { checked: boolean; healthy: boolean; latencyMs: number | null; error: string | null };
      error?: string;
    }>('/api/fortress/rbx-bridge/check', { method: 'POST' });
    if (res.ok && res.data.check) {
      if (!res.data.check.checked) {
        toast({
          type: 'info',
          title: 'No external server URL',
          description: 'Save a bridge server URL first to test external connectivity.',
        });
      } else if (res.data.check.healthy) {
        toast({
          type: 'success',
          title: 'Connection successful',
          description: `Bridge health endpoint responded in ${res.data.check.latencyMs ?? 0}ms.`,
        });
      } else {
        toast({
          type: 'error',
          title: 'Connection failed',
          description: res.data.check.error || 'Bridge health check failed.',
        });
      }
    } else {
      toast({
        type: 'error',
        title: 'Test failed',
        description: res.data?.error || 'Unable to reach RBX Bridge.',
      });
    }
    setTesting(false);
  };

  const handleRotateClientToken = async () => {
    setRotating(true);
    const res = await apiFetch<{ ok?: boolean; token?: string; preview?: string; error?: string }>(
      '/api/fortress/rbx-bridge/client-token/rotate',
      { method: 'POST' }
    );
    if (res.ok && res.data.token) {
      setFreshClientToken(res.data.token);
      setCredentials((prev) => ({
        ...prev,
        hasClientToken: true,
        clientTokenPreview: res.data.preview || prev.clientTokenPreview,
      }));
      toast({
        type: 'success',
        title: 'Client token rotated',
        description: 'Copy it now — it will not be shown again.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Token rotation failed',
        description: res.data?.error || 'Could not generate a new client token.',
      });
    }
    setRotating(false);
  };

  const handleCopyToken = async () => {
    if (!freshClientToken) return;
    try {
      await navigator.clipboard.writeText(freshClientToken);
      setCopiedToken(true);
      toast({ type: 'copied', title: 'Token copied' });
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed' });
    }
  };

  const handleRotateMcpToken = async () => {
    setRotatingMcp(true);
    const res = await apiFetch<{ ok?: boolean; token?: string; preview?: string; error?: string }>(
      '/api/fortress/rbx-bridge/mcp-token/rotate',
      { method: 'POST' }
    );
    if (res.ok && res.data.token) {
      setFreshMcpToken(res.data.token);
      setCredentials((prev) => ({
        ...prev,
        hasMcpToken: true,
        mcpTokenPreview: res.data.preview || prev.mcpTokenPreview,
      }));
      toast({
        type: 'success',
        title: 'MCP token rotated',
        description: 'Copy it now — it will not be shown again.',
      });
    } else {
      toast({
        type: 'error',
        title: 'MCP token rotation failed',
        description: res.data?.error || 'Could not generate a new MCP token.',
      });
    }
    setRotatingMcp(false);
  };

  const handleCopyMcpToken = async () => {
    if (!freshMcpToken) return;
    try {
      await navigator.clipboard.writeText(freshMcpToken);
      setCopiedMcpToken(true);
      toast({ type: 'copied', title: 'MCP token copied' });
      window.setTimeout(() => setCopiedMcpToken(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed' });
    }
  };

  const readyLoadstring = freshClientToken && loadstringTemplate
    ? loadstringTemplate.replace('YOUR_BRIDGE_TOKEN', freshClientToken)
    : loadstringTemplate;

  const handleCopyReadyLoadstring = async () => {
    if (!readyLoadstring) return;
    try {
      await navigator.clipboard.writeText(readyLoadstring);
      setCopiedLoadstring(true);
      toast({
        type: 'copied',
        title: 'Loadstring copied',
        description: freshClientToken ? 'Includes your newly generated token.' : 'Replace YOUR_BRIDGE_TOKEN before executing.',
      });
      window.setTimeout(() => setCopiedLoadstring(false), 1800);
    } catch {
      toast({ type: 'error', title: 'Copy failed' });
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <BridgeSkeletonCard className="h-44" />
        <BridgeSkeletonCard className="h-56" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#747A87]">
            Integrations · RBX Bridge
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
            Connection Configuration
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" size="sm" loading={testing} onClick={() => void handleTest()}>
            <RefreshCw className={cn('w-3.5 h-3.5', testing && 'animate-spin')} />
            <span>Test connection</span>
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSave()}>
            <Save className="w-3.5 h-3.5" />
            <span>Save configuration</span>
          </Button>
        </div>
      </div>

      {/* External Bridge Server */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-5')}>
        <div className="pb-4 border-b border-[#41474C]/45">
          <h2 className="text-base font-semibold text-[#F2F1ED]">External Bridge Server</h2>
          <p className="mt-0.5 text-xs text-[#747A87]">
            Optional: connect an already-deployed RBX Bridge server to monitor its real health endpoint and sync sessions.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <Input
              label="Server URL"
              value={config.serverUrl}
              onChange={(e) => setConfig((prev) => ({ ...prev, serverUrl: e.target.value }))}
              placeholder="https://your-rbx-bridge.example.com"
            />
          </div>
          <Input
            label="Health Check Path"
            value={config.healthPath}
            onChange={(e) => setConfig((prev) => ({ ...prev, healthPath: e.target.value }))}
            placeholder="/health"
          />
          <Input
            label="Sessions Path (Optional)"
            value={config.sessionsPath}
            onChange={(e) => setConfig((prev) => ({ ...prev, sessionsPath: e.target.value }))}
            placeholder="/sessions"
          />
          <Input
            label="Connection Protocol"
            value={config.protocol}
            onChange={(e) => setConfig((prev) => ({ ...prev, protocol: e.target.value }))}
            placeholder="HTTPS / JSON"
          />
          <Input
            label="Client Identifier"
            value={config.clientIdentifier}
            onChange={(e) => setConfig((prev) => ({ ...prev, clientIdentifier: e.target.value }))}
            placeholder="naero-rbx-client"
          />
        </div>

        {/* External auth token (write-only) */}
        <div className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-3')}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-[#F2F1ED]">External Server Auth Token</p>
              <p className="text-xs text-[#747A87]">
                {credentials.hasAuthToken
                  ? `Encrypted token stored (${credentials.authTokenPreview || 'active'}). Enter a new value to replace it.`
                  : 'Stored encrypted server-side and never exposed to the browser.'}
              </p>
            </div>
            {credentials.hasAuthToken && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setClearAuthToken((v) => !v)}
                className="text-rose-300 hover:text-rose-200 self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearAuthToken ? 'Undo remove' : 'Remove token'}</span>
              </Button>
            )}
          </div>
          <Input
            type="password"
            value={authTokenInput}
            onChange={(e) => setAuthTokenInput(e.target.value)}
            placeholder={credentials.hasAuthToken ? 'Leave blank to keep saved token' : 'Paste bearer token (optional)'}
            autoComplete="new-password"
          />
        </div>
      </section>

      {/* Monitoring & Retry Settings */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-5')}>
        <div className="pb-4 border-b border-[#41474C]/45">
          <h2 className="text-base font-semibold text-[#F2F1ED]">Monitoring &amp; Retry Policy</h2>
          <p className="mt-0.5 text-xs text-[#747A87]">Control heartbeat timeouts, refresh cadence, and retries.</p>
        </div>

        <div className="flex items-center justify-between gap-4 py-1">
          <div>
            <p className="text-sm font-medium text-[#F2F1ED]">Auto-refresh status</p>
            <p className="text-xs text-[#747A87]">Keep dashboard telemetry synced while open.</p>
          </div>
          <Switch
            checked={config.autoRefresh}
            onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, autoRefresh: checked }))}
            aria-label="Toggle auto-refresh"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Input
            label="Refresh Interval (s)"
            type="number"
            min={5}
            max={300}
            value={String(config.refreshIntervalSeconds)}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, refreshIntervalSeconds: Number(e.target.value) || 15 }))
            }
          />
          <Input
            label="Heartbeat Timeout (s)"
            type="number"
            min={30}
            max={600}
            value={String(config.heartbeatTimeoutSeconds)}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, heartbeatTimeoutSeconds: Number(e.target.value) || 90 }))
            }
          />
          <Input
            label="Retry Attempts"
            type="number"
            min={0}
            max={10}
            value={String(config.retryAttempts)}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, retryAttempts: Math.max(0, Number(e.target.value) || 0) }))
            }
          />
          <Input
            label="Retry Delay (s)"
            type="number"
            min={1}
            max={60}
            value={String(config.retryDelaySeconds)}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, retryDelaySeconds: Number(e.target.value) || 5 }))
            }
          />
        </div>
      </section>

      {/* Native Roblox Client Handshake Token */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-4')}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#41474C]/45">
          <div>
            <h2 className="text-base font-semibold text-[#F2F1ED] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#A3ABB8]" />
              <span>Roblox Client Handshake Token</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#747A87]">
              Only a SHA-256 hash is stored on the server. Rotating invalidates the previous token immediately.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={rotating}
            onClick={() => void handleRotateClientToken()}
            className="whitespace-nowrap self-start sm:self-auto"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{credentials.hasClientToken ? 'Rotate token' : 'Generate token'}</span>
          </Button>
        </div>

        <p className="text-xs font-mono text-[#A3ABB8]">
          Current status:{' '}
          <span className="text-[#F2F1ED]">
            {credentials.hasClientToken
              ? `Active (${credentials.clientTokenPreview || 'configured'})`
              : 'Not generated yet'}
          </span>
        </p>

        {freshClientToken && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-4 space-y-3">
            <p className="text-xs font-medium text-emerald-300">
              Copy this token or loadstring now — the token will never be displayed again.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <code className="flex-1 rounded-lg border border-[#41474C] bg-[#0F1016] px-3 py-2 text-xs font-mono text-[#F2F1ED] break-all">
                {freshClientToken}
              </code>
              <Button variant="secondary" size="sm" onClick={() => void handleCopyToken()} className="whitespace-nowrap">
                {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? 'Copied' : 'Copy token'}</span>
              </Button>
            </div>
            {readyLoadstring && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-emerald-500/20">
                <code className="flex-1 rounded-lg border border-[#41474C] bg-[#0F1016] px-3 py-2 text-xs font-mono text-emerald-200 break-all">
                  {readyLoadstring}
                </code>
                <Button variant="primary" size="sm" onClick={() => void handleCopyReadyLoadstring()} className="whitespace-nowrap">
                  {copiedLoadstring ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLoadstring ? 'Copied' : 'Copy loadstring'}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* MCP Server Bearer Token */}
      <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-4')}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#41474C]/45">
          <div>
            <h2 className="text-base font-semibold text-[#F2F1ED] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#A3ABB8]" />
              <span>MCP Server Access (ChatGPT / AI Clients)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#747A87]">
              Supports OAuth auto-discovery (ChatGPT prompts for your MCP token) and direct Bearer token auth. Only a SHA-256 hash is stored server-side.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={rotatingMcp}
            onClick={() => void handleRotateMcpToken()}
            className="whitespace-nowrap self-start sm:self-auto"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{credentials.hasMcpToken ? 'Rotate MCP token' : 'Generate MCP token'}</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
          <div className={cn(BRIDGE_SURFACE_CLASS, 'px-3.5 py-2.5')}>
            <span className="text-[#747A87] block mb-1">Endpoint URL</span>
            <span className="text-[#F2F1ED] break-all">{mcpUrl || 'Loading...'}</span>
          </div>
          <div className={cn(BRIDGE_SURFACE_CLASS, 'px-3.5 py-2.5')}>
            <span className="text-[#747A87] block mb-1">Bearer token status</span>
            <span className="text-[#F2F1ED]">
              {credentials.hasMcpToken
                ? `Active (${credentials.mcpTokenPreview || 'configured'})`
                : 'Not generated yet'}
            </span>
          </div>
        </div>

        {freshMcpToken && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-4 space-y-2.5">
            <p className="text-xs font-medium text-emerald-300">
              Copy this MCP bearer token now — it will never be displayed again.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <code className="flex-1 rounded-lg border border-[#41474C] bg-[#0F1016] px-3 py-2 text-xs font-mono text-[#F2F1ED] break-all">
                {freshMcpToken}
              </code>
              <Button variant="secondary" size="sm" onClick={() => void handleCopyMcpToken()} className="whitespace-nowrap">
                {copiedMcpToken ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedMcpToken ? 'Copied' : 'Copy token'}</span>
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
