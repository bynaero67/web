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
  | 'token_rotated'
  | 'loader_ticket_created'
  | 'loader_tickets_revoked';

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
const MCP_TOKEN_HASH_NAME = 'RBX_BRIDGE_MCP_TOKEN_HASH';
const MCP_TOKEN_PREVIEW_NAME = 'RBX_BRIDGE_MCP_TOKEN_PREVIEW';
const STATE_SECRET_NAME = 'RBX_BRIDGE_RUNTIME_STATE';

const MAX_SESSIONS = 100;
const MAX_LOGS = 200;
const MAX_COMMANDS = 200;
const COMMAND_TTL_MS = 5 * 60 * 1000;
const PROCESS_BOOT_AT = Date.now();

export type RbxBridgeCommandAction =
  | 'ping'
  | 'get_player_info'
  | 'get_workspace_summary'
  | 'explore_game'
  | 'notify'
  | 'set_overlay_text'
  | 'execute_lua'
  | 'disconnect';

export interface RbxBridgeCommandRecord {
  id: string;
  sessionId: string;
  action: RbxBridgeCommandAction;
  args: Record<string, unknown>;
  status: 'queued' | 'dispatched' | 'completed' | 'failed';
  createdAt: string;
  dispatchedAt: string | null;
  completedAt: string | null;
  result: unknown;
  error: string | null;
}

const commandStore = new Map<string, RbxBridgeCommandRecord>();
const commandWaiters = new Map<string, Array<(cmd: RbxBridgeCommandRecord) => void>>();

function pruneExpiredCommands(): void {
  const cutoff = Date.now() - COMMAND_TTL_MS;
  for (const [id, cmd] of commandStore.entries()) {
    const createdMs = new Date(cmd.createdAt).getTime();
    if (!Number.isFinite(createdMs) || createdMs < cutoff) {
      commandStore.delete(id);
      commandWaiters.delete(id);
    }
  }
  if (commandStore.size > MAX_COMMANDS) {
    const keys = Array.from(commandStore.keys());
    for (const key of keys.slice(0, commandStore.size - MAX_COMMANDS)) {
      commandStore.delete(key);
      commandWaiters.delete(key);
    }
  }
}

function notifyCommandWaiters(cmd: RbxBridgeCommandRecord): void {
  const list = commandWaiters.get(cmd.id);
  if (!list) return;
  commandWaiters.delete(cmd.id);
  for (const fn of list) {
    try {
      fn(cmd);
    } catch {
      // ignore waiter errors
    }
  }
}

export async function enqueueBridgeCommand(input: {
  sessionId?: string;
  action: RbxBridgeCommandAction;
  args?: Record<string, unknown>;
  actorLabel?: string;
}): Promise<{ ok: true; command: RbxBridgeCommandRecord } | { ok: false; error: string }> {
  pruneExpiredCommands();
  const [config, state] = await Promise.all([loadConfig(), loadState()]);
  const sessions = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds);
  const target = input.sessionId
    ? sessions.find((s) => s.id === input.sessionId)
    : sessions.find((s) => s.status === 'connected');

  if (!target) {
    return {
      ok: false,
      error: input.sessionId
        ? `Session "${input.sessionId}" was not found.`
        : 'No active Roblox session is currently connected.',
    };
  }
  if (target.status === 'disconnected') {
    return { ok: false, error: `Session "${target.id}" is disconnected.` };
  }
  if (target.source !== 'native_handshake') {
    return {
      ok: false,
      error: 'Commands can only be dispatched to sessions connected through the Naero Roblox loader.',
    };
  }

  const cmd: RbxBridgeCommandRecord = {
    id: crypto.randomUUID(),
    sessionId: target.id,
    action: input.action,
    args: input.args && typeof input.args === 'object' ? input.args : {},
    status: 'queued',
    createdAt: new Date().toISOString(),
    dispatchedAt: null,
    completedAt: null,
    result: null,
    error: null,
  };
  commandStore.set(cmd.id, cmd);

  state.totalRequests += 1;
  state.lastCommunicationAt = cmd.createdAt;
  appendLog(state, {
    eventType: 'request_received',
    level: 'info',
    status: 'queued',
    description: `MCP command "${cmd.action}" queued for ${target.robloxUsername || target.clientIdMasked} by ${input.actorLabel || 'MCP client'}.`,
    sessionId: target.id,
  });
  await persistState(state, false);
  return { ok: true, command: cmd };
}

export function waitForBridgeCommandResult(
  commandId: string,
  timeoutMs = 10_000
): Promise<RbxBridgeCommandRecord | null> {
  const existing = commandStore.get(commandId);
  if (!existing) return Promise.resolve(null);
  if (existing.status === 'completed' || existing.status === 'failed') {
    return Promise.resolve(existing);
  }
  const capped = Math.max(500, Math.min(12_000, timeoutMs));
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const list = commandWaiters.get(commandId);
      if (list) {
        commandWaiters.set(
          commandId,
          list.filter((fn) => fn !== onDone)
        );
      }
      resolve(commandStore.get(commandId) ?? null);
    }, capped);

    const onDone = (cmd: RbxBridgeCommandRecord) => {
      clearTimeout(timer);
      resolve(cmd);
    };

    const existingList = commandWaiters.get(commandId) ?? [];
    existingList.push(onDone);
    commandWaiters.set(commandId, existingList);
  });
}

export function getBridgeCommand(commandId: string): RbxBridgeCommandRecord | null {
  pruneExpiredCommands();
  return commandStore.get(commandId) ?? null;
}

export async function getBridgeStatusSnapshot(mcpTokenConfigured = true) {
  const [config, state, authTok, clientHash, clientPreview, mcpHash, mcpPreview] = await Promise.all([
    loadConfig(),
    loadState(),
    fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, AUTH_TOKEN_SECRET_NAME).catch(() => null),
    fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_HASH_NAME).catch(() => null),
    fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_PREVIEW_NAME).catch(() => null),
    fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, MCP_TOKEN_HASH_NAME).catch(() => null),
    fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, MCP_TOKEN_PREVIEW_NAME).catch(() => null),
  ]);
  return buildStatusSummary(config, state, {
    hasAuthToken: Boolean(authTok),
    hasClientToken: Boolean(clientHash),
    clientTokenPreview: clientPreview || null,
    hasMcpToken: mcpTokenConfigured && Boolean(mcpHash),
    mcpTokenPreview: mcpPreview || null,
  });
}

export async function listBridgeSessions(statusFilter?: string): Promise<RbxBridgeSessionRecord[]> {
  const [config, state] = await Promise.all([loadConfig(), loadState()]);
  const all = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds);
  const filter = (statusFilter || '').trim().toLowerCase();
  if (!filter || filter === 'all') return all;
  return all.filter((s) => s.status === filter);
}

export async function listBridgeLogs(options?: {
  level?: string;
  limit?: number;
}): Promise<RbxBridgeActivityLog[]> {
  const state = await loadState();
  const level = (options?.level || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(100, Number(options?.limit) || 25));
  const filtered = level && level !== 'all' ? state.logs.filter((l) => l.level === level) : state.logs;
  return filtered.slice(0, limit);
}

export async function disconnectBridgeSessionById(
  sessionId: string,
  actorLabel = 'MCP client'
): Promise<{ ok: true; session: RbxBridgeSessionRecord } | { ok: false; error: string }> {
  const state = await loadState();
  const session = state.sessions.find((s) => s.id === sessionId);
  if (!session) {
    return { ok: false, error: `Session "${sessionId}" was not found.` };
  }
  session.status = 'disconnected';
  session.disconnectedAt = new Date().toISOString();
  appendLog(state, {
    eventType: 'session_disconnected',
    level: 'warning',
    status: 'disconnected',
    description: `Disconnected by ${actorLabel} (${session.robloxUsername || session.clientIdMasked}).`,
    sessionId,
  });
  await persistState(state, true);
  return { ok: true, session };
}

export async function verifyMcpTokenPlain(provided: string): Promise<boolean> {
  const clean = provided.trim();
  if (!clean || clean.length < 16) return false;
  const storedHash = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, MCP_TOKEN_HASH_NAME)
    .catch(() => null);
  if (!storedHash) return false;
  return safeEqualHex(sha256Hex(clean), storedHash);
}

export async function verifyMcpBearerToken(req: Request): Promise<boolean> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerKey = String(req.headers['x-mcp-token'] || '').trim();
  const provided = bearer || headerKey;
  return verifyMcpTokenPlain(provided);
}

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
  meta: {
    hasAuthToken: boolean;
    hasClientToken: boolean;
    clientTokenPreview: string | null;
    hasMcpToken?: boolean;
    mcpTokenPreview?: string | null;
  }
) {
  const sessions = refreshSessionLiveness(state, config.heartbeatTimeoutSeconds);
  const activeSessionRecord = sessions.find((s) => s.status === 'connected') ?? null;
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
      id: 'mcp_server',
      label: 'MCP Server (ChatGPT / AI Tools)',
      available: Boolean(meta.hasMcpToken),
      detail: meta.hasMcpToken
        ? 'Streamable HTTP MCP endpoint (/api/mcp) ready with bearer auth'
        : 'Generate an MCP token in Configuration to connect AI clients',
    },
    {
      id: 'handshake',
      label: 'Client Handshake & Command Queue',
      available: meta.hasClientToken,
      detail: meta.hasClientToken
        ? 'Loadstring loader, polling, and heartbeat active'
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
      id: 'lua_loader',
      label: 'Roblox Loadstring Overlay',
      available: true,
      detail: 'One-line loadstring with verified CONNECTED status GUI',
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
    authenticated: meta.hasAuthToken || meta.hasClientToken || Boolean(meta.hasMcpToken),
    hasAuthToken: meta.hasAuthToken,
    hasClientToken: meta.hasClientToken,
    clientTokenPreview: meta.clientTokenPreview,
    hasMcpToken: Boolean(meta.hasMcpToken),
    mcpTokenPreview: meta.mcpTokenPreview ?? null,
    activeSession: activeSessionRecord
      ? {
          id: activeSessionRecord.id,
          robloxUsername: activeSessionRecord.robloxUsername,
          robloxUserId: activeSessionRecord.robloxUserId,
          gameName: activeSessionRecord.gameName,
          placeId: activeSessionRecord.placeId,
          executorName: activeSessionRecord.executorName,
          lastHeartbeatAt: activeSessionRecord.lastHeartbeatAt,
        }
      : null,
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

export function buildRbxBridgeLuaLoader(
  origin: string,
  heartbeatSeconds = 25,
  clientToken = 'EPHEMERAL_SESSION_TOKEN'
): string {
  const safeOrigin = escapeLuaString(origin.replace(/\/+$/, ''));
  const safeToken = escapeLuaString(clientToken);
  const interval = Math.max(10, Math.min(120, Math.round(heartbeatSeconds)));
  return `-- Naero RBX Bridge + MCP Client Loader (Protected Session)
-- Loaded via single-use ticket: loadstring(game:HttpGet("${safeOrigin}/api/rbx-bridge/loader.lua?t=ONE_TIME_TICKET"))()

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local StarterGui = game:GetService("StarterGui")
local TweenService = game:GetService("TweenService")
local CoreGui = game:GetService("CoreGui")

local BRIDGE_URL = "${safeOrigin}"
local BRIDGE_TOKEN = "${safeToken}"
local HEARTBEAT_INTERVAL = ${interval}
local POLL_INTERVAL = 2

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
gui.IgnoreGuiInset = false
gui.DisplayOrder = 999
gui.Parent = parentGui

local card = Instance.new("Frame")
card.Name = "StatusPill"
card.AnchorPoint = Vector2.new(0.5, 0)
card.Size = UDim2.new(0, 196, 0, 30)
card.Position = UDim2.new(0.5, 0, 0, 8)
card.BackgroundColor3 = Color3.fromRGB(13, 14, 18)
card.BackgroundTransparency = 0.08
card.BorderSizePixel = 0
card.Parent = gui

local corner = Instance.new("UICorner")
corner.CornerRadius = UDim.new(0, 8)
corner.Parent = card

local stroke = Instance.new("UIStroke")
stroke.Color = Color3.fromRGB(56, 59, 66)
stroke.Thickness = 1
stroke.Transparency = 0.2
stroke.Parent = card

local dot = Instance.new("Frame")
dot.Size = UDim2.new(0, 7, 0, 7)
dot.AnchorPoint = Vector2.new(0, 0.5)
dot.Position = UDim2.new(0, 10, 0.5, 0)
dot.BackgroundColor3 = Color3.fromRGB(116, 122, 135)
dot.BorderSizePixel = 0
dot.Parent = card

local dotCorner = Instance.new("UICorner")
dotCorner.CornerRadius = UDim.new(1, 0)
dotCorner.Parent = dot

local title = Instance.new("TextLabel")
title.Size = UDim2.new(0, 42, 1, 0)
title.Position = UDim2.new(0, 22, 0, 0)
title.BackgroundTransparency = 1
title.Font = Enum.Font.GothamBold
title.TextSize = 10
title.TextColor3 = Color3.fromRGB(242, 241, 237)
title.TextXAlignment = Enum.TextXAlignment.Left
title.TextYAlignment = Enum.TextYAlignment.Center
title.Text = "NAERO"
title.Parent = card

local divider = Instance.new("Frame")
divider.Size = UDim2.new(0, 1, 0, 12)
divider.AnchorPoint = Vector2.new(0, 0.5)
divider.Position = UDim2.new(0, 64, 0.5, 0)
divider.BackgroundColor3 = Color3.fromRGB(56, 59, 66)
divider.BorderSizePixel = 0
divider.Parent = card

local statusLabel = Instance.new("TextLabel")
statusLabel.Size = UDim2.new(1, -98, 1, 0)
statusLabel.Position = UDim2.new(0, 71, 0, 0)
statusLabel.BackgroundTransparency = 1
statusLabel.Font = Enum.Font.GothamMedium
statusLabel.TextSize = 9
statusLabel.TextColor3 = Color3.fromRGB(163, 171, 184)
statusLabel.TextXAlignment = Enum.TextXAlignment.Left
statusLabel.TextYAlignment = Enum.TextYAlignment.Center
statusLabel.TextTruncate = Enum.TextTruncate.AtEnd
statusLabel.Text = "CONNECTING..."
statusLabel.Parent = card

local closeBtn = Instance.new("TextButton")
closeBtn.Size = UDim2.new(0, 18, 0, 18)
closeBtn.AnchorPoint = Vector2.new(1, 0.5)
closeBtn.Position = UDim2.new(1, -6, 0.5, 0)
closeBtn.BackgroundColor3 = Color3.fromRGB(28, 30, 36)
closeBtn.BorderSizePixel = 0
closeBtn.Font = Enum.Font.GothamBold
closeBtn.TextSize = 10
closeBtn.TextColor3 = Color3.fromRGB(163, 171, 184)
closeBtn.Text = "×"
closeBtn.Parent = card

local closeCorner = Instance.new("UICorner")
closeCorner.CornerRadius = UDim.new(0, 5)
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

local function shutdown()
    if not active then return end
    active = false
    if sessionId then
        postJson("/api/rbx-bridge/disconnect", { sessionId = sessionId })
    end
    gui:Destroy()
end

closeBtn.MouseButton1Click:Connect(shutdown)

local function handleCommand(cmd)
    local action = cmd.action
    local args = type(cmd.args) == "table" and cmd.args or {}

    if action == "ping" then
        return true, { pong = true, time = os.time(), placeId = game.PlaceId }
    elseif action == "get_player_info" then
        local char = localPlayer and localPlayer.Character
        local hum = char and char:FindFirstChildOfClass("Humanoid")
        local root = char and char:FindFirstChild("HumanoidRootPart")
        local pos = root and root.Position
        return true, {
            username = localPlayer and localPlayer.Name or nil,
            displayName = localPlayer and localPlayer.DisplayName or nil,
            userId = localPlayer and localPlayer.UserId or nil,
            team = localPlayer and localPlayer.Team and localPlayer.Team.Name or nil,
            health = hum and hum.Health or nil,
            maxHealth = hum and hum.MaxHealth or nil,
            position = pos and { x = pos.X, y = pos.Y, z = pos.Z } or nil,
            placeId = game.PlaceId,
            jobId = game.JobId,
        }
    elseif action == "get_workspace_summary" then
        local names = {}
        for _, p in ipairs(Players:GetPlayers()) do
            table.insert(names, p.Name)
        end
        return true, {
            gameName = tostring(game.Name),
            placeId = game.PlaceId,
            playerCount = #names,
            players = names,
            workspaceChildren = #workspace:GetChildren(),
        }
    elseif action == "notify" then
        local nTitle = tostring(args.title or "Naero RBX Bridge")
        local nText = tostring(args.text or "Notification from MCP")
        local dur = tonumber(args.duration) or 4
        local ok = pcall(function()
            StarterGui:SetCore("SendNotification", { Title = nTitle, Text = nText, Duration = dur })
        end)
        return ok, { notified = ok }
    elseif action == "set_overlay_text" then
        local txt = tostring(args.text or "RBX BRIDGE CONNECTED")
        statusLabel.Text = txt:sub(1, 40)
        return true, { text = statusLabel.Text }
    elseif action == "execute_lua" then
        local code = tostring(args.code or "")
        if #code == 0 then return false, "No Lua code provided" end
        local fn, compileErr = (loadstring or load)(code)
        if not fn then return false, tostring(compileErr) end
        local runOk, runRes = pcall(fn)
        if not runOk then return false, tostring(runRes) end
        return true, { output = tostring(runRes) }
    elseif action == "explore_game" then
        local maxDepth = math.max(1, math.min(4, tonumber(args.maxDepth) or 3))
        local maxNodes = math.max(40, math.min(260, tonumber(args.maxNodes) or 180))
        local nodeCount = 0
        local remotes = {}
        local tools = {}
        local function scan(inst, depth)
            if nodeCount >= maxNodes then return nil end
            nodeCount = nodeCount + 1
            local cls = inst.ClassName
            local node = { name = inst.Name, class = cls }
            if (cls == "RemoteEvent" or cls == "RemoteFunction" or cls == "BindableEvent" or cls == "UnreliableRemoteEvent") and #remotes < 60 then
                table.insert(remotes, { name = inst.Name, class = cls, path = inst:GetFullName() })
            elseif cls == "Tool" and #tools < 40 then
                table.insert(tools, { name = inst.Name, path = inst:GetFullName() })
            end
            if depth < maxDepth and nodeCount < maxNodes then
                local kids = {}
                local okKids, children = pcall(function() return inst:GetChildren() end)
                if okKids then
                    for i, ch in ipairs(children) do
                        if nodeCount >= maxNodes or i > 18 then break end
                        local sub = scan(ch, depth + 1)
                        if sub then table.insert(kids, sub) end
                    end
                end
                if #kids > 0 then node.children = kids end
            end
            return node
        end
        local serviceNames = { "Workspace", "ReplicatedStorage", "StarterGui", "StarterPack", "Players", "Teams", "Lighting", "StarterPlayer" }
        local services = {}
        for _, svcName in ipairs(serviceNames) do
            local okSvc, svc = pcall(function() return game:GetService(svcName) end)
            if okSvc and svc then
                services[svcName] = scan(svc, 0)
            end
        end
        local teamsList = {}
        pcall(function()
            for _, t in ipairs(game:GetService("Teams"):GetChildren()) do
                table.insert(teamsList, t.Name)
            end
        end)
        local resolvedName = tostring(game.Name)
        pcall(function()
            local info = game:GetService("MarketplaceService"):GetProductInfo(game.PlaceId)
            if info and info.Name then resolvedName = tostring(info.Name) end
        end)
        return true, {
            gameName = resolvedName,
            placeId = game.PlaceId,
            jobId = game.JobId,
            executor = (type(identifyexecutor) == "function" and identifyexecutor()) or (type(getexecutorname) == "function" and getexecutorname()) or "Unknown",
            playerCount = #Players:GetPlayers(),
            nodeCount = nodeCount,
            remotes = remotes,
            tools = tools,
            teams = teamsList,
            services = services,
        }
    elseif action == "disconnect" then
        task.delay(0.25, shutdown)
        return true, { disconnecting = true }
    end

    return false, "Unsupported action: " .. tostring(action)
end

local detectedExecutor = "Unknown"
pcall(function()
    if type(identifyexecutor) == "function" then
        local name = identifyexecutor()
        if type(name) == "string" and #name > 0 then detectedExecutor = name end
    elseif type(getexecutorname) == "function" then
        local name = getexecutorname()
        if type(name) == "string" and #name > 0 then detectedExecutor = name end
    end
end)

local detectedGameName = tostring(game.Name)
pcall(function()
    local info = game:GetService("MarketplaceService"):GetProductInfo(game.PlaceId)
    if info and type(info.Name) == "string" and #info.Name > 0 then
        detectedGameName = info.Name
    end
end)

local handshake = postJson("/api/rbx-bridge/handshake", {
    username = localPlayer and localPlayer.Name or nil,
    userId = localPlayer and localPlayer.UserId or nil,
    placeId = game.PlaceId,
    gameName = detectedGameName,
    executor = detectedExecutor,
})

if not handshake or handshake.statusCode ~= 200 or not handshake.data or handshake.data.connected ~= true then
    setVisualState("FAILED", Color3.fromRGB(220, 38, 38))
    return
end

sessionId = handshake.data.sessionId
setVisualState("CONNECTED", Color3.fromRGB(34, 197, 94))

task.spawn(function()
    local elapsed = 0
    while active and sessionId do
        TweenService:Create(dot, TweenInfo.new(0.6), { BackgroundTransparency = 0.45 }):Play()
        task.wait(0.6)
        TweenService:Create(dot, TweenInfo.new(0.6), { BackgroundTransparency = 0 }):Play()
        task.wait(math.max(0.4, POLL_INTERVAL - 0.6))
        if not active then break end

        local poll = postJson("/api/rbx-bridge/poll", { sessionId = sessionId })
        if poll and poll.statusCode == 200 and poll.data and type(poll.data.commands) == "table" then
            for _, cmd in ipairs(poll.data.commands) do
                local ok, out = handleCommand(cmd)
                postJson("/api/rbx-bridge/result", {
                    sessionId = sessionId,
                    commandId = cmd.id,
                    ok = ok,
                    result = ok and out or nil,
                    error = (not ok) and tostring(out) or nil,
                })
            end
        end

        elapsed = elapsed + POLL_INTERVAL
        if elapsed >= HEARTBEAT_INTERVAL then
            elapsed = 0
            local hb = postJson("/api/rbx-bridge/heartbeat", { sessionId = sessionId })
            if hb and hb.statusCode == 200 and hb.data and hb.data.connected == true then
                setVisualState("CONNECTED", Color3.fromRGB(34, 197, 94))
            else
                setVisualState("LOST", Color3.fromRGB(217, 119, 6))
            end
        end
    end
end)`;
}

const BOOTSTRAP_TICKET_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_BOOTSTRAP_TICKETS = 25;
const EPHEMERAL_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const MAX_EPHEMERAL_SESSIONS = 40;

interface BootstrapTicketRecord {
  hash: string;
  createdAtMs: number;
  expiresAtMs: number;
  createdBy: string;
}

interface EphemeralSessionTokenRecord {
  hash: string;
  createdAtMs: number;
  expiresAtMs: number;
}

const bootstrapTickets: BootstrapTicketRecord[] = [];
const ephemeralSessionTokens: EphemeralSessionTokenRecord[] = [];

function pruneTokenStores(nowMs = Date.now()): void {
  for (let i = bootstrapTickets.length - 1; i >= 0; i -= 1) {
    if (bootstrapTickets[i].expiresAtMs <= nowMs) bootstrapTickets.splice(i, 1);
  }
  for (let i = ephemeralSessionTokens.length - 1; i >= 0; i -= 1) {
    if (ephemeralSessionTokens[i].expiresAtMs <= nowMs) ephemeralSessionTokens.splice(i, 1);
  }
}

function mintBootstrapTicket(createdBy: string): { ticket: string; expiresAt: string } {
  const nowMs = Date.now();
  pruneTokenStores(nowMs);
  const ticket = `bt_${crypto.randomBytes(24).toString('hex')}`;
  const expiresAtMs = nowMs + BOOTSTRAP_TICKET_TTL_MS;
  bootstrapTickets.unshift({
    hash: sha256Hex(ticket),
    createdAtMs: nowMs,
    expiresAtMs,
    createdBy,
  });
  if (bootstrapTickets.length > MAX_BOOTSTRAP_TICKETS) {
    bootstrapTickets.length = MAX_BOOTSTRAP_TICKETS;
  }
  return { ticket, expiresAt: new Date(expiresAtMs).toISOString() };
}

function consumeBootstrapTicket(rawTicket: string): boolean {
  if (!rawTicket || !rawTicket.startsWith('bt_') || rawTicket.length < 32) return false;
  const nowMs = Date.now();
  pruneTokenStores(nowMs);
  const providedHash = sha256Hex(rawTicket);
  const idx = bootstrapTickets.findIndex((t) => safeEqualHex(providedHash, t.hash));
  if (idx === -1) return false;
  // Atomically burn ticket on first valid fetch so leaked URLs cannot be reused.
  bootstrapTickets.splice(idx, 1);
  return true;
}

function mintEphemeralSessionToken(): string {
  const nowMs = Date.now();
  pruneTokenStores(nowMs);
  const token = `bs_${crypto.randomBytes(24).toString('hex')}`;
  ephemeralSessionTokens.unshift({
    hash: sha256Hex(token),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + EPHEMERAL_SESSION_TTL_MS,
  });
  if (ephemeralSessionTokens.length > MAX_EPHEMERAL_SESSIONS) {
    ephemeralSessionTokens.length = MAX_EPHEMERAL_SESSIONS;
  }
  return token;
}

function verifyEphemeralSessionToken(rawToken: string): boolean {
  if (!rawToken || !rawToken.startsWith('bs_') || rawToken.length < 32) return false;
  const nowMs = Date.now();
  pruneTokenStores(nowMs);
  const providedHash = sha256Hex(rawToken);
  return ephemeralSessionTokens.some((t) => safeEqualHex(providedHash, t.hash));
}

function revokeEphemeralSessionToken(rawToken: string): void {
  if (!rawToken || !rawToken.startsWith('bs_')) return;
  const providedHash = sha256Hex(rawToken);
  const idx = ephemeralSessionTokens.findIndex((t) => safeEqualHex(providedHash, t.hash));
  if (idx !== -1) ephemeralSessionTokens.splice(idx, 1);
}

function extractClientBridgeToken(req: Request, allowQueryKey = false): string {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerKey = String(req.headers['x-bridge-key'] || '').trim();
  const queryKey = allowQueryKey && typeof req.query.key === 'string' ? req.query.key.trim() : '';
  return bearer || headerKey || queryKey;
}

async function verifyClientBridgeToken(req: Request, allowQueryKey = false): Promise<string | null> {
  const provided = extractClientBridgeToken(req, allowQueryKey);
  if (!provided || provided.length < 16) return null;

  // Ephemeral scoped session tokens are header-only (never accepted via URL query string)
  if (!allowQueryKey && provided.startsWith('bs_')) {
    return verifyEphemeralSessionToken(provided) ? provided : null;
  }

  const storedHash = await fortressStore
    .getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_HASH_NAME)
    .catch(() => null);
  if (!storedHash) return null;
  return safeEqualHex(sha256Hex(provided), storedHash) ? provided : null;
}

const bridgeClientLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 120,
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
      revokeEphemeralSessionToken(authorized);
      res.json({ ok: true });
    } catch (err) {
      console.error('RBX Bridge disconnect error:', err);
      res.status(500).json({ ok: false, error: 'Disconnect failed.' });
    }
  });

  router.get('/rbx-bridge/loader.lua', bridgeClientLimiter, async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    try {
      const ticketParam = typeof req.query.t === 'string' ? req.query.t.trim() : '';
      let authorized = false;

      if (ticketParam) {
        authorized = consumeBootstrapTicket(ticketParam);
        if (!authorized) {
          res
            .status(401)
            .send(
              '-- Naero RBX Bridge: ticket expired, invalid, or already used\nwarn("[Naero RBX Bridge] Protected link expired or already used. Copy a fresh loadstring from Fortress.")\nreturn nil\n'
            );
          return;
        }
      } else {
        // Fallback for direct header/legacy token requests; still returns an ephemeral session token inside Lua.
        const verifiedMaster = await verifyClientBridgeToken(req, true);
        authorized = Boolean(verifiedMaster);
      }

      if (!authorized) {
        res
          .status(401)
          .send('-- Naero RBX Bridge: missing or invalid loader authorization\nwarn("[Naero RBX Bridge] Invalid or missing loader authorization.")\nreturn nil\n');
        return;
      }

      const config = await loadConfig();
      const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
      const heartbeatSeconds = Math.max(15, Math.min(60, Math.floor(config.heartbeatTimeoutSeconds / 3)));
      const sessionToken = mintEphemeralSessionToken();
      res.status(200).send(buildRbxBridgeLuaLoader(origin, heartbeatSeconds, sessionToken));
    } catch {
      res.status(500).send('-- Naero RBX Bridge loader unavailable\nreturn nil\n');
    }
  });

  router.post('/rbx-bridge/poll', bridgeClientLimiter, async (req: Request, res: Response) => {
    try {
      const authorized = await verifyClientBridgeToken(req);
      if (!authorized) {
        res.status(401).json({ ok: false, error: 'Invalid bridge client token.' });
        return;
      }
      pruneExpiredCommands();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionId = sanitizeText(body.sessionId, 80);
      if (!sessionId) {
        res.status(400).json({ ok: false, error: 'sessionId is required.' });
        return;
      }
      const state = await loadState();
      const session = state.sessions.find((s) => s.id === sessionId);
      if (!session || session.status === 'disconnected') {
        res.status(404).json({ ok: false, error: 'Session is not active.' });
        return;
      }
      session.lastHeartbeatAt = new Date().toISOString();
      session.status = 'connected';
      state.lastHeartbeatAt = session.lastHeartbeatAt;
      state.lastCommunicationAt = session.lastHeartbeatAt;

      const commands: Array<{ id: string; action: RbxBridgeCommandAction; args: Record<string, unknown> }> = [];
      for (const cmd of commandStore.values()) {
        if (cmd.sessionId === sessionId && cmd.status === 'queued') {
          cmd.status = 'dispatched';
          cmd.dispatchedAt = new Date().toISOString();
          commands.push({ id: cmd.id, action: cmd.action, args: cmd.args });
          if (commands.length >= 10) break;
        }
      }
      res.json({ ok: true, commands });
    } catch {
      res.status(500).json({ ok: false, error: 'Poll failed.' });
    }
  });

  router.post('/rbx-bridge/result', bridgeClientLimiter, async (req: Request, res: Response) => {
    try {
      const authorized = await verifyClientBridgeToken(req);
      if (!authorized) {
        res.status(401).json({ ok: false, error: 'Invalid bridge client token.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const commandId = sanitizeText(body.commandId, 80);
      const sessionId = sanitizeText(body.sessionId, 80);
      if (!commandId || !sessionId) {
        res.status(400).json({ ok: false, error: 'commandId and sessionId are required.' });
        return;
      }
      const cmd = commandStore.get(commandId);
      if (!cmd || cmd.sessionId !== sessionId) {
        res.status(404).json({ ok: false, error: 'Command not found.' });
        return;
      }
      const ok = body.ok === true;
      cmd.status = ok ? 'completed' : 'failed';
      cmd.completedAt = new Date().toISOString();
      cmd.result = ok ? (body.result ?? null) : null;
      cmd.error = ok ? null : (sanitizeText(body.error, 400) || 'Command failed on client.');
      notifyCommandWaiters(cmd);

      const state = await loadState();
      if (ok) state.successfulRequests += 1;
      else state.failedRequests += 1;
      state.lastCommunicationAt = cmd.completedAt;
      appendLog(state, {
        eventType: ok ? 'request_completed' : 'request_failed',
        level: ok ? 'success' : 'error',
        status: ok ? 'completed' : 'failed',
        description: `Command "${cmd.action}" ${ok ? 'completed' : `failed: ${cmd.error}`}.`,
        sessionId,
      });
      await persistState(state, false);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Result submission failed.' });
    }
  });

  return router;
}

export function registerRbxBridgeAdminRoutes(
  router: Router,
  adminMutationLimiter: ReturnType<typeof createRateLimiter>
): void {
  const getMeta = async () => {
    const [authTok, clientHash, clientPreview, mcpHash, mcpPreview] = await Promise.all([
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, AUTH_TOKEN_SECRET_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_HASH_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, CLIENT_TOKEN_PREVIEW_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, MCP_TOKEN_HASH_NAME).catch(() => null),
      fortressStore.getUnsealedIntegrationSecret(INTEGRATION_KEY, MCP_TOKEN_PREVIEW_NAME).catch(() => null),
    ]);
    return {
      hasAuthToken: Boolean(authTok),
      authTokenPreview: authTok ? maskTokenPreview(authTok) : null,
      hasClientToken: Boolean(clientHash),
      clientTokenPreview: clientPreview || null,
      hasMcpToken: Boolean(mcpHash),
      mcpTokenPreview: mcpPreview || null,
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

  router.get('/rbx-bridge/config', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [config, meta] = await Promise.all([loadConfig(), getMeta()]);
      const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        config,
        mcpUrl: `${origin}/api/mcp`,
        loaderUrl: `${origin}/api/rbx-bridge/loader.lua`,
        loadstring: `loadstring(game:HttpGet("${origin}/api/rbx-bridge/loader.lua?key=YOUR_BRIDGE_TOKEN"))()`,
        credentials: {
          hasAuthToken: meta.hasAuthToken,
          authTokenPreview: meta.authTokenPreview,
          hasClientToken: meta.hasClientToken,
          clientTokenPreview: meta.clientTokenPreview,
          hasMcpToken: meta.hasMcpToken,
          mcpTokenPreview: meta.mcpTokenPreview,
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
            hasMcpToken: meta.hasMcpToken,
            mcpTokenPreview: meta.mcpTokenPreview,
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

  router.post(
    '/rbx-bridge/mcp-token/rotate',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const plainToken = `nmcp_${crypto.randomBytes(24).toString('base64url')}`;
        const preview = maskTokenPreview(plainToken);
        await Promise.all([
          fortressStore.upsertIntegrationSecret({
            integration: INTEGRATION_KEY,
            keyName: MCP_TOKEN_HASH_NAME,
            label: 'RBX Bridge MCP Token Hash',
            category: 'credential',
            valuePlain: sha256Hex(plainToken),
            isSecret: true,
            updatedByAdminId: req.currentUser!.id,
          }),
          fortressStore.upsertIntegrationSecret({
            integration: INTEGRATION_KEY,
            keyName: MCP_TOKEN_PREVIEW_NAME,
            label: 'RBX Bridge MCP Token Preview',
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
          description: `MCP server bearer token rotated by ${req.currentUser?.displayUsername || 'Admin'}.`,
        });
        await persistState(state, true);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          token: plainToken,
          preview,
        });
      } catch (err) {
        console.error('RBX Bridge MCP token rotate error:', err);
        res.status(500).json({ error: 'Unable to generate MCP token.' });
      }
    }
  );

  router.get('/rbx-bridge/loader', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const config = await loadConfig();
      const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
      const heartbeatSeconds = Math.max(15, Math.min(60, Math.floor(config.heartbeatTimeoutSeconds / 3)));
      const loaderUrl = `${origin}/api/rbx-bridge/loader.lua`;
      pruneTokenStores();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        origin,
        mcpUrl: `${origin}/api/mcp`,
        loaderUrl,
        loadstring: `loadstring(game:HttpGet("${loaderUrl}?t=ONE_TIME_TICKET"))()`,
        pendingTickets: bootstrapTickets.length,
        activeEphemeralSessions: ephemeralSessionTokens.length,
        endpoints: {
          handshake: `${origin}/api/rbx-bridge/handshake`,
          poll: `${origin}/api/rbx-bridge/poll`,
          result: `${origin}/api/rbx-bridge/result`,
          heartbeat: `${origin}/api/rbx-bridge/heartbeat`,
          disconnect: `${origin}/api/rbx-bridge/disconnect`,
        },
        lua: buildRbxBridgeLuaLoader(origin, heartbeatSeconds),
      });
    } catch {
      res.status(500).json({ error: 'Unable to generate RBX Bridge loader.' });
    }
  });

  router.post(
    '/rbx-bridge/loader-ticket',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
        const loaderUrl = `${origin}/api/rbx-bridge/loader.lua`;
        const { ticket, expiresAt } = mintBootstrapTicket(
          req.currentUser?.displayUsername || req.currentUser?.id || 'Admin'
        );
        const state = await loadState();
        appendLog(state, {
          eventType: 'loader_ticket_created',
          level: 'info',
          status: 'minted',
          description: `Single-use protected loadstring created by ${req.currentUser?.displayUsername || 'Admin'}.`,
        });
        await persistState(state, false);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          loadstring: `loadstring(game:HttpGet("${loaderUrl}?t=${ticket}"))()`,
          expiresAt,
          ttlSeconds: Math.round(BOOTSTRAP_TICKET_TTL_MS / 1000),
          singleUse: true,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Unable to mint protected loadstring ticket.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/loader-ticket/revoke',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const clearedTickets = bootstrapTickets.length;
        const clearedSessions = ephemeralSessionTokens.length;
        bootstrapTickets.length = 0;
        ephemeralSessionTokens.length = 0;
        const state = await loadState();
        appendLog(state, {
          eventType: 'loader_tickets_revoked',
          level: 'warning',
          status: 'revoked',
          description: `Revoked ${clearedTickets} pending link(s) and ${clearedSessions} ephemeral session token(s).`,
        });
        await persistState(state, true);
        res.json({
          ok: true,
          clearedTickets,
          clearedSessions,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Unable to revoke loader tickets.' });
      }
    }
  );
}
