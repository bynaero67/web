import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { fortressStore } from '../db/fortress-store.ts';
import {
  createRateLimiter,
  getAuthBaseUrl,
  type AuthenticatedRequest,
} from './auth.ts';

export type RbxBridgeConnectionState =
  | 'connected'
  | 'waiting'
  | 'disconnected'
  | 'error'
  | 'unconfigured';

export type RbxBridgeLogLevel = 'success' | 'info' | 'warning' | 'error';

export type RbxBridgeLogEventType =
  | 'bridge_connected'
  | 'bridge_disconnected'
  | 'bridge_check_failed'
  | 'client_authenticated'
  | 'session_started'
  | 'session_disconnected'
  | 'request_received'
  | 'request_completed'
  | 'request_failed'
  | 'heartbeat_received'
  | 'config_updated'
  | 'token_rotated';

export interface RbxBridgeSessionRecord {
  id: string;
  robloxUsername: string | null;
  robloxUserId: number | null;
  gameName: string | null;
  placeId: number | null;
  executorName: string | null;
  clientIdMasked: string;
  status: 'connected' | 'stale' | 'disconnected';
  source: 'native_handshake' | 'external_server';
  connectedAt: string;
  lastHeartbeatAt: string;
  disconnectedAt: string | null;
  requestCount: number;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface RbxBridgeActivityLog {
  id: string;
  timestamp: string;
  eventType: RbxBridgeLogEventType;
  level: RbxBridgeLogLevel;
  status: string;
  description: string;
  sessionId?: string | null;
}

export interface RbxBridgeConfig {
  serverUrl: string;
  healthPath: string;
  sessionsPath: string;
  autoRefresh: boolean;
  refreshIntervalSeconds: number;
  heartbeatTimeoutSeconds: number;
  retryAttempts: number;
  retryDelaySeconds: number;
  protocol: string;
  clientIdentifier: string;
}

interface PersistedBridgeState {
  sessions: RbxBridgeSessionRecord[];
  logs: RbxBridgeActivityLog[];
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  lastHeartbeatAt: string | null;
  lastCommunicationAt: string | null;
  lastExternalCheckAt: string | null;
  lastExternalHealthy: boolean | null;
  lastExternalHttpStatus: number | null;
  lastExternalLatencyMs: number | null;
  lastExternalError: string | null;
  connectedSinceAt: string | null;
}

const INTEGRATION_KEY = 'rbx_bridge';
const CONFIG_SECRET_NAME = 'RBX_BRIDGE_CONFIG';
const AUTH_TOKEN_SECRET_NAME = 'RBX_BRIDGE_AUTH_TOKEN';
const CLIENT_TOKEN_HASH_NAME = 'RBX_BRIDGE_CLIENT_TOKEN_HASH';
const CLIENT_TOKEN_PREVIEW_NAME = 'RBX_BRIDGE_CLIENT_TOKEN_PREVIEW';
const STATE_SECRET_NAME = 'RBX_BRIDGE_RUNTIME_STATE';

const MAX_SESSIONS = 100;
const MAX_LOGS = 200;
const PROCESS_BOOT_AT = Date.now();

const DEFAULT_CONFIG: RbxBridgeConfig = {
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

const EMPTY_STATE: PersistedBridgeState = {
  sessions: [],
  logs: [],
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  lastHeartbeatAt: null,
  lastCommunicationAt: null,
  lastExternalCheckAt: null,
  lastExternalHealthy: null,
  lastExternalHttpStatus: null,
  lastExternalLatencyMs: null,
  lastExternalError: null,
  connectedSinceAt: null,
};

let stateCache: PersistedBridgeState | null = null;
let lastStatePersistMs = 0;

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ba.length === 0 || ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function maskTokenPreview(token: string): string {
  const clean = token.trim();
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

function maskClientId(raw: string): string {
  const clean = raw.trim();
  if (!clean) return 'unidentified';
  if (clean.length <= 6) return `${clean.slice(0, 2)}•••`;
  return `${clean.slice(0, 4)}•••${clean.slice(-3)}`;
}

function sanitizeText(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function sanitizePositiveInt(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

function normalizeRelativePath(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('://') || trimmed.startsWith('//')) return fallback;
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.slice(0, 120);
}

export function validateExternalBridgeUrl(
  raw: string
): { valid: true; url: URL } | { valid: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, reason: 'Bridge server URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid full URL (for example, https://bridge.example.com).' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only https:// or http:// URLs are allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { valid: false, reason: 'Private, loopback, and metadata addresses are blocked for security.' };
  }
  return { valid: true, url: parsed };
}

async function loadConfig(): Promise<RbxBridgeConfig> {
  const raw = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, CONFIG_SECRET_NAME)
    .catch(() => null);
  if (!raw) return { ...DEFAULT_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<RbxBridgeConfig>;
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl.trim().replace(/\/+$/, '') : '',
      healthPath: normalizeRelativePath(parsed.healthPath, '/health'),
      sessionsPath: normalizeRelativePath(parsed.sessionsPath, ''),
      autoRefresh: parsed.autoRefresh !== false,
      refreshIntervalSeconds: Math.min(300, Math.max(5, Number(parsed.refreshIntervalSeconds) || 15)),
      heartbeatTimeoutSeconds: Math.min(600, Math.max(30, Number(parsed.heartbeatTimeoutSeconds) || 90)),
      retryAttempts: Math.min(
        10,
        Math.max(0, Number.isFinite(Number(parsed.retryAttempts)) && parsed.retryAttempts !== undefined ? Number(parsed.retryAttempts) : 3)
      ),
      retryDelaySeconds: Math.min(60, Math.max(1, Number(parsed.retryDelaySeconds) || 5)),
      protocol: sanitizeText(parsed.protocol, 40) || 'HTTPS / JSON',
      clientIdentifier: sanitizeText(parsed.clientIdentifier, 64) || 'naero-rbx-client',
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

async function saveConfig(next: RbxBridgeConfig, adminId: string | null): Promise<void> {
  await fortressStore.upsertIntegrationSecret({
    integration: INTEGRATION_KEY,
    keyName: CONFIG_SECRET_NAME,
    label: 'RBX Bridge Configuration',
    category: 'integration',
    valuePlain: JSON.stringify(next),
    isSecret: false,
    updatedByAdminId: adminId,
  });
}

async function loadState(): Promise<PersistedBridgeState> {
  if (stateCache) return stateCache;
  const raw = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, STATE_SECRET_NAME)
    .catch(() => null);
  if (!raw) {
    stateCache = { ...EMPTY_STATE, sessions: [], logs: [] };
    return stateCache;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedBridgeState>;
    stateCache = {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions.slice(0, MAX_SESSIONS) : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, MAX_LOGS) : [],
      totalRequests: Number(parsed.totalRequests) || 0,
      successfulRequests: Number(parsed.successfulRequests) || 0,
      failedRequests: Number(parsed.failedRequests) || 0,
      lastHeartbeatAt: typeof parsed.lastHeartbeatAt === 'string' ? parsed.lastHeartbeatAt : null,
      lastCommunicationAt: typeof parsed.lastCommunicationAt === 'string' ? parsed.lastCommunicationAt : null,
      lastExternalCheckAt: typeof parsed.lastExternalCheckAt === 'string' ? parsed.lastExternalCheckAt : null,
      lastExternalHealthy: typeof parsed.lastExternalHealthy === 'boolean' ? parsed.lastExternalHealthy : null,
      lastExternalHttpStatus: typeof parsed.lastExternalHttpStatus === 'number' ? parsed.lastExternalHttpStatus : null,
      lastExternalLatencyMs: typeof parsed.lastExternalLatencyMs === 'number' ? parsed.lastExternalLatencyMs : null,
      lastExternalError: typeof parsed.lastExternalError === 'string' ? parsed.lastExternalError : null,
      connectedSinceAt: typeof parsed.connectedSinceAt === 'string' ? parsed.connectedSinceAt : null,
    };
    return stateCache;
  } catch {
    stateCache = { ...EMPTY_STATE, sessions: [], logs: [] };
    return stateCache;
  }
}

async function persistState(state: PersistedBridgeState, force = false): Promise<void> {
  stateCache = state;
  const now = Date.now();
  if (!force && now - lastStatePersistMs < 3_000) return;
  lastStatePersistMs = now;
  await fortressStore
    .upsertIntegrationSecret({
      integration: INTEGRATION_KEY,
      keyName: STATE_SECRET_NAME,
      label: 'RBX Bridge Runtime State',
      category: 'integration',
      valuePlain: JSON.stringify({
        ...state,
        sessions: state.sessions.slice(0, MAX_SESSIONS),
        logs: state.logs.slice(0, MAX_LOGS),
      }),
      isSecret: false,
      updatedByAdminId: null,
    })
    .catch(() => {});
}

function appendLog(
  state: PersistedBridgeState,
  entry: Omit<RbxBridgeActivityLog, 'id' | 'timestamp'>
): void {
  state.logs.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (state.logs.length > MAX_LOGS) {
    state.logs = state.logs.slice(0, MAX_LOGS);
  }
}

function refreshSessionLiveness(
  state: PersistedBridgeState,
  heartbeatTimeoutSeconds: number
): RbxBridgeSessionRecord[] {
  const cutoff = Date.now() - heartbeatTimeoutSeconds * 1000;
  for (const s of state.sessions) {
    if (s.source === 'native_handshake' && s.status === 'connected') {
      const lastMs = new Date(s.lastHeartbeatAt).getTime();
      if (!Number.isFinite(lastMs) || lastMs < cutoff) {
        s.status = 'stale';
      }
    }
  }
  return state.sessions;
}

async function runExternalHealthCheck(
  config: RbxBridgeConfig,
  state: PersistedBridgeState
): Promise<{
  checked: boolean;
  healthy: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  error: string | null;
}> {
  if (!config.serverUrl) {
    state.lastExternalHealthy = null;
    state.lastExternalHttpStatus = null;
    state.lastExternalLatencyMs = null;
    state.lastExternalError = null;
    return { checked: false, healthy: false, httpStatus: null, latencyMs: null, error: null };
  }

  const check = validateExternalBridgeUrl(config.serverUrl);
  if (!check.valid) {
    state.lastExternalCheckAt = new Date().toISOString();
    state.lastExternalHealthy = false;
    state.lastExternalHttpStatus = null;
    state.lastExternalLatencyMs = null;
    state.lastExternalError = check.reason;
    state.failedRequests += 1;
    state.totalRequests += 1;
    appendLog(state, {
      eventType: 'bridge_check_failed',
      level: 'error',
      status: 'blocked',
      description: `Bridge URL rejected: ${check.reason}`,
    });
    await persistState(state, true);
    return { checked: true, healthy: false, httpStatus: null, latencyMs: null, error: check.reason };
  }

  const authToken = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, AUTH_TOKEN_SECRET_NAME)
    .catch(() => null);

  const healthTarget = new URL(config.healthPath || '/', check.url.origin);
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    'User-Agent': 'Naero-Fortress-RBX-Bridge/1.0',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  state.totalRequests += 1;

  try {
    const res = await fetch(healthTarget.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const nowIso = new Date().toISOString();
    state.lastExternalCheckAt = nowIso;
    state.lastExternalHttpStatus = res.status;
    state.lastExternalLatencyMs = latencyMs;

    const ok = res.status >= 200 && res.status < 300;
    if (ok) {
      state.lastExternalHealthy = true;
      state.lastExternalError = null;
      state.lastCommunicationAt = nowIso;
      state.lastHeartbeatAt = nowIso;
      state.successfulRequests += 1;
      if (!state.connectedSinceAt) state.connectedSinceAt = nowIso;
      appendLog(state, {
        eventType: 'bridge_connected',
        level: 'success',
        status: `HTTP ${res.status}`,
        description: `Verified RBX Bridge health check (${latencyMs}ms).`,
      });

      // Optionally pull external sessions ONLY if admin explicitly configured a sessions path
      if (config.sessionsPath) {
        try {
          const sessTarget = new URL(config.sessionsPath, check.url.origin);
          const sessCtrl = new AbortController();
          const sessTimer = setTimeout(() => sessCtrl.abort(), 5000);
          try {
            const sessRes = await fetch(sessTarget.toString(), {
              method: 'GET',
              headers,
              redirect: 'manual',
              signal: sessCtrl.signal,
            });
            if (sessRes.ok) {
              const payload = (await sessRes.json().catch(() => null)) as unknown;
              const rawList = Array.isArray(payload)
                ? payload
                : payload && typeof payload === 'object' && Array.isArray((payload as { sessions?: unknown }).sessions)
                  ? ((payload as { sessions: unknown[] }).sessions)
                  : [];
              const mapped: RbxBridgeSessionRecord[] = [];
              for (const item of rawList.slice(0, MAX_SESSIONS)) {
                if (!item || typeof item !== 'object') continue;
                const rec = item as Record<string, unknown>;
                const id = sanitizeText(rec.id ?? rec.sessionId ?? rec.session_id, 80);
                if (!id) continue;
                mapped.push({
                  id,
                  robloxUsername: sanitizeText(rec.username ?? rec.robloxUsername ?? rec.playerName, 64),
                  robloxUserId: sanitizePositiveInt(rec.userId ?? rec.robloxUserId ?? rec.playerId),
                  gameName: sanitizeText(rec.gameName ?? rec.game ?? rec.experience, 100),
                  placeId: sanitizePositiveInt(rec.placeId ?? rec.place_id),
                  executorName: sanitizeText(rec.executor ?? rec.executorName, 48),
                  clientIdMasked: maskClientId(String(rec.clientId ?? id)),
                  status: String(rec.status || 'connected').toLowerCase() === 'disconnected' ? 'disconnected' : 'connected',
                  source: 'external_server',
                  connectedAt: typeof rec.connectedAt === 'string' ? rec.connectedAt : nowIso,
                  lastHeartbeatAt: typeof rec.lastHeartbeatAt === 'string' ? rec.lastHeartbeatAt : nowIso,
                  disconnectedAt: typeof rec.disconnectedAt === 'string' ? rec.disconnectedAt : null,
                  requestCount: Number(rec.requestCount) || 0,
                });
              }
              const nativeOnly = state.sessions.filter((s) => s.source === 'native_handshake');
              state.sessions = [...mapped, ...nativeOnly].slice(0, MAX_SESSIONS);
            }
          } finally {
            clearTimeout(sessTimer);
          }
        } catch {
          // Optional sessions sync failure must not corrupt health verification result
        }
      }

      await persistState(state, true);
      return { checked: true, healthy: true, httpStatus: res.status, latencyMs, error: null };
    }

    const reason = `Health endpoint returned HTTP ${res.status}.`;
    state.lastExternalHealthy = false;
    state.lastExternalError = reason;
    state.failedRequests += 1;
    appendLog(state, {
      eventType: 'bridge_check_failed',
      level: 'warning',
      status: `HTTP ${res.status}`,
      description: reason,
    });
    await persistState(state, true);
    return { checked: true, healthy: false, httpStatus: res.status, latencyMs, error: reason };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const reason = isAbort
      ? 'Connection timed out after 6 seconds.'
      : 'Unable to reach the configured RBX Bridge server.';
    state.lastExternalCheckAt = new Date().toISOString();
    state.lastExternalHealthy = false;
    state.lastExternalHttpStatus = null;
    state.lastExternalLatencyMs = latencyMs;
    state.lastExternalError = reason;
    state.failedRequests += 1;
    appendLog(state, {
      eventType: 'bridge_check_failed',
      level: 'error',
      status: 'unreachable',
      description: reason,
    });
    await persistState(state, true);
    return { checked: true, healthy: false, httpStatus: null, latencyMs, error: reason };
  } finally {
    clearTimeout(timer);
  }
}

function buildStatusSummary(
  config: RbxBridgeConfig,
  state: PersistedBridgeState,
  meta: { hasAuthToken: boolean; hasClientToken: boolean; clientTokenPreview: string | null }
) {
  const sessions = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds);
  const activeSessions = sessions.filter((s) => s.status === 'connected').length;
  const externalHealthy = Boolean(config.serverUrl && state.lastExternalHealthy === true);
  const nativeConnected = activeSessions > 0;

  let connectionState: RbxBridgeConnectionState;
  let statusLabel: string;
  let subtitle: string;

  if (externalHealthy || nativeConnected) {
    connectionState = 'connected';
    statusLabel = 'CONNECTED';
    subtitle = nativeConnected
      ? 'Your Roblox client is successfully communicating with Naero.'
      : 'Your Roblox bridge server is online and communicating successfully.';
  } else if (config.serverUrl && state.lastExternalHealthy === false) {
    connectionState = 'error';
    statusLabel = 'DISCONNECTED';
    subtitle = state.lastExternalError || 'Unable to verify connection to the configured bridge server.';
  } else if (meta.hasClientToken || config.serverUrl) {
    connectionState = 'waiting';
    statusLabel = 'WAITING FOR CLIENT';
    subtitle = 'Ready for handshake. Run the loader in Roblox or check your bridge server URL.';
  } else {
    connectionState = 'unconfigured';
    statusLabel = 'NOT CONFIGURED';
    subtitle = 'Configure your bridge server URL or generate a client token to connect Roblox.';
  }

  const uptimeAnchor = state.connectedSinceAt ? new Date(state.connectedSinceAt).getTime() : null;
  const uptimeSeconds =
    connectionState === 'connected' && uptimeAnchor && Number.isFinite(uptimeAnchor)
      ? Math.max(0, Math.floor((Date.now() - uptimeAnchor) / 1000))
      : 0;

  const capabilities: Array<{ id: string; label: string; available: boolean; detail: string }> = [
    {
      id: 'handshake',
      label: 'Client Handshake & Heartbeat',
      available: meta.hasClientToken,
      detail: meta.hasClientToken
        ? 'Native Naero handshake endpoint active'
        : 'Generate a client token in Configuration to enable',
    },
    {
      id: 'session_tracking',
      label: 'Live Session Tracking',
      available: true,
      detail: 'Tracks active Roblox clients, heartbeats, and disconnects',
    },
    {
      id: 'external_health',
      label: 'External Bridge Health Monitor',
      available: Boolean(config.serverUrl),
      detail: config.serverUrl
        ? `Monitors ${config.serverUrl}${config.healthPath || '/'}`
        : 'Optional: set an external RBX Bridge server URL',
    },
    {
      id: 'external_sessions',
      label: 'External Session Sync',
      available: Boolean(config.serverUrl && config.sessionsPath),
      detail:
        config.serverUrl && config.sessionsPath
          ? `Syncs from ${config.sessionsPath}`
          : 'Optional: configure a sessions endpoint path',
    },
    {
      id: 'lua_loader',
      label: 'Roblox Lua Status Overlay',
      available: true,
      detail: 'Verified handshake GUI showing real connection state',
    },
  ];

  return {
    state: connectionState,
    connected: connectionState === 'connected',
    statusLabel,
    subtitle,
    activeSessions,
    totalSessions: sessions.length,
    totalRequests: state.totalRequests,
    successfulRequests: state.successfulRequests,
    failedRequests: state.failedRequests,
    uptimeSeconds,
    serverUptimeSeconds: Math.floor((Date.now() - PROCESS_BOOT_AT) / 1000),
    lastHeartbeatAt: state.lastHeartbeatAt,
    lastCommunicationAt: state.lastCommunicationAt,
    lastExternalCheckAt: state.lastExternalCheckAt,
    lastExternalHttpStatus: state.lastExternalHttpStatus,
    lastExternalLatencyMs: state.lastExternalLatencyMs,
    lastExternalError: state.lastExternalError,
    serverUrl: config.serverUrl || null,
    healthPath: config.healthPath,
    protocol: config.protocol,
    clientIdentifierMasked: maskClientId(config.clientIdentifier),
    authenticated: meta.hasAuthToken || meta.hasClientToken,
    hasAuthToken: meta.hasAuthToken,
    hasClientToken: meta.hasClientToken,
    clientTokenPreview: meta.clientTokenPreview,
    capabilities,
    recentLogs: state.logs.slice(0, 6),
  };
}

function escapeLuaString(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n');
}

export function buildRbxBridgeLuaLoader(origin: string, heartbeatSeconds = 25): string {
  const safeOrigin = escapeLuaString(origin.replace(/\/+$/, ''));
  const interval = Math.max(10, Math.min(120, Math.round(heartbeatSeconds)));
  return `-- Naero RBX Bridge Client Loader
-- Replace YOUR_BRIDGE_TOKEN with the token generated in Fortress -> Integrations -> Configuration.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")
local CoreGui = game:GetService("CoreGui")

local BRIDGE_URL = "${safeOrigin}"
local BRIDGE_TOKEN = "YOUR_BRIDGE_TOKEN"
local HEARTBEAT_INTERVAL = ${interval}

local requestFn = request or http_request or (syn and syn.request) or (fluxus and fluxus.request)
if not requestFn then
    warn("[Naero RBX Bridge] Your executor does not expose an HTTP request function.")
    return
end

local localPlayer = Players.LocalPlayer
local parentGui = (pcall(function() return CoreGui.Name end) and CoreGui) or localPlayer:WaitForChild("PlayerGui")

local existing = parentGui:FindFirstChild("NaeroRbxBridgeGui")
if existing then existing:Destroy() end

local gui = Instance.new("ScreenGui")
gui.Name = "NaeroRbxBridgeGui"
gui.ResetOnSpawn = false
gui.Parent = parentGui

local card = Instance.new("Frame")
card.Size = UDim2.new(0, 268, 0, 74)
card.Position = UDim2.new(1, -284, 1, -90)
card.BackgroundColor3 = Color3.fromRGB(15, 16, 22)
card.BorderSizePixel = 0
card.Parent = gui

local corner = Instance.new("UICorner")
corner.CornerRadius = UDim.new(0, 12)
corner.Parent = card

local stroke = Instance.new("UIStroke")
stroke.Color = Color3.fromRGB(65, 71, 76)
stroke.Thickness = 1
stroke.Parent = card

local dot = Instance.new("Frame")
dot.Size = UDim2.new(0, 9, 0, 9)
dot.Position = UDim2.new(0, 16, 0.5, -4)
dot.BackgroundColor3 = Color3.fromRGB(116, 122, 135)
dot.BorderSizePixel = 0
dot.Parent = card

local dotCorner = Instance.new("UICorner")
dotCorner.CornerRadius = UDim.new(1, 0)
dotCorner.Parent = dot

local title = Instance.new("TextLabel")
title.Size = UDim2.new(1, -72, 0, 18)
title.Position = UDim2.new(0, 34, 0, 18)
title.BackgroundTransparency = 1
title.Font = Enum.Font.GothamBold
title.TextSize = 13
title.TextColor3 = Color3.fromRGB(242, 241, 237)
title.TextXAlignment = Enum.TextXAlignment.Left
title.Text = "NAERO"
title.Parent = card

local statusLabel = Instance.new("TextLabel")
statusLabel.Size = UDim2.new(1, -72, 0, 16)
statusLabel.Position = UDim2.new(0, 34, 0, 38)
statusLabel.BackgroundTransparency = 1
statusLabel.Font = Enum.Font.GothamMedium
statusLabel.TextSize = 11
statusLabel.TextColor3 = Color3.fromRGB(163, 171, 184)
statusLabel.TextXAlignment = Enum.TextXAlignment.Left
statusLabel.Text = "CONNECTING..."
statusLabel.Parent = card

local closeBtn = Instance.new("TextButton")
closeBtn.Size = UDim2.new(0, 24, 0, 24)
closeBtn.Position = UDim2.new(1, -34, 0, 10)
closeBtn.BackgroundColor3 = Color3.fromRGB(33, 34, 36)
closeBtn.BorderSizePixel = 0
closeBtn.Font = Enum.Font.GothamBold
closeBtn.TextSize = 12
closeBtn.TextColor3 = Color3.fromRGB(163, 171, 184)
closeBtn.Text = "X"
closeBtn.Parent = card

local closeCorner = Instance.new("UICorner")
closeCorner.CornerRadius = UDim.new(0, 6)
closeCorner.Parent = closeBtn

local active = true
local sessionId = nil

local function setVisualState(text, rgb)
    statusLabel.Text = text
    dot.BackgroundColor3 = rgb
end

local function postJson(endpoint, payload)
    local ok, res = pcall(function()
        return requestFn({
            Url = BRIDGE_URL .. endpoint,
            Method = "POST",
            Headers = {
                ["Content-Type"] = "application/json",
                ["X-Bridge-Key"] = BRIDGE_TOKEN,
            },
            Body = HttpService:JSONEncode(payload),
        })
    end)
    if not ok or not res then return nil end
    local decodedOk, data = pcall(function() return HttpService:JSONDecode(res.Body) end)
    return { statusCode = res.StatusCode or 0, data = decodedOk and data or nil }
end

closeBtn.MouseButton1Click:Connect(function()
    active = false
    if sessionId then
        postJson("/api/rbx-bridge/disconnect", { sessionId = sessionId })
    end
    gui:Destroy()
end)

local handshake = postJson("/api/rbx-bridge/handshake", {
    username = localPlayer and localPlayer.Name or nil,
    userId = localPlayer and localPlayer.UserId or nil,
    placeId = game.PlaceId,
    gameName = tostring(game.Name),
})

if not handshake or handshake.statusCode ~= 200 or not handshake.data or handshake.data.connected ~= true then
    setVisualState("CONNECTION FAILED", Color3.fromRGB(220, 38, 38))
    return
end

sessionId = handshake.data.sessionId
setVisualState("RBX BRIDGE CONNECTED", Color3.fromRGB(34, 197, 94))

task.spawn(function()
    while active and sessionId do
        TweenService:Create(dot, TweenInfo.new(0.7), { BackgroundTransparency = 0.45 }):Play()
        task.wait(0.7)
        TweenService:Create(dot, TweenInfo.new(0.7), { BackgroundTransparency = 0 }):Play()
        task.wait(math.max(1, HEARTBEAT_INTERVAL - 0.7))
        if not active then break end
        local hb = postJson("/api/rbx-bridge/heartbeat", { sessionId = sessionId })
        if hb and hb.statusCode == 200 and hb.data and hb.data.connected == true then
            setVisualState("RBX BRIDGE CONNECTED", Color3.fromRGB(34, 197, 94))
        else
            setVisualState("HEARTBEAT LOST", Color3.fromRGB(217, 119, 6))
        end
    end
end)`;
}

async function verifyClientBridgeToken(req: Request): Promise<boolean> {
  const storedHash = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_HASH_NAME)
    .catch(() => null);
  if (!storedHash) return false;
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerKey = String(req.headers['x-bridge-key'] || '').trim();
  const provided = bearer || headerKey;
  if (!provided || provided.length < 16) return false;
  return safeEqualHex(sha256Hex(provided), storedHash);
}

const bridgeClientLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  keyPrefix: 'rbx-bridge-client',
});

export function createPublicRbxBridgeRouter(): Router {
  const router = Router();

  router.post('/rbx-bridge/handshake', bridgeClientLimiter, async (req: Request, res: Response) => {
    try {
      const authorized = await verifyClientBridgeToken(req);
      if (!authorized) {
        res.status(401).json({ ok: false, connected: false, error: 'Invalid bridge client token.' });
        return;
      }
      const config = await loadConfig();
      const state = await loadState();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const sessionId = sanitizeText(body.sessionId, 80) || crypto.randomUUID();
      const username = sanitizeText(body.username ?? body.robloxUsername, 64);
      const userId = sanitizePositiveInt(body.userId ?? body.robloxUserId);
      const placeId = sanitizePositiveInt(body.placeId);
      const gameName = sanitizeText(body.gameName, 100);
      const executorName = sanitizeText(body.executor ?? body.executorName, 48);

      const existing = state.sessions.find((s) => s.id === sessionId);
      if (existing) {
        existing.status = 'connected';
        existing.lastHeartbeatAt = nowIso;
        existing.disconnectedAt = null;
        existing.requestCount += 1;
        if (username) existing.robloxUsername = username;
        if (userId) existing.robloxUserId = userId;
        if (placeId) existing.placeId = placeId;
        if (gameName) existing.gameName = gameName;
      } else {
        state.sessions.unshift({
          id: sessionId,
          robloxUsername: username,
          robloxUserId: userId,
          gameName,
          placeId,
          executorName,
          clientIdMasked: maskClientId(username || sessionId),
          status: 'connected',
          source: 'native_handshake',
          connectedAt: nowIso,
          lastHeartbeatAt: nowIso,
          disconnectedAt: null,
          requestCount: 1,
        });
        if (state.sessions.length > MAX_SESSIONS) {
          state.sessions = state.sessions.slice(0, MAX_SESSIONS);
        }
      }

      state.totalRequests += 1;
      state.successfulRequests += 1;
      state.lastHeartbeatAt = nowIso;
      state.lastCommunicationAt = nowIso;
      if (!state.connectedSinceAt) state.connectedSinceAt = nowIso;

      appendLog(state, {
        eventType: 'client_authenticated',
        level: 'success',
        status: 'authenticated',
        description: `Roblox client authenticated${username ? ` (${username})` : ''}.`,
        sessionId,
      });
      appendLog(state, {
        eventType: 'session_started',
        level: 'success',
        status: 'connected',
        description: `Session started${gameName ? ` in ${gameName}` : ''}.`,
        sessionId,
      });
      await persistState(state, true);

      res.json({
        ok: true,
        connected: true,
        sessionId,
        heartbeatIntervalSeconds: Math.max(15, Math.min(60, Math.floor(config.heartbeatTimeoutSeconds / 3))),
        serverTime: nowIso,
      });
    } catch (err) {
      console.error('RBX Bridge handshake error:', err);
      res.status(500).json({ ok: false, connected: false, error: 'Handshake failed.' });
    }
  });

  router.post('/rbx-bridge/heartbeat', bridgeClientLimiter, async (req: Request, res: Response) => {
    try {
      const authorized = await verifyClientBridgeToken(req);
      if (!authorized) {
        res.status(401).json({ ok: false, connected: false, error: 'Invalid bridge client token.' });
        return;
      }
      const state = await loadState();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionId = sanitizeText(body.sessionId, 80);
      if (!sessionId) {
        res.status(400).json({ ok: false, connected: false, error: 'sessionId is required.' });
        return;
      }
      const session = state.sessions.find((s) => s.id === sessionId);
      if (!session || session.status === 'disconnected') {
        res.status(404).json({ ok: false, connected: false, error: 'Session is not active.' });
        return;
      }
      const nowIso = new Date().toISOString();
      session.status = 'connected';
      session.lastHeartbeatAt = nowIso;
      session.requestCount += 1;
      state.totalRequests += 1;
      state.successfulRequests += 1;
      state.lastHeartbeatAt = nowIso;
      state.lastCommunicationAt = nowIso;
      appendLog(state, {
        eventType: 'heartbeat_received',
        level: 'info',
        status: 'ok',
        description: `Heartbeat received from ${session.robloxUsername || session.clientIdMasked}.`,
        sessionId,
      });
      await persistState(state, false);
      res.json({ ok: true, connected: true, serverTime: nowIso });
    } catch (err) {
      console.error('RBX Bridge heartbeat error:', err);
      res.status(500).json({ ok: false, connected: false, error: 'Heartbeat failed.' });
    }
  });

  router.post('/rbx-bridge/disconnect', bridgeClientLimiter, async (req: Request, res: Response) => {
    try {
      const authorized = await verifyClientBridgeToken(req);
      if (!authorized) {
        res.status(401).json({ ok: false, error: 'Invalid bridge client token.' });
        return;
      }
      const state = await loadState();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionId = sanitizeText(body.sessionId, 80);
      if (!sessionId) {
        res.status(400).json({ ok: false, error: 'sessionId is required.' });
        return;
      }
      const session = state.sessions.find((s) => s.id === sessionId);
      if (session) {
        session.status = 'disconnected';
        session.disconnectedAt = new Date().toISOString();
        appendLog(state, {
          eventType: 'session_disconnected',
          level: 'warning',
          status: 'disconnected',
          description: `Roblox session disconnected (${session.robloxUsername || session.clientIdMasked}).`,
          sessionId,
        });
        await persistState(state, true);
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('RBX Bridge disconnect error:', err);
      res.status(500).json({ ok: false, error: 'Disconnect failed.' });
    }
  });

  return router;
}

export function registerRbxBridgeAdminRoutes(
  router: Router,
  adminMutationLimiter: ReturnType<typeof createRateLimiter>
): void {
  const getMeta = async () => {
    const [authTok, clientHash, clientPreview] = await Promise.all([
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, AUTH_TOKEN_SECRET_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_HASH_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_PREVIEW_NAME).catch(() => null),
    ]);
    return {
      hasAuthToken: Boolean(authTok),
      authTokenPreview: authTok ? maskTokenPreview(authTok) : null,
      hasClientToken: Boolean(clientHash),
      clientTokenPreview: clientPreview || null,
    };
  };

  router.get('/rbx-bridge/status', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, state, meta] = await Promise.all([loadConfig(), loadState(), getMeta()]);
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildStatusSummary(config, state, meta));
    } catch (err) {
      console.error('RBX Bridge status error:', err);
      res.status(500).json({ error: 'Unable to load RBX Bridge status.' });
    }
  });

  router.post('/rbx-bridge/check', adminMutationLimiter, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, state, meta] = await Promise.all([loadConfig(), loadState(), getMeta()]);
      const checkResult = await runExternalHealthCheck(config, state);
      res.json({
        check: checkResult,
        status: buildStatusSummary(config, state, meta),
      });
    } catch (err) {
      console.error('RBX Bridge check error:', err);
      res.status(500).json({ error: 'Connection check failed.' });
    }
  });

  router.get('/rbx-bridge/sessions', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, state] = await Promise.all([loadConfig(), loadState()]);
      const all = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds);
      const search = String(req.query.search || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      const filtered = all.filter((s) => {
        if (statusFilter && statusFilter !== 'all' && s.status !== statusFilter) return false;
        if (!search) return true;
        return (
          s.id.toLowerCase().includes(search) ||
          (s.robloxUsername || '').toLowerCase().includes(search) ||
          (s.gameName || '').toLowerCase().includes(search) ||
          String(s.robloxUserId || '').includes(search) ||
          String(s.placeId || '').includes(search)
        );
      });
      res.json({ sessions: filtered, total: all.length });
    } catch (err) {
      console.error('RBX Bridge sessions error:', err);
      res.status(500).json({ error: 'Unable to retrieve sessions.' });
    }
  });

  router.get('/rbx-bridge/sessions/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, state] = await Promise.all([loadConfig(), loadState()]);
      const id = decodeURIComponent(String(req.params.id || ''));
      const session = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds).find((s) => s.id === id);
      if (!session) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      res.json({ session });
    } catch {
      res.status(500).json({ error: 'Unable to retrieve session details.' });
    }
  });

  router.post(
    '/rbx-bridge/sessions/:id/disconnect',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const state = await loadState();
        const id = decodeURIComponent(String(req.params.id || ''));
        const session = state.sessions.find((s) => s.id === id);
        if (!session) {
          res.status(404).json({ error: 'Session not found.' });
          return;
        }
        session.status = 'disconnected';
        session.disconnectedAt = new Date().toISOString();
        appendLog(state, {
          eventType: 'session_disconnected',
          level: 'warning',
          status: 'disconnected',
          description: `Disconnected by admin ${req.currentUser?.displayUsername || 'Admin'} (${session.robloxUsername || session.clientIdMasked}).`,
          sessionId: id,
        });
        await persistState(state, true);
        res.json({ ok: true, session });
      } catch {
        res.status(500).json({ error: 'Unable to disconnect session.' });
      }
    }
  );

  router.get('/rbx-bridge/logs', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const state = await loadState();
      const search = String(req.query.search || '').trim().toLowerCase();
      const level = String(req.query.level || '').trim().toLowerCase();
      const type = String(req.query.type || '').trim().toLowerCase();
      const filtered = state.logs.filter((l) => {
        if (level && level !== 'all' && l.level !== level) return false;
        if (type && type !== 'all' && l.eventType !== type) return false;
        if (!search) return true;
        return (
          l.description.toLowerCase().includes(search) ||
          l.eventType.toLowerCase().includes(search) ||
          l.status.toLowerCase().includes(search) ||
          (l.sessionId || '').toLowerCase().includes(search)
        );
      });
      res.json({ logs: filtered, total: state.logs.length });
    } catch {
      res.status(500).json({ error: 'Unable to load activity logs.' });
    }
  });

  router.get('/rbx-bridge/config', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, meta] = await Promise.all([loadConfig(), getMeta()]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        config,
        credentials: {
          hasAuthToken: meta.hasAuthToken,
          authTokenPreview: meta.authTokenPreview,
          hasClientToken: meta.hasClientToken,
          clientTokenPreview: meta.clientTokenPreview,
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to load configuration.' });
    }
  });

  router.put(
    '/rbx-bridge/config',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const rawUrl = typeof body.serverUrl === 'string' ? body.serverUrl.trim().replace(/\/+$/, '') : '';
        if (rawUrl) {
          const check = validateExternalBridgeUrl(rawUrl);
          if (!check.valid) {
            res.status(400).json({ error: check.reason });
            return;
          }
        }
        const nextConfig: RbxBridgeConfig = {
          serverUrl: rawUrl,
          healthPath: normalizeRelativePath(body.healthPath, '/health'),
          sessionsPath: normalizeRelativePath(body.sessionsPath, ''),
          autoRefresh: body.autoRefresh !== false,
          refreshIntervalSeconds: Math.min(300, Math.max(5, Number(body.refreshIntervalSeconds) || 15)),
          heartbeatTimeoutSeconds: Math.min(600, Math.max(30, Number(body.heartbeatTimeoutSeconds) || 90)),
          retryAttempts: Math.min(
            10,
            Math.max(0, body.retryAttempts !== undefined && Number.isFinite(Number(body.retryAttempts)) ? Number(body.retryAttempts) : 3)
          ),
          retryDelaySeconds: Math.min(60, Math.max(1, Number(body.retryDelaySeconds) || 5)),
          protocol: sanitizeText(body.protocol, 40) || 'HTTPS / JSON',
          clientIdentifier: sanitizeText(body.clientIdentifier, 64) || 'naero-rbx-client',
        };
        await saveConfig(nextConfig, req.currentUser!.id);

        if (typeof body.authToken === 'string' && body.authToken.trim()) {
          await fortressStore.upsertIntegrationSecret({
            integration: INTEGRATION_KEY,
            keyName: AUTH_TOKEN_SECRET_NAME,
            label: 'RBX Bridge External Auth Token',
            category: 'credential',
            valuePlain: body.authToken.trim(),
            isSecret: true,
            updatedByAdminId: req.currentUser!.id,
          });
        } else if (body.clearAuthToken === true) {
          await fortressStore.deleteIntegrationSecretByKey(INTEGRATION_KEY, AUTH_TOKEN_SECRET_NAME).catch(() => {});
        }

        const state = await loadState();
        appendLog(state, {
          eventType: 'config_updated',
          level: 'info',
          status: 'saved',
          description: `RBX Bridge configuration updated by ${req.currentUser?.displayUsername || 'Admin'}.`,
        });
        await persistState(state, true);

        const meta = await getMeta();
        res.json({
          saved: true,
          config: nextConfig,
          credentials: {
            hasAuthToken: meta.hasAuthToken,
            authTokenPreview: meta.authTokenPreview,
            hasClientToken: meta.hasClientToken,
            clientTokenPreview: meta.clientTokenPreview,
          },
        });
      } catch (err) {
        console.error('RBX Bridge config save error:', err);
        res.status(500).json({ error: 'Unable to save configuration.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/client-token/rotate',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const plainToken = `nrb_${crypto.randomBytes(24).toString('base64url')}`;
        const preview = maskTokenPreview(plainToken);
        await Promise.all([
          fortressStore.upsertIntegrationSecret({
            integration: INTEGRATION_KEY,
            keyName: CLIENT_TOKEN_HASH_NAME,
            label: 'RBX Bridge Client Token Hash',
            category: 'credential',
            valuePlain: sha256Hex(plainToken),
            isSecret: true,
            updatedByAdminId: req.currentUser!.id,
          }),
          fortressStore.upsertIntegrationSecret({
            integration: INTEGRATION_KEY,
            keyName: CLIENT_TOKEN_PREVIEW_NAME,
            label: 'RBX Bridge Client Token Preview',
            category: 'credential',
            valuePlain: preview,
            isSecret: false,
            updatedByAdminId: req.currentUser!.id,
          }),
        ]);
        const state = await loadState();
        appendLog(state, {
          eventType: 'token_rotated',
          level: 'info',
          status: 'rotated',
          description: `Client handshake token rotated by ${req.currentUser?.displayUsername || 'Admin'}.`,
        });
        await persistState(state, true);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          token: plainToken,
          preview,
        });
      } catch (err) {
        console.error('RBX Bridge token rotate error:', err);
        res.status(500).json({ error: 'Unable to generate client token.' });
      }
    }
  );

  router.get('/rbx-bridge/loader', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const config = await loadConfig();
      const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
      const heartbeatSeconds = Math.max(15, Math.min(60, Math.floor(config.heartbeatTimeoutSeconds / 3)));
      res.json({
        origin,
        endpoints: {
          handshake: `${origin}/api/rbx-bridge/handshake`,
          heartbeat: `${origin}/api/rbx-bridge/heartbeat`,
          disconnect: `${origin}/api/rbx-bridge/disconnect`,
        },
        lua: buildRbxBridgeLuaLoader(origin, heartbeatSeconds),
      });
    } catch {
      res.status(500).json({ error: 'Unable to generate RBX Bridge loader.' });
    }
  });
}
