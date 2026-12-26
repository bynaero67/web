import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDefaultTelegramConfig,
  fortressStore,
  type DiscordRequestCategory,
} from '../db/fortress-store.ts';
import type { TelegramBotHostConfig } from '../db/schema.ts';
import {
  isMaskedOrPlaceholderSecret,
  maskSecretPreview,
  unsealSecretText,
} from './fortress-security.ts';
import {
  claimBotKeyFromLink,
  getBotKeyLinkStatus,
  getBotOwnerActiveKey,
  listBotKeyPlans,
  requestBotKeyLink,
} from './bot-key-bridge.ts';
import { NodeTelegramEngine } from './telegram-node-engine.ts';

const TG_BOT_DIR = path.resolve(process.cwd(), 'naero-telegram-bot');
const IPC_PREFIX = '__NAERO_TG_IPC__:';
const MAX_LOG_LINES = 250;
const ALLOWED_ENV_KEY_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const SECRET_ENV_KEY_RE = /(TOKEN|SECRET|PASSWORD|PRIVATE|API_KEY|KEY$)/i;
export const KEEP_TG_SECRET_PLACEHOLDER = '__KEEP_SAVED_SECRET__';

export type TelegramRuntimeState = 'stopped' | 'starting' | 'online' | 'restarting' | 'error';

export interface TelegramLogEntry {
  id: number;
  ts: string;
  stream: 'stdout' | 'stderr' | 'host';
  line: string;
}

export interface TelegramEnvKeySummary {
  name: string;
  configured: boolean;
  maskedValue: string;
  rawValue?: string;
  isSecret: boolean;
}

export interface TelegramEnvSummary {
  hasEnv: boolean;
  valid: boolean;
  validationError: string | null;
  keyCount: number;
  hasToken: boolean;
  tokenPreview: string | null;
  ownerId: string | null;
  channelId: string | null;
  keys: TelegramEnvKeySummary[];
  editableRawEnv: string;
}

interface PendingIpcCall {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface TelegramHostRuntime {
  engine: 'none' | 'python' | 'node';
  child: ChildProcess | null;
  nodeEngine: NodeTelegramEngine | null;
  status: TelegramRuntimeState;
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  lastHeartbeatAt: string | null;
  crashCount: number;
  restartAttempt: number;
  nextRestartAt: string | null;
  expectedStop: boolean;
  consecutiveHeartbeatFailures: number;
  restartTimer: ReturnType<typeof setTimeout> | null;
  watchdogTimer: ReturnType<typeof setInterval> | null;
  stableUptimeTimer: ReturnType<typeof setTimeout> | null;
  activeTokenForRedaction: string | null;
  botIdentity: {
    id: string;
    username: string;
    tag: string;
  } | null;
  logs: TelegramLogEntry[];
  nextLogId: number;
  pendingIpc: Map<string, PendingIpcCall>;
  readyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }>;
}

const runtime: TelegramHostRuntime = {
  engine: 'none',
  child: null,
  nodeEngine: null,
  status: 'stopped',
  pid: null,
  startedAt: null,
  lastError: null,
  lastHeartbeatAt: null,
  crashCount: 0,
  restartAttempt: 0,
  nextRestartAt: null,
  expectedStop: true,
  consecutiveHeartbeatFailures: 0,
  restartTimer: null,
  watchdogTimer: null,
  stableUptimeTimer: null,
  activeTokenForRedaction: null,
  botIdentity: null,
  logs: [],
  nextLogId: 1,
  pendingIpc: new Map(),
  readyWaiters: [],
};

function redactSecrets(text: string): string {
  let clean = text;
  if (runtime.activeTokenForRedaction && runtime.activeTokenForRedaction.length > 10) {
    clean = clean.split(runtime.activeTokenForRedaction).join('[REDACTED_TELEGRAM_TOKEN]');
  }
  return clean.replace(/\d{7,12}:[A-Za-z0-9_-]{25,}/g, '[REDACTED_TELEGRAM_TOKEN]');
}

function pushLog(stream: TelegramLogEntry['stream'], rawLine: string) {
  const line = redactSecrets(rawLine).trimEnd();
  if (!line) return;
  runtime.logs.push({
    id: runtime.nextLogId++,
    ts: new Date().toISOString(),
    stream,
    line: line.slice(0, 1200),
  });
  if (runtime.logs.length > MAX_LOG_LINES) {
    runtime.logs.splice(0, runtime.logs.length - MAX_LOG_LINES);
  }
}

export function resolvePythonExecutable(): string {
  const venvPosix = path.join(TG_BOT_DIR, '.venv', 'bin', 'python3');
  if (fs.existsSync(venvPosix)) return venvPosix;
  const venvWin = path.join(TG_BOT_DIR, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvWin)) return venvWin;
  return process.platform === 'win32' ? 'python' : 'python3';
}

const TG_BOT_TOKEN_RE = /^\d{6,14}:[A-Za-z0-9_-]{20,}$/;

export function checkTelegramPythonRuntime(): {
  pythonPath: string;
  available: boolean;
  pythonAvailable: boolean;
  engine: 'python' | 'node';
  version: string | null;
  detail: string;
} {
  const pythonPath = resolvePythonExecutable();
  try {
    const res = spawnSync(
      pythonPath,
      ['-c', 'import telegram, dotenv; print(telegram.__version__)'],
      { cwd: TG_BOT_DIR, encoding: 'utf8', timeout: 6000 }
    );
    if (res.status === 0) {
      const ver = (res.stdout || '').trim();
      return {
        pythonPath,
        available: true,
        pythonAvailable: true,
        engine: 'python',
        version: ver || 'installed',
        detail: `python-telegram-bot v${ver || 'ready'}`,
      };
    }
    return {
      pythonPath,
      available: true,
      pythonAvailable: false,
      engine: 'node',
      version: 'Built-in Node Engine',
      detail: 'Built-in Node Telegram Engine (Railway Ready)',
    };
  } catch {
    return {
      pythonPath,
      available: true,
      pythonAvailable: false,
      engine: 'node',
      version: 'Built-in Node Engine',
      detail: 'Built-in Node Telegram Engine (Railway Ready)',
    };
  }
}

export function parseRawTelegramEnvText(raw: string): {
  vars: Record<string, string>;
  errors: string[];
} {
  const vars: Record<string, string> = {};
  const errors: string[] = [];
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const activeLines = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

  if (
    activeLines.length === 1 &&
    !activeLines[0].includes('=') &&
    (TG_BOT_TOKEN_RE.test(activeLines[0]) || activeLines[0] === KEEP_TG_SECRET_PLACEHOLDER)
  ) {
    vars['TELEGRAM_BOT_TOKEN'] = activeLines[0];
    return { vars, errors };
  }

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) {
      if (TG_BOT_TOKEN_RE.test(withoutExport) && !vars['TELEGRAM_BOT_TOKEN']) {
        vars['TELEGRAM_BOT_TOKEN'] = withoutExport;
        continue;
      }
      errors.push(`Line ${i + 1}: expected KEY=VALUE format.`);
      continue;
    }
    const key = withoutExport.slice(0, eqIndex).trim();
    let val = withoutExport.slice(eqIndex + 1).trim();

    if (!ALLOWED_ENV_KEY_RE.test(key)) {
      errors.push(`Line ${i + 1}: invalid variable name "${key}".`);
      continue;
    }

    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }

    if (/[\r\n\0]/.test(val)) {
      errors.push(`Line ${i + 1}: "${key}" contains disallowed control characters.`);
      continue;
    }

    vars[key] = val;
  }

  return { vars, errors };
}

export function serializeTelegramEnvVars(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, val]) => `${key}=${/[\s#"'`]/.test(val) ? JSON.stringify(val) : val}`)
    .join('\n');
}

export async function mergeRawTelegramEnvWithExistingVault(rawEnvInput: string): Promise<{
  mergedRawEnv: string;
  vars: Record<string, string>;
  errors: string[];
}> {
  const parsed = parseRawTelegramEnvText(rawEnvInput);
  if (parsed.errors.length > 0) {
    return { mergedRawEnv: rawEnvInput, vars: parsed.vars, errors: parsed.errors };
  }

  const settings = await fortressStore.getTelegramBotSettings();
  let existingVars: Record<string, string> = {};
  if (settings.envEncrypted) {
    const existingRaw = unsealSecretText(settings.envEncrypted);
    if (existingRaw) {
      existingVars = parseRawTelegramEnvText(existingRaw).vars;
    }
  }

  const mergedVars: Record<string, string> = {};
  for (const [key, val] of Object.entries(parsed.vars)) {
    if (isMaskedOrPlaceholderSecret(val) && existingVars[key]) {
      mergedVars[key] = existingVars[key];
    } else {
      mergedVars[key] = val;
    }
  }

  return {
    mergedRawEnv: serializeTelegramEnvVars(mergedVars),
    vars: mergedVars,
    errors: [],
  };
}

export async function mergeTelegramTokenWithExistingVault(input: {
  botToken: string;
  ownerId?: string;
  channelId?: string;
}): Promise<{
  mergedRawEnv: string;
  vars: Record<string, string>;
}> {
  const settings = await fortressStore.getTelegramBotSettings();
  let vars: Record<string, string> = {};
  if (settings.envEncrypted) {
    const existingRaw = unsealSecretText(settings.envEncrypted);
    if (existingRaw) {
      vars = parseRawTelegramEnvText(existingRaw).vars;
    }
  }

  const trimmedToken = input.botToken.trim();
  if (trimmedToken && !isMaskedOrPlaceholderSecret(trimmedToken)) {
    vars['TELEGRAM_BOT_TOKEN'] = trimmedToken;
  }
  if (typeof input.ownerId === 'string') {
    const cleanOwner = input.ownerId.trim();
    if (cleanOwner) {
      vars['OWNER_ID'] = cleanOwner;
    } else {
      delete vars['OWNER_ID'];
    }
  }
  if (typeof input.channelId === 'string') {
    const cleanChannel = input.channelId.trim();
    if (cleanChannel) {
      vars['TELEGRAM_CHANNEL_ID'] = cleanChannel;
    } else {
      delete vars['TELEGRAM_CHANNEL_ID'];
    }
  }

  return {
    mergedRawEnv: serializeTelegramEnvVars(vars),
    vars,
  };
}

export async function syncTelegramVaultSecrets(
  vars: Record<string, string>,
  adminId: string | null
): Promise<void> {
  const knownMeta: Record<string, { label: string; category: string; isSecret: boolean }> = {
    TELEGRAM_BOT_TOKEN: { label: 'Telegram Bot Token', category: 'token', isSecret: true },
    OWNER_ID: { label: 'Telegram Owner ID', category: 'config', isSecret: false },
    TELEGRAM_CHANNEL_ID: { label: 'Telegram Announcement Channel/Chat ID', category: 'config', isSecret: false },
    TELEGRAM_CHAT_IDS: { label: 'Telegram Allowed Chat IDs', category: 'config', isSecret: false },
  };
  for (const [keyName, val] of Object.entries(vars)) {
    if (!val || isMaskedOrPlaceholderSecret(val)) continue;
    const info = knownMeta[keyName] || {
      label: keyName,
      category: SECRET_ENV_KEY_RE.test(keyName) ? 'credential' : 'config',
      isSecret: SECRET_ENV_KEY_RE.test(keyName),
    };
    await fortressStore.upsertIntegrationSecret({
      integration: 'telegram',
      keyName,
      label: info.label,
      category: info.category,
      valuePlain: val,
      isSecret: info.isSecret,
      updatedByAdminId: adminId,
    });
  }

  const validationError = validateParsedTelegramEnv(vars);
  await fortressStore.recordIntegrationStatus('telegram', {
    configured: Boolean(
      vars['TELEGRAM_BOT_TOKEN'] && !isMaskedOrPlaceholderSecret(vars['TELEGRAM_BOT_TOKEN'])
    ),
    connected: runtime.status === 'online',
    statusMessage: validationError
      ? validationError
      : runtime.status === 'online'
        ? `Connected as ${runtime.botIdentity?.tag || 'Telegram Bot'}`
        : 'Configured and ready to start',
    details: {
      ownerId: vars['OWNER_ID'] || null,
      channelId: vars['TELEGRAM_CHANNEL_ID'] || null,
      runtimeStatus: runtime.status,
    },
  });
}

export async function getStructuredTelegramSettings() {
  const settings = await fortressStore.getTelegramBotSettings();
  let vars: Record<string, string> = {};
  if (settings.envEncrypted) {
    const raw = unsealSecretText(settings.envEncrypted);
    if (raw) {
      vars = parseRawTelegramEnvText(raw).vars;
    }
  }
  const token = vars['TELEGRAM_BOT_TOKEN'] || '';
  const hasToken = Boolean(token && !isMaskedOrPlaceholderSecret(token));
  return {
    hasEnv: Object.keys(vars).length > 0,
    hasToken,
    tokenPreview: hasToken ? maskSecretPreview(token) : null,
    ownerId: vars['OWNER_ID'] || '',
    channelId: vars['TELEGRAM_CHANNEL_ID'] || '',
    chatIdsJson: vars['TELEGRAM_CHAT_IDS'] || '',
    extraVarKeys: Object.keys(vars).filter(
      (k) => !['TELEGRAM_BOT_TOKEN', 'OWNER_ID', 'TELEGRAM_CHANNEL_ID', 'TELEGRAM_CHAT_IDS'].includes(k)
    ),
    autoStart: settings.autoStart,
    config: settings.config,
    updatedAt: settings.updatedAt,
  };
}

export async function updateStructuredTelegramSettings(
  patch: {
    botToken?: string;
    ownerId?: string;
    channelId?: string;
    chatIdsJson?: string;
    autoStart?: boolean;
    config?: Partial<TelegramBotHostConfig>;
  },
  adminId: string
) {
  const current = await fortressStore.getTelegramBotSettings();
  let existingVars: Record<string, string> = {};
  if (current.envEncrypted) {
    const raw = unsealSecretText(current.envEncrypted);
    if (raw) {
      existingVars = parseRawTelegramEnvText(raw).vars;
    }
  }

  const nextVars: Record<string, string> = { ...existingVars };
  if (typeof patch.botToken === 'string' && !isMaskedOrPlaceholderSecret(patch.botToken)) {
    const trimmed = patch.botToken.trim();
    if (!TG_BOT_TOKEN_RE.test(trimmed)) {
      throw new Error('Telegram bot token must match @BotFather format (123456789:ABC...).');
    }
    nextVars['TELEGRAM_BOT_TOKEN'] = trimmed;
  }
  if (typeof patch.ownerId === 'string') {
    const cleanOwner = patch.ownerId.trim();
    if (cleanOwner) {
      if (!/^-?\d{5,20}(?:\s*,\s*-?\d{5,20})*$/.test(cleanOwner)) {
        throw new Error('Owner ID must be a numeric Telegram user ID.');
      }
      nextVars['OWNER_ID'] = cleanOwner;
    } else if (!existingVars['OWNER_ID']) {
      delete nextVars['OWNER_ID'];
    }
  }
  if (typeof patch.channelId === 'string') {
    const cleanChannel = patch.channelId.trim();
    if (cleanChannel) {
      nextVars['TELEGRAM_CHANNEL_ID'] = cleanChannel;
    } else if (!existingVars['TELEGRAM_CHANNEL_ID']) {
      delete nextVars['TELEGRAM_CHANNEL_ID'];
    }
  }
  if (typeof patch.chatIdsJson === 'string') {
    const cleanChatIds = patch.chatIdsJson.trim();
    if (cleanChatIds) {
      nextVars['TELEGRAM_CHAT_IDS'] = cleanChatIds;
    } else if (!existingVars['TELEGRAM_CHAT_IDS']) {
      delete nextVars['TELEGRAM_CHAT_IDS'];
    }
  }

  const hasVars = Object.keys(nextVars).length > 0;
  const serialized = hasVars ? serializeTelegramEnvVars(nextVars) : undefined;
  const updated = await fortressStore.updateTelegramBotSettings(
    {
      ...(serialized ? { rawEnvPlain: serialized } : {}),
      ...(typeof patch.autoStart === 'boolean' ? { autoStart: patch.autoStart } : {}),
      ...(patch.config ? { config: patch.config } : {}),
    },
    adminId
  );
  if (hasVars) {
    await syncTelegramVaultSecrets(nextVars, adminId);
  }
  syncTelegramConfigFile(updated.config);
  return getStructuredTelegramSettings();
}

export async function testTelegramConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  botTag: string | null;
  botUsername: string | null;
  latencyMs: number;
  error: string | null;
}> {
  const start = Date.now();
  const { vars, validationError } = await loadDecryptedTelegramEnv();
  const token = vars['TELEGRAM_BOT_TOKEN']?.trim() || '';
  if (!token || isMaskedOrPlaceholderSecret(token)) {
    await fortressStore.recordIntegrationStatus('telegram', {
      configured: false,
      connected: false,
      statusMessage: 'Telegram bot token is not configured.',
      latencyMs: 0,
    });
    return {
      configured: false,
      connected: false,
      botTag: null,
      botUsername: null,
      latencyMs: Date.now() - start,
      error: validationError || 'Telegram bot token is missing.',
    };
  }

  try {
    const me = await telegramBotApiCall<{ id: number; username?: string; first_name?: string }>(
      token,
      'getMe',
      {}
    );
    const botUsername = me.username || null;
    const botTag = me.username ? `@${me.username}` : me.first_name || `Bot ${me.id}`;
    const latencyMs = Date.now() - start;
    await fortressStore.recordIntegrationStatus('telegram', {
      configured: true,
      connected: true,
      statusMessage: `Connected as ${botTag}`,
      latencyMs,
      details: { botId: String(me.id), botTag, botUsername },
    });
    return {
      configured: true,
      connected: true,
      botTag,
      botUsername,
      latencyMs,
      error: null,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = redactSecrets(err instanceof Error ? err.message : 'Telegram getMe failed.');
    await fortressStore.recordIntegrationStatus('telegram', {
      configured: true,
      connected: false,
      statusMessage: message,
      latencyMs,
    });
    return {
      configured: true,
      connected: false,
      botTag: null,
      botUsername: null,
      latencyMs,
      error: message,
    };
  }
}

export function validateParsedTelegramEnv(vars: Record<string, string>): string | null {
  const token = (vars['TELEGRAM_BOT_TOKEN'] || '').trim();
  const ownerId = (vars['OWNER_ID'] || '').trim();

  if (!token || token.startsWith('PASTE_YOUR_') || token === KEEP_TG_SECRET_PLACEHOLDER) {
    return 'TELEGRAM_BOT_TOKEN is missing or still uses the example placeholder.';
  }
  if (!TG_BOT_TOKEN_RE.test(token)) {
    return 'TELEGRAM_BOT_TOKEN does not match @BotFather format (123456789:ABC...).';
  }
  if (ownerId && !/^-?\d{5,20}(?:\s*,\s*-?\d{5,20})*$/.test(ownerId)) {
    return 'Optional OWNER_ID must be a numeric Telegram user ID (or leave it empty).';
  }
  return null;
}

export function summarizeTelegramEnvVars(vars: Record<string, string> | null): TelegramEnvSummary {
  if (!vars || Object.keys(vars).length === 0) {
    return {
      hasEnv: false,
      valid: false,
      validationError: 'Paste your Telegram Bot Token (@BotFather) to start hosting.',
      keyCount: 0,
      hasToken: false,
      tokenPreview: null,
      ownerId: null,
      channelId: null,
      keys: [],
      editableRawEnv: '',
    };
  }

  const validationError = validateParsedTelegramEnv(vars);
  const keys: TelegramEnvKeySummary[] = Object.entries(vars).map(([name, val]) => {
    const isSecret = SECRET_ENV_KEY_RE.test(name);
    const configured = Boolean(val && !val.startsWith('PASTE_YOUR_'));
    return {
      name,
      configured,
      isSecret,
      maskedValue: isSecret ? maskSecretPreview(val) : val,
      ...(isSecret ? {} : { rawValue: val }),
    };
  });

  const editableRawEnv = Object.entries(vars)
    .map(([name, val]) => {
      const isSecret = SECRET_ENV_KEY_RE.test(name);
      return `${name}=${isSecret ? KEEP_TG_SECRET_PLACEHOLDER : val}`;
    })
    .join('\n');

  const token = vars['TELEGRAM_BOT_TOKEN'] || '';
  return {
    hasEnv: true,
    valid: validationError === null,
    validationError,
    keyCount: keys.length,
    hasToken: Boolean(token && !token.startsWith('PASTE_YOUR_')),
    tokenPreview: token ? maskSecretPreview(token) : null,
    ownerId: vars['OWNER_ID'] || null,
    channelId: vars['TELEGRAM_CHANNEL_ID'] || null,
    keys,
    editableRawEnv,
  };
}

function readTelegramVarsFromProcessEnv(): Record<string, string> {
  const keys = ['TELEGRAM_BOT_TOKEN', 'OWNER_ID', 'TELEGRAM_CHANNEL_ID', 'TELEGRAM_CHAT_IDS', 'DATA_DIR'];
  const out: Record<string, string> = {};
  for (const key of keys) {
    const raw = process.env[key]?.trim();
    if (!raw || isMaskedOrPlaceholderSecret(raw)) continue;
    out[key] = raw;
  }
  return out;
}

async function recoverTelegramVarsFromVault(): Promise<Record<string, string>> {
  const recovered: Record<string, string> = { ...readTelegramVarsFromProcessEnv() };
  try {
    const entries = await fortressStore.listIntegrationSecrets('telegram');
    for (const entry of entries) {
      const val = await fortressStore.getUnsealedIntegrationSecret('telegram', entry.keyName);
      if (val && !isMaskedOrPlaceholderSecret(val)) {
        recovered[entry.keyName] = val.trim();
      }
    }
  } catch {
    // ignore recovery read errors
  }
  return recovered;
}

async function loadDecryptedTelegramEnv(): Promise<{ vars: Record<string, string>; validationError: string | null }> {
  const settings = await fortressStore.getTelegramBotSettings();
  if (settings.envEncrypted) {
    const unsealed = unsealSecretText(settings.envEncrypted);
    if (unsealed !== null) {
      const { vars } = parseRawTelegramEnvText(unsealed);
      const envFallback = readTelegramVarsFromProcessEnv();
      const merged = { ...envFallback, ...vars };
      return { vars: merged, validationError: validateParsedTelegramEnv(merged) };
    }
  }

  const recovered = await recoverTelegramVarsFromVault();
  if (Object.keys(recovered).length > 0) {
    return { vars: recovered, validationError: validateParsedTelegramEnv(recovered) };
  }

  if (!settings.envEncrypted) {
    return { vars: {}, validationError: 'Telegram bot .env has not been configured yet.' };
  }
  return { vars: {}, validationError: 'Stored Telegram .env could not be unsealed.' };
}

export interface DownloadableTelegramEnvResult {
  content: string;
  hasEnv: boolean;
  hasToken: boolean;
  keyCount: number;
  missingKeys: string[];
  validationError: string | null;
}

export async function buildDownloadableTelegramEnv(): Promise<DownloadableTelegramEnvResult> {
  const { vars, validationError } = await loadDecryptedTelegramEnv().catch(() => ({
    vars: {} as Record<string, string>,
    validationError: 'Unable to load saved Telegram bot environment.',
  }));

  const cleaned: Record<string, string> = {};
  for (const [key, rawVal] of Object.entries(vars)) {
    const val = String(rawVal ?? '').trim();
    if (!val || isMaskedOrPlaceholderSecret(val)) continue;
    cleaned[key] = val;
  }

  const hasSavedVars = Object.keys(cleaned).length > 0;
  const hasToken = Boolean(cleaned['TELEGRAM_BOT_TOKEN']);

  const edgeLoader = (process.env['NAERO_EDGE_LOADER_URL'] || '').trim();
  if (!cleaned['NAERO_LOADER_URL']) {
    cleaned['NAERO_LOADER_URL'] = edgeLoader || 'https://naero.cyou/api/loader';
  }
  if (!cleaned['DATA_DIR']) {
    cleaned['DATA_DIR'] = './data';
  }

  const missingKeys = ['TELEGRAM_BOT_TOKEN'].filter((k) => !cleaned[k]);
  const preferredOrder = [
    'TELEGRAM_BOT_TOKEN',
    'OWNER_ID',
    'TELEGRAM_CHANNEL_ID',
    'TELEGRAM_CHAT_IDS',
    'NAERO_LOADER_URL',
    'DATA_DIR',
  ];

  const orderedVars: Record<string, string> = {};
  for (const key of preferredOrder) {
    if (cleaned[key] !== undefined) orderedVars[key] = cleaned[key];
  }
  for (const key of Object.keys(cleaned)) {
    if (orderedVars[key] === undefined) orderedVars[key] = cleaned[key];
  }

  const header = [
    '# Naero Telegram Bot — exported from Fortress Vault',
    '# Keep this file private. Do NOT commit it to git or share it publicly.',
    `# Exported at: ${new Date().toISOString()}`,
    '',
  ].join('\n');

  return {
    content: `${header}${serializeTelegramEnvVars(orderedVars)}\n`,
    hasEnv: hasSavedVars,
    hasToken,
    keyCount: Object.keys(orderedVars).length,
    missingKeys,
    validationError,
  };
}

function syncTelegramConfigFile(cfg: TelegramBotHostConfig): void {
  try {
    const dataDir = path.join(TG_BOT_DIR, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'tg-config.json'), JSON.stringify(cfg, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

function clearSupervisorTimers() {
  if (runtime.restartTimer) {
    clearTimeout(runtime.restartTimer);
    runtime.restartTimer = null;
  }
  if (runtime.watchdogTimer) {
    clearInterval(runtime.watchdogTimer);
    runtime.watchdogTimer = null;
  }
  if (runtime.stableUptimeTimer) {
    clearTimeout(runtime.stableUptimeTimer);
    runtime.stableUptimeTimer = null;
  }
}

function rejectPendingIpc(reason: string) {
  for (const [id, pending] of runtime.pendingIpc.entries()) {
    clearTimeout(pending.timer);
    pending.reject(new Error(reason));
    runtime.pendingIpc.delete(id);
  }
  while (runtime.readyWaiters.length > 0) {
    const waiter = runtime.readyWaiters.shift();
    waiter?.reject(new Error(reason));
  }
}

function sendStdinMessage(payload: Record<string, unknown>) {
  if (!runtime.child || !runtime.child.stdin || runtime.child.stdin.destroyed) return;
  try {
    runtime.child.stdin.write(JSON.stringify(payload) + '\n', 'utf8');
  } catch {
    // ignore closed pipe
  }
}

async function handleTelegramIncomingEvent(
  msg: { id?: string; event?: string; payload?: Record<string, unknown> }
) {
  const evtId = typeof msg.id === 'string' ? msg.id : '';
  const event = typeof msg.event === 'string' ? msg.event : '';
  const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};

  try {
    if (event === 'discord_request_submit') {
      const rawCat = String(payload.category || 'support');
      const category: DiscordRequestCategory =
        rawCat === 'game-request' || rawCat === 'script-support' || rawCat === 'bug-report' || rawCat === 'key-help'
          ? rawCat
          : 'support';

      const chatId = String(payload.discordUserId || '').trim();
      const subject = String(payload.subject || '').trim();
      const details = String(payload.details || '').trim();
      if (!chatId || !subject || !details) {
        throw new Error('Missing Telegram ticket fields.');
      }

      const rawExtra =
        payload.extraMeta && typeof payload.extraMeta === 'object'
          ? (payload.extraMeta as Record<string, string>)
          : {};

      const created = await fortressStore.createDiscordRequest({
        category,
        discordUserId: chatId,
        discordUsername: String(payload.discordUsername || `TG ${chatId}`),
        discordTag: String(payload.discordTag || `@tg_${chatId}`),
        discordAvatarUrl: null,
        guildId: 'telegram',
        channelId: chatId,
        channelName: 'Telegram Bot',
        subject,
        details,
        extraMeta: { ...rawExtra, platform: 'telegram' },
      });

      if (created.messages[0]) {
        created.messages[0].deliveredVia = 'telegram_bot';
      }

      pushLog('host', `Received Telegram ticket ${created.ticketCode} (${category}) from ${created.discordUsername}.`);
      sendStdinMessage({
        type: 'bot_event_reply',
        id: evtId,
        ok: true,
        data: { id: created.id, ticketCode: created.ticketCode, status: created.status },
      });
      return;
    }

    if (event === 'key_plans_list') {
      const result = await listBotKeyPlans();
      sendStdinMessage({ type: 'bot_event_reply', id: evtId, ok: true, data: result });
      return;
    }

    if (event === 'key_link_status') {
      const userId = String(payload.telegramUserId || payload.userId || '').trim();
      const result = await getBotKeyLinkStatus({ platform: 'telegram', userId });
      sendStdinMessage({ type: 'bot_event_reply', id: evtId, ok: true, data: result });
      return;
    }

    if (event === 'key_link_request') {
      const userId = String(payload.telegramUserId || payload.userId || '').trim();
      const userTag = typeof payload.userTag === 'string' ? payload.userTag : null;
      const planId = String(payload.planId || '').trim();
      const result = await requestBotKeyLink({
        platform: 'telegram',
        userId,
        userTag,
        planId,
      });
      sendStdinMessage({ type: 'bot_event_reply', id: evtId, ok: true, data: result });
      return;
    }

    if (event === 'key_link_claim') {
      const userId = String(payload.telegramUserId || payload.userId || '').trim();
      const result = await claimBotKeyFromLink({ platform: 'telegram', userId });
      sendStdinMessage({ type: 'bot_event_reply', id: evtId, ok: true, data: result });
      return;
    }

    if (event === 'key_link_my_key') {
      const userId = String(payload.telegramUserId || payload.userId || '').trim();
      const key = await getBotOwnerActiveKey({ platform: 'telegram', userId });
      sendStdinMessage({
        type: 'bot_event_reply',
        id: evtId,
        ok: true,
        data: {
          key: key
            ? {
                key: key.key,
                keyPreview: key.keyPreview,
                tier: key.tier,
                status: key.status,
                expiresAt: key.expiresAt.toISOString(),
                createdAt: key.createdAt.toISOString(),
              }
            : null,
        },
      });
      return;
    }

    throw new Error(`Unsupported Telegram event: ${event}`);
  } catch (err) {
    sendStdinMessage({
      type: 'bot_event_reply',
      id: evtId,
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to process Telegram request.',
    });
  }
}

export async function sendTelegramIpcCommand<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 20000
): Promise<T> {
  const child = runtime.child;
  if (!child || !child.stdin || child.stdin.destroyed) {
    throw new Error('Hosted Telegram bot is not currently running.');
  }

  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      runtime.pendingIpc.delete(id);
      reject(new Error(`Telegram bot IPC command "${action}" timed out.`));
    }, timeoutMs);

    runtime.pendingIpc.set(id, {
      resolve: resolve as (v: unknown) => void,
      reject,
      timer,
    });

    sendStdinMessage({ type: 'rpc_request', id, action, payload });
  });
}

function startAlwaysOnlineWatchdog(child: ChildProcess) {
  if (runtime.watchdogTimer) {
    clearInterval(runtime.watchdogTimer);
  }
  runtime.consecutiveHeartbeatFailures = 0;

  runtime.watchdogTimer = setInterval(async () => {
    if (runtime.child !== child || runtime.expectedStop) return;
    if (runtime.status !== 'online') return;
    try {
      await sendTelegramIpcCommand('ping', {}, 5000);
      runtime.lastHeartbeatAt = new Date().toISOString();
      runtime.consecutiveHeartbeatFailures = 0;
    } catch {
      runtime.consecutiveHeartbeatFailures += 1;
      if (runtime.consecutiveHeartbeatFailures >= 3) {
        const msg = 'Telegram bot heartbeat missed 3 consecutive checks — restarting cleanly.';
        pushLog('host', msg);
        runtime.lastError = msg;
        try {
          child.kill('SIGTERM');
        } catch {
          // exit handler will restart
        }
      }
    }
  }, 20_000);
}

async function scheduleTelegramCrashRecovery(reason: string) {
  clearSupervisorTimers();
  runtime.lastError = reason;
  runtime.crashCount += 1;

  if (runtime.expectedStop) {
    runtime.status = 'stopped';
    runtime.nextRestartAt = null;
    return;
  }

  const settings = await fortressStore.getTelegramBotSettings().catch(() => null);
  const autoRestart = settings ? settings.config.autoRestartOnCrash !== false : true;
  const alwaysOnline = settings ? settings.config.alwaysOnline !== false || settings.autoStart : true;

  if (!autoRestart && !alwaysOnline) {
    runtime.status = 'error';
    runtime.nextRestartAt = null;
    pushLog('host', 'Telegram bot crashed and Auto-Restart is disabled.');
    return;
  }

  runtime.restartAttempt += 1;
  const delayMs = Math.min(30_000, 2000 * Math.pow(2, Math.min(runtime.restartAttempt - 1, 4)));
  runtime.status = 'restarting';
  runtime.nextRestartAt = new Date(Date.now() + delayMs).toISOString();
  pushLog(
    'host',
    `Auto-Restart scheduled in ${Math.round(delayMs / 1000)}s (attempt #${runtime.restartAttempt}).`
  );

  runtime.restartTimer = setTimeout(() => {
    runtime.restartTimer = null;
    runtime.nextRestartAt = null;
    if (runtime.expectedStop) return;
    void startHostedTelegramBot().catch((err) => {
      pushLog('host', `Auto-Restart failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, delayMs);
}

export async function startHostedTelegramBot(): Promise<{ status: TelegramRuntimeState; pid: number | null }> {
  if ((runtime.child || runtime.nodeEngine) && (runtime.status === 'online' || runtime.status === 'starting')) {
    return { status: runtime.status, pid: runtime.pid };
  }

  clearSupervisorTimers();
  const { vars, validationError } = await loadDecryptedTelegramEnv();
  if (validationError) {
    runtime.status = 'error';
    runtime.lastError = validationError;
    throw new Error(validationError);
  }

  const settings = await fortressStore.getTelegramBotSettings();
  syncTelegramConfigFile(settings.config);

  runtime.expectedStop = false;
  runtime.nextRestartAt = null;
  runtime.activeTokenForRedaction = vars['TELEGRAM_BOT_TOKEN'] || null;
  runtime.status = 'starting';
  runtime.lastError = null;

  const runtimeCheck = checkTelegramPythonRuntime();
  if (!runtimeCheck.pythonAvailable) {
    pushLog('host', 'Python Telegram runtime not installed — booting Built-in Node Telegram Engine...');
    const engine = new NodeTelegramEngine({
      token: vars['TELEGRAM_BOT_TOKEN'],
      ownerId: vars['OWNER_ID'] || '',
      channelId: vars['TELEGRAM_CHANNEL_ID'] || '',
      dataDir: path.join(TG_BOT_DIR, 'data'),
      loaderUrl: vars['NAERO_LOADER_URL'] || 'https://naero.cyou/api/loader',
      initialConfig: settings.config,
      onLog: (stream, line) => pushLog(stream, line),
      onReady: (identity) => {
        if (runtime.nodeEngine !== engine) return;
        runtime.status = 'online';
        runtime.lastError = null;
        runtime.lastHeartbeatAt = new Date().toISOString();
        runtime.nextRestartAt = null;
        runtime.botIdentity = identity;
        if (runtime.stableUptimeTimer) clearTimeout(runtime.stableUptimeTimer);
        runtime.stableUptimeTimer = setTimeout(() => {
          if (runtime.nodeEngine === engine && runtime.status === 'online') {
            runtime.restartAttempt = 0;
          }
        }, 60_000);
      },
      onHeartbeat: () => {
        if (runtime.nodeEngine !== engine) return;
        runtime.lastHeartbeatAt = new Date().toISOString();
      },
      onFatalError: (reason) => {
        if (runtime.nodeEngine !== engine) return;
        const cleanReason = redactSecrets(reason);
        clearSupervisorTimers();
        try {
          engine.stop();
        } catch {
          // ignore
        }
        runtime.nodeEngine = null;
        runtime.engine = 'none';
        runtime.pid = null;
        runtime.startedAt = null;
        runtime.status = 'error';
        runtime.lastError = cleanReason;
        pushLog('host', `Node Telegram Engine stopped due to API error: ${cleanReason}`);
      },
    });

    runtime.engine = 'node';
    runtime.nodeEngine = engine;
    runtime.pid = process.pid;
    runtime.startedAt = new Date().toISOString();

    try {
      await engine.start();
      return { status: runtime.status, pid: runtime.pid };
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : 'Unable to connect to Telegram Bot API.');
      try {
        engine.stop();
      } catch {
        // ignore
      }
      runtime.nodeEngine = null;
      runtime.engine = 'none';
      runtime.pid = null;
      runtime.startedAt = null;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 401 || statusCode === 404) {
        runtime.status = 'error';
        runtime.lastError = `Telegram rejected bot token (${msg}).`;
        throw new Error(runtime.lastError);
      }
      await scheduleTelegramCrashRecovery(msg);
      throw new Error(msg);
    }
  }

  pushLog('host', `Starting Python Telegram bot via ${runtimeCheck.pythonPath}...`);
  runtime.engine = 'python';

  const childEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') childEnv[k] = v;
  }
  for (const [k, v] of Object.entries(vars)) {
    childEnv[k] = v;
  }
  childEnv['DATA_DIR'] = path.join(TG_BOT_DIR, 'data');
  childEnv['PYTHONUNBUFFERED'] = '1';

  const child = spawn(runtimeCheck.pythonPath, ['-u', 'src/bot.py'], {
    cwd: TG_BOT_DIR,
    env: childEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  runtime.child = child;
  runtime.pid = child.pid ?? null;
  runtime.startedAt = new Date().toISOString();

  let stdoutBuffer = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString('utf8');
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      if (rawLine.startsWith(IPC_PREFIX)) {
        try {
          const record = JSON.parse(rawLine.slice(IPC_PREFIX.length)) as Record<string, unknown>;
          if (record.type === 'ready') {
            runtime.status = 'online';
            runtime.lastError = null;
            runtime.lastHeartbeatAt = new Date().toISOString();
            runtime.nextRestartAt = null;
            const user = (record.user as { id?: string; username?: string; tag?: string } | undefined) || null;
            if (user && user.id) {
              runtime.botIdentity = {
                id: String(user.id),
                username: String(user.username || ''),
                tag: String(user.tag || ''),
              };
            }
            pushLog('host', `Telegram bot online as ${runtime.botIdentity?.tag || 'Naero Telegram'}`);
            while (runtime.readyWaiters.length > 0) {
              runtime.readyWaiters.shift()?.resolve();
            }
            startAlwaysOnlineWatchdog(child);
            if (runtime.stableUptimeTimer) clearTimeout(runtime.stableUptimeTimer);
            runtime.stableUptimeTimer = setTimeout(() => {
              if (runtime.child === child && runtime.status === 'online') {
                runtime.restartAttempt = 0;
              }
            }, 60_000);
          } else if (record.type === 'rpc_response' && typeof record.id === 'string') {
            const pending = runtime.pendingIpc.get(record.id);
            if (pending) {
              clearTimeout(pending.timer);
              runtime.pendingIpc.delete(record.id);
              if (record.ok) {
                pending.resolve(record.data);
              } else {
                pending.reject(new Error(String(record.error || 'Telegram IPC command failed.')));
              }
            }
          } else if (record.type === 'bot_event_rpc') {
            void handleTelegramIncomingEvent(record as { id?: string; event?: string; payload?: Record<string, unknown> });
          }
        } catch {
          pushLog('stdout', rawLine);
        }
      } else {
        pushLog('stdout', rawLine);
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim()) pushLog('stderr', line);
    }
  });

  child.on('error', (err) => {
    if (runtime.child !== child) return;
    const msg = redactSecrets(err.message);
    clearSupervisorTimers();
    runtime.child = null;
    runtime.engine = 'none';
    runtime.pid = null;
    pushLog('host', `Telegram process error: ${msg}`);
    rejectPendingIpc(msg);
    if (!runtime.expectedStop) {
      void scheduleTelegramCrashRecovery(msg);
    } else {
      runtime.status = 'stopped';
    }
  });

  child.on('exit', (code, signal) => {
    if (runtime.child !== child) return;
    clearSupervisorTimers();
    const expectedStop = runtime.expectedStop || runtime.status === 'stopped';
    const note = `Telegram bot exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`;
    pushLog('host', note);
    runtime.child = null;
    runtime.engine = 'none';
    runtime.pid = null;
    runtime.startedAt = null;
    rejectPendingIpc('Telegram bot exited before completing IPC request.');
    if (!expectedStop) {
      void scheduleTelegramCrashRecovery(note);
    } else {
      runtime.status = 'stopped';
      runtime.nextRestartAt = null;
    }
  });

  return { status: runtime.status, pid: runtime.pid };
}

export async function stopHostedTelegramBot(): Promise<void> {
  runtime.expectedStop = true;
  clearSupervisorTimers();
  runtime.nextRestartAt = null;

  if (runtime.nodeEngine) {
    try {
      runtime.nodeEngine.stop();
    } catch {
      // ignore
    }
    runtime.nodeEngine = null;
    runtime.engine = 'none';
    runtime.status = 'stopped';
    runtime.pid = null;
    runtime.startedAt = null;
    pushLog('host', 'Hosted Telegram bot stopped cleanly.');
    return;
  }

  if (!runtime.child) {
    runtime.engine = 'none';
    runtime.status = 'stopped';
    runtime.pid = null;
    runtime.startedAt = null;
    return;
  }

  const child = runtime.child;
  runtime.status = 'stopped';
  pushLog('host', 'Stopping hosted Naero Telegram bot...');

  try {
    await Promise.race([
      sendTelegramIpcCommand('shutdown', {}, 2000),
      new Promise((r) => setTimeout(r, 2000)),
    ]).catch(() => {});
  } catch {
    // ignore
  }

  if (child.exitCode === null && !child.killed) {
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
        resolve();
      }, 2500);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  runtime.child = null;
  runtime.engine = 'none';
  runtime.pid = null;
  runtime.startedAt = null;
  pushLog('host', 'Hosted Telegram bot stopped cleanly.');
}

export async function restartHostedTelegramBot(): Promise<{ status: TelegramRuntimeState; pid: number | null }> {
  await stopHostedTelegramBot();
  return startHostedTelegramBot();
}

export async function autoStartTelegramBotIfConfigured(): Promise<void> {
  try {
    const settings = await fortressStore.getTelegramBotSettings();
    const shouldStayOnline = settings.autoStart || settings.config.alwaysOnline !== false;
    if (!shouldStayOnline || !settings.envEncrypted) return;
    const { validationError } = await loadDecryptedTelegramEnv();
    if (validationError) return;
    await startHostedTelegramBot();
  } catch (err) {
    console.warn('[Naero TelegramHost] Auto-start skipped:', err instanceof Error ? err.message : err);
  }
}

export async function getHostedTelegramSnapshot() {
  const settings = await fortressStore.getTelegramBotSettings();
  let vars: Record<string, string> | null = null;
  if (settings.envEncrypted) {
    const raw = unsealSecretText(settings.envEncrypted);
    vars = raw ? parseRawTelegramEnvText(raw).vars : null;
  }

  const uptimeSeconds =
    runtime.startedAt && (runtime.status === 'online' || runtime.status === 'starting')
      ? Math.max(0, Math.floor((Date.now() - new Date(runtime.startedAt).getTime()) / 1000))
      : 0;

  return {
    status: runtime.status,
    activeEngine: runtime.engine,
    pid: runtime.pid,
    startedAt: runtime.startedAt,
    uptimeSeconds,
    lastError: runtime.lastError,
    lastHeartbeatAt: runtime.lastHeartbeatAt,
    crashCount: runtime.crashCount,
    restartAttempt: runtime.restartAttempt,
    nextRestartAt: runtime.nextRestartAt,
    autoStart: settings.autoStart,
    alwaysOnline: settings.config.alwaysOnline !== false,
    autoRestartOnCrash: settings.config.autoRestartOnCrash !== false,
    pythonRuntime: checkTelegramPythonRuntime(),
    botIdentity: runtime.botIdentity,
    env: summarizeTelegramEnvVars(vars),
    config: settings.config,
    logs: [...runtime.logs],
    updatedAt: settings.updatedAt,
  };
}

export async function listTelegramChats(): Promise<{
  chats: Array<{ chat_id: string; title: string; chat_type: string }>;
}> {
  if (runtime.engine === 'node' && runtime.nodeEngine && runtime.status === 'online') {
    return { chats: runtime.nodeEngine.listKnownChats() };
  }
  if (runtime.child && runtime.status === 'online') {
    const res = await sendTelegramIpcCommand<{ chats: Array<{ chat_id: string; title: string; chat_type: string }> }>(
      'list_chats',
      {},
      10000
    );
    return { chats: res.chats || [] };
  }
  const { vars } = await loadDecryptedTelegramEnv();
  const chats: Array<{ chat_id: string; title: string; chat_type: string }> = [];
  if (vars['TELEGRAM_CHANNEL_ID']) {
    chats.push({ chat_id: vars['TELEGRAM_CHANNEL_ID'], title: 'Configured Channel', chat_type: 'channel' });
  }
  if (vars['OWNER_ID']) {
    chats.push({ chat_id: vars['OWNER_ID'], title: 'Owner Direct Chat', chat_type: 'private' });
  }
  return { chats };
}

async function telegramBotApiCall<T>(token: string, method: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!res.ok || !json.ok) {
    throw new Error(redactSecrets(json.description || `Telegram API HTTP ${res.status}`));
  }
  return json.result as T;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function postTelegramMessage(input: {
  chatId?: string;
  title?: string;
  content: string;
}): Promise<{ messageId: number | string; chatId: string }> {
  const content = input.content.trim();
  const title = (input.title || '').trim();
  if (!content && !title) throw new Error('Message content cannot be empty.');

  if (runtime.engine === 'node' && runtime.nodeEngine && runtime.status === 'online') {
    const res = await runtime.nodeEngine.sendMessage({ chatId: input.chatId, title, content });
    pushLog('host', `Posted Telegram message #${res.messageId} to chat ${res.chatId}.`);
    return res;
  }

  if (runtime.child && runtime.status === 'online') {
    const res = await sendTelegramIpcCommand<{ messageId: number; chatId: string }>('send_message', {
      chatId: input.chatId,
      title,
      content,
    });
    pushLog('host', `Posted Telegram message #${res.messageId} to chat ${res.chatId}.`);
    return res;
  }

  const { vars, validationError } = await loadDecryptedTelegramEnv();
  if (validationError) throw new Error(validationError);
  const targetChat = (input.chatId || vars['TELEGRAM_CHANNEL_ID'] || '').trim();
  if (!targetChat) throw new Error('Specify a Chat / Channel ID or set TELEGRAM_CHANNEL_ID.');

  const htmlText = title ? `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(content)}` : escapeHtml(content);
  const sent = await telegramBotApiCall<{ message_id: number; chat: { id: number | string } }>(
    vars['TELEGRAM_BOT_TOKEN'],
    'sendMessage',
    { chat_id: targetChat, text: htmlText, parse_mode: 'HTML' }
  );
  pushLog('host', `Posted Telegram message #${sent.message_id} via Bot API.`);
  return { messageId: sent.message_id, chatId: String(sent.chat.id) };
}

export async function sendTelegramUserMessage(input: {
  chatId: string;
  ticketCode: string;
  subject: string;
  message: string;
  statusLabel?: string;
}): Promise<{ dmDelivered: boolean; dmError: string | null; channelMessageUrl: string | null }> {
  const chatId = input.chatId.trim();
  const message = input.message.trim().slice(0, 1800);
  if (!chatId || !message) throw new Error('Target Telegram chat ID and message are required.');

  if (runtime.engine === 'node' && runtime.nodeEngine && runtime.status === 'online') {
    try {
      const res = await runtime.nodeEngine.sendUserDm({
        chatId,
        ticketCode: input.ticketCode,
        subject: input.subject,
        message,
        statusLabel: input.statusLabel || 'Updated',
      });
      pushLog('host', `Delivered ticket ${input.ticketCode} reply to Telegram user ${chatId}.`);
      return { dmDelivered: Boolean(res.dmDelivered), dmError: null, channelMessageUrl: null };
    } catch (err) {
      return {
        dmDelivered: false,
        dmError: err instanceof Error ? redactSecrets(err.message) : 'Telegram Bot API sendMessage failed.',
        channelMessageUrl: null,
      };
    }
  }

  if (runtime.child && runtime.status === 'online') {
    const res = await sendTelegramIpcCommand<{ dmDelivered: boolean; messageId?: number }>(
      'send_user_dm',
      {
        chatId,
        ticketCode: input.ticketCode,
        subject: input.subject,
        message,
        statusLabel: input.statusLabel || 'Updated',
      },
      15000
    );
    pushLog('host', `Delivered ticket ${input.ticketCode} reply to Telegram user ${chatId}.`);
    return { dmDelivered: Boolean(res.dmDelivered), dmError: null, channelMessageUrl: null };
  }

  const { vars, validationError } = await loadDecryptedTelegramEnv();
  if (validationError) {
    return { dmDelivered: false, dmError: validationError, channelMessageUrl: null };
  }
  const settings = await fortressStore.getTelegramBotSettings();
  const htmlText = [
    `<b>💬 ${escapeHtml(settings.config.brandName || 'Naero')} Staff Response · <code>${escapeHtml(input.ticketCode)}</code></b>`,
    '',
    escapeHtml(message),
    '',
    `<b>Request:</b> ${escapeHtml(input.subject)}`,
    `<b>Status:</b> ${escapeHtml(input.statusLabel || 'Updated')}`,
  ].join('\n');

  try {
    await telegramBotApiCall(vars['TELEGRAM_BOT_TOKEN'], 'sendMessage', {
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
    });
    return { dmDelivered: true, dmError: null, channelMessageUrl: null };
  } catch (err) {
    return {
      dmDelivered: false,
      dmError: err instanceof Error ? err.message : 'Telegram Bot API sendMessage failed.',
      channelMessageUrl: null,
    };
  }
}

export async function updateTelegramBotConfig(
  patch: Partial<TelegramBotHostConfig>,
  adminId: string,
  autoStart?: boolean
) {
  const updated = await fortressStore.updateTelegramBotSettings(
    {
      ...(typeof autoStart === 'boolean' ? { autoStart } : {}),
      config: patch,
    },
    adminId
  );
  syncTelegramConfigFile(updated.config);

  if (runtime.engine === 'node' && runtime.nodeEngine && runtime.status === 'online') {
    runtime.nodeEngine.syncConfig(updated.config);
  } else if (runtime.child && runtime.status === 'online') {
    await sendTelegramIpcCommand('sync_config', { ...updated.config }).catch(() => {});
  }
  return updated;
}

export { createDefaultTelegramConfig };
