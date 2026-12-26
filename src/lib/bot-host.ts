import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { REST, Routes } from 'discord.js';
import {
  createDefaultBotNameStyle,
  fortressStore,
  type DiscordRequestCategory,
} from '../db/fortress-store.ts';
import type { BotHostRebuilderConfig, BotNameStyleConfig } from '../db/schema.ts';
import {
  isMaskedOrPlaceholderSecret,
  maskSecretPreview,
  sealSecretText,
  unsealSecretText,
} from './fortress-security.ts';
import {
  claimBotKeyFromLink,
  getBotKeyLinkStatus,
  getBotOwnerActiveKey,
  listBotKeyPlans,
  requestBotKeyLink,
} from './bot-key-bridge.ts';

const BOT_DIR = path.resolve(process.cwd(), 'naero-bot');
const DISCORD_API_BASE = 'https://discord.com/api/v10';
const MAX_LOG_LINES = 250;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_BANNER_BYTES = 6 * 1024 * 1024;
const ALLOWED_ENV_KEY_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const SECRET_ENV_KEY_RE = /(TOKEN|SECRET|PASSWORD|PRIVATE|API_KEY|KEY$)/i;
export const KEEP_SECRET_PLACEHOLDER = '__KEEP_SAVED_SECRET__';

export type BotRuntimeState = 'stopped' | 'starting' | 'online' | 'restarting' | 'error';

export interface BotLogEntry {
  id: number;
  ts: string;
  stream: 'stdout' | 'stderr' | 'host';
  line: string;
}

export interface BotParsedKeySummary {
  name: string;
  configured: boolean;
  maskedValue: string;
  rawValue?: string;
  isSecret: boolean;
}

export interface BotEnvSummary {
  hasEnv: boolean;
  valid: boolean;
  unsealFailed?: boolean;
  validationError: string | null;
  keyCount: number;
  hasToken: boolean;
  tokenPreview: string | null;
  clientId: string | null;
  guildId: string | null;
  ownerId: string | null;
  keys: BotParsedKeySummary[];
  editableRawEnv: string;
}

export interface BotGuildChannel {
  id: string;
  name: string;
  parentName: string | null;
  position: number;
  type: number;
}

export interface BotDiscordProfile {
  id: string;
  username: string;
  discriminator: string;
  tag: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  botPublic: boolean;
  displayNameStyles?: {
    font_id?: number;
    effect_id?: number;
    colors?: number[];
  } | null;
}

interface PendingIpcCall {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface BotHostRuntime {
  child: ChildProcess | null;
  status: BotRuntimeState;
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  lastFatalError: string | null;
  lastStderrLine: string | null;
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
    tag: string;
    username: string;
    avatarUrl: string | null;
  } | null;
  guildSummary: {
    id: string;
    name: string;
    memberCount?: number;
  } | null;
  logs: BotLogEntry[];
  nextLogId: number;
  pendingIpc: Map<string, PendingIpcCall>;
  readyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }>;
}

const runtime: BotHostRuntime = {
  child: null,
  status: 'stopped',
  pid: null,
  startedAt: null,
  lastError: null,
  lastFatalError: null,
  lastStderrLine: null,
  lastHeartbeatAt: null,
  crashCount: 0,
  restartAttempt: 0,
  nextRestartAt: null,
  expectedStop: false,
  consecutiveHeartbeatFailures: 0,
  restartTimer: null,
  watchdogTimer: null,
  stableUptimeTimer: null,
  activeTokenForRedaction: null,
  botIdentity: null,
  guildSummary: null,
  logs: [],
  nextLogId: 1,
  pendingIpc: new Map(),
  readyWaiters: [],
};

function redactSecrets(rawText: string): string {
  let out = rawText.replace(/\r/g, '');
  if (runtime.activeTokenForRedaction && runtime.activeTokenForRedaction.length > 8) {
    out = out.split(runtime.activeTokenForRedaction).join('[REDACTED_TOKEN]');
  }
  out = out.replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,10}\.[A-Za-z0-9_-]{20,}/g, '[REDACTED_DISCORD_TOKEN]');
  return out;
}

export function pushLog(stream: BotLogEntry['stream'], rawText: string) {
  const cleaned = redactSecrets(rawText);
  const lines = cleaned.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line) continue;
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
}

export function parseRawEnvText(rawText: string): {
  vars: Record<string, string>;
  errors: string[];
} {
  const vars: Record<string, string> = {};
  const errors: string[] = [];
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      errors.push(`Line ${i + 1}: expected KEY=VALUE format.`);
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!ALLOWED_ENV_KEY_RE.test(key)) {
      errors.push(`Line ${i + 1}: invalid variable name "${key.slice(0, 32)}".`);
      continue;
    }

    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const hashComment = val.indexOf(' #');
      if (hashComment !== -1) {
        val = val.slice(0, hashComment).trim();
      }
    }

    if (/[\0\r\n]/.test(val)) {
      errors.push(`Line ${i + 1}: "${key}" contains disallowed control characters.`);
      continue;
    }

    if (key === 'DISCORD_TOKEN') {
      val = val.replace(/^(?:Bot|Bearer)\s+/i, '').trim();
    }

    vars[key] = val;
  }

  return { vars, errors };
}

export function serializeEnvVars(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, val]) => `${key}=${/[\s#"'`]/.test(val) ? JSON.stringify(val) : val}`)
    .join('\n');
}

function readDiscordVarsFromProcessEnv(): Record<string, string> {
  const keys = ['DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'OWNER_ID', 'DATA_DIR', 'BACKUP_DIR'];
  const out: Record<string, string> = {};
  for (const key of keys) {
    const raw = process.env[key]?.trim();
    if (!raw || isMaskedOrPlaceholderSecret(raw)) continue;
    out[key] = key === 'DISCORD_TOKEN' ? raw.replace(/^(?:Bot|Bearer)\s+/i, '').trim() : raw;
  }
  return out;
}

async function recoverDiscordVarsFromVault(): Promise<Record<string, string>> {
  const recovered: Record<string, string> = { ...readDiscordVarsFromProcessEnv() };
  try {
    const entries = await fortressStore.listIntegrationSecrets('discord');
    for (const entry of entries) {
      const val = await fortressStore.getUnsealedIntegrationSecret('discord', entry.keyName);
      if (val && !isMaskedOrPlaceholderSecret(val)) {
        recovered[entry.keyName] =
          entry.keyName === 'DISCORD_TOKEN' ? val.replace(/^(?:Bot|Bearer)\s+/i, '').trim() : val;
      }
    }
  } catch {
    // non-fatal fallback lookup
  }
  return recovered;
}

export async function mergeRawEnvWithExistingVault(rawEnvInput: string): Promise<{
  mergedRawEnv: string;
  vars: Record<string, string>;
  errors: string[];
}> {
  const parsed = parseRawEnvText(rawEnvInput);
  if (parsed.errors.length > 0) {
    return { mergedRawEnv: rawEnvInput, vars: parsed.vars, errors: parsed.errors };
  }

  const settings = await fortressStore.getBotHostSettings();
  let existingVars: Record<string, string> = {};
  let unsealFailed = false;
  if (settings.envEncrypted) {
    const existingRaw = unsealSecretText(settings.envEncrypted);
    if (existingRaw) {
      existingVars = parseRawEnvText(existingRaw).vars;
    } else {
      unsealFailed = true;
    }
  }

  const vaultFallback = await recoverDiscordVarsFromVault();
  const baseVars: Record<string, string> = { ...vaultFallback, ...existingVars };

  const missingPlaceholderKeys: string[] = [];
  const mergedVars: Record<string, string> = {};
  for (const [key, val] of Object.entries(parsed.vars)) {
    if (isMaskedOrPlaceholderSecret(val)) {
      if (baseVars[key] && !isMaskedOrPlaceholderSecret(baseVars[key])) {
        mergedVars[key] = baseVars[key];
      } else {
        mergedVars[key] = val;
        if (val.trim() === KEEP_SECRET_PLACEHOLDER) {
          missingPlaceholderKeys.push(key);
        }
      }
    } else {
      mergedVars[key] = val;
    }
  }

  // Preserve saved required core Discord variables when user pastes a partial .env update
  for (const coreKey of ['DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'OWNER_ID']) {
    if (!mergedVars[coreKey] && baseVars[coreKey] && !isMaskedOrPlaceholderSecret(baseVars[coreKey])) {
      mergedVars[coreKey] = baseVars[coreKey];
    }
  }

  if (missingPlaceholderKeys.length > 0) {
    const reason = unsealFailed
      ? `Your saved .env could not be unlocked because the server encryption key changed (set AUTH_SECRET or FORTRESS_ENCRYPTION_KEY in Settings → Secrets). Re-paste your real value for: ${missingPlaceholderKeys.join(', ')}.`
      : `No saved secret found for: ${missingPlaceholderKeys.join(', ')}. Paste the real value instead of ${KEEP_SECRET_PLACEHOLDER}.`;
    return { mergedRawEnv: serializeEnvVars(mergedVars), vars: mergedVars, errors: [reason] };
  }

  return {
    mergedRawEnv: serializeEnvVars(mergedVars),
    vars: mergedVars,
    errors: [],
  };
}

export async function syncDiscordVaultSecrets(
  vars: Record<string, string>,
  adminId: string | null
): Promise<void> {
  const knownMeta: Record<string, { label: string; category: string; isSecret: boolean }> = {
    DISCORD_TOKEN: { label: 'Discord Bot Token', category: 'token', isSecret: true },
    CLIENT_ID: { label: 'Discord Application ID', category: 'config', isSecret: false },
    GUILD_ID: { label: 'Discord Server (Guild) ID', category: 'config', isSecret: false },
    OWNER_ID: { label: 'Discord Owner ID', category: 'config', isSecret: false },
    DISCORD_ROLE_IDS: { label: 'Discord Role IDs Map', category: 'config', isSecret: false },
    DISCORD_CHANNEL_IDS: { label: 'Discord Channel IDs Map', category: 'config', isSecret: false },
    VERIFICATION_SETTINGS: { label: 'Discord Verification Settings', category: 'config', isSecret: false },
  };

  for (const [keyName, val] of Object.entries(vars)) {
    if (!val || isMaskedOrPlaceholderSecret(val)) continue;
    const info = knownMeta[keyName] || {
      label: keyName,
      category: SECRET_ENV_KEY_RE.test(keyName) ? 'credential' : 'config',
      isSecret: SECRET_ENV_KEY_RE.test(keyName),
    };
    await fortressStore.upsertIntegrationSecret({
      integration: 'discord',
      keyName,
      label: info.label,
      category: info.category,
      valuePlain: val,
      isSecret: info.isSecret,
      updatedByAdminId: adminId,
    });
  }

  const validationError = validateParsedBotEnv(vars);
  await fortressStore.recordIntegrationStatus('discord', {
    configured: Boolean(vars['DISCORD_TOKEN'] && !isMaskedOrPlaceholderSecret(vars['DISCORD_TOKEN'])),
    connected: runtime.status === 'online',
    statusMessage: validationError
      ? validationError
      : runtime.status === 'online'
        ? `Connected as ${runtime.botIdentity?.tag || 'Discord Bot'}`
        : 'Configured and ready to start',
    details: {
      clientId: vars['CLIENT_ID'] || null,
      guildId: vars['GUILD_ID'] || null,
      runtimeStatus: runtime.status,
    },
  });
}

export async function getStructuredDiscordSettings() {
  const settings = await fortressStore.getBotHostSettings();
  let vars: Record<string, string> = {};
  if (settings.envEncrypted) {
    const raw = unsealSecretText(settings.envEncrypted);
    if (raw) {
      vars = parseRawEnvText(raw).vars;
    }
  }
  if (Object.keys(vars).length === 0) {
    vars = await recoverDiscordVarsFromVault();
  }
  const token = vars['DISCORD_TOKEN'] || '';
  const hasToken = Boolean(token && !isMaskedOrPlaceholderSecret(token));
  return {
    hasEnv: Object.keys(vars).length > 0,
    hasToken,
    tokenPreview: hasToken ? maskSecretPreview(token) : null,
    clientId: vars['CLIENT_ID'] || '',
    guildId: vars['GUILD_ID'] || '',
    ownerId: vars['OWNER_ID'] || '',
    roleIdsJson: vars['DISCORD_ROLE_IDS'] || '',
    channelIdsJson: vars['DISCORD_CHANNEL_IDS'] || '',
    verificationConfigJson: vars['VERIFICATION_SETTINGS'] || '',
    extraVarKeys: Object.keys(vars).filter(
      (k) =>
        ![
          'DISCORD_TOKEN',
          'CLIENT_ID',
          'GUILD_ID',
          'OWNER_ID',
          'DISCORD_ROLE_IDS',
          'DISCORD_CHANNEL_IDS',
          'VERIFICATION_SETTINGS',
        ].includes(k)
    ),
    autoStart: settings.autoStart,
    rebuilderConfig: settings.rebuilderConfig,
    updatedAt: settings.updatedAt,
  };
}

export async function updateStructuredDiscordSettings(
  patch: {
    botToken?: string;
    clientId?: string;
    guildId?: string;
    ownerId?: string;
    roleIdsJson?: string;
    channelIdsJson?: string;
    verificationConfigJson?: string;
    autoStart?: boolean;
    rebuilderConfig?: Partial<BotHostRebuilderConfig>;
  },
  adminId: string
) {
  const current = await fortressStore.getBotHostSettings();
  let existingVars: Record<string, string> = {};
  if (current.envEncrypted) {
    const raw = unsealSecretText(current.envEncrypted);
    if (raw) {
      existingVars = parseRawEnvText(raw).vars;
    }
  }

  const nextVars: Record<string, string> = { ...existingVars };
  if (typeof patch.botToken === 'string' && !isMaskedOrPlaceholderSecret(patch.botToken)) {
    nextVars['DISCORD_TOKEN'] = patch.botToken.trim();
  }
  if (typeof patch.clientId === 'string' && patch.clientId.trim()) {
    if (!/^\d{17,22}$/.test(patch.clientId.trim())) {
      throw new Error('Application / Client ID must be a 17-22 digit Discord snowflake ID.');
    }
    nextVars['CLIENT_ID'] = patch.clientId.trim();
  }
  if (typeof patch.guildId === 'string' && patch.guildId.trim()) {
    if (!/^\d{17,22}$/.test(patch.guildId.trim())) {
      throw new Error('Server / Guild ID must be a 17-22 digit Discord snowflake ID.');
    }
    nextVars['GUILD_ID'] = patch.guildId.trim();
  }
  if (typeof patch.ownerId === 'string' && patch.ownerId.trim()) {
    if (!/^\d{17,22}$/.test(patch.ownerId.trim())) {
      throw new Error('Owner ID must be a 17-22 digit Discord snowflake ID.');
    }
    nextVars['OWNER_ID'] = patch.ownerId.trim();
  }
  if (typeof patch.roleIdsJson === 'string' && patch.roleIdsJson.trim()) {
    nextVars['DISCORD_ROLE_IDS'] = patch.roleIdsJson.trim();
  }
  if (typeof patch.channelIdsJson === 'string' && patch.channelIdsJson.trim()) {
    nextVars['DISCORD_CHANNEL_IDS'] = patch.channelIdsJson.trim();
  }
  if (typeof patch.verificationConfigJson === 'string' && patch.verificationConfigJson.trim()) {
    nextVars['VERIFICATION_SETTINGS'] = patch.verificationConfigJson.trim();
  }

  const hasAnyEnvVars = Object.keys(nextVars).length > 0;
  const serialized = hasAnyEnvVars ? serializeEnvVars(nextVars) : undefined;
  const saved = await fortressStore.updateBotHostSettings(
    {
      ...(serialized ? { rawEnvPlain: serialized } : {}),
      ...(typeof patch.autoStart === 'boolean' ? { autoStart: patch.autoStart } : {}),
      ...(patch.rebuilderConfig ? { rebuilderConfig: patch.rebuilderConfig } : {}),
    },
    adminId
  );

  if (hasAnyEnvVars) {
    await syncDiscordVaultSecrets(nextVars, adminId);
  }
  syncRebuilderConfigFile(saved.rebuilderConfig);
  return getStructuredDiscordSettings();
}

export async function testDiscordConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  botTag: string | null;
  guildName: string | null;
  latencyMs: number;
  error: string | null;
}> {
  const start = Date.now();
  const { vars, validationError } = await loadDecryptedBotEnv();
  const token = vars['DISCORD_TOKEN']?.trim() || '';
  if (!token || isMaskedOrPlaceholderSecret(token)) {
    await fortressStore.recordIntegrationStatus('discord', {
      configured: false,
      connected: false,
      statusMessage: 'Discord bot token is not configured.',
      latencyMs: 0,
    });
    return {
      configured: false,
      connected: false,
      botTag: null,
      guildName: null,
      latencyMs: Date.now() - start,
      error: validationError || 'Discord bot token is missing.',
    };
  }

  try {
    const me = await discordApiRequest<{ id: string; username: string; discriminator?: string }>(
      token,
      'GET',
      '/users/@me'
    );
    const botTag =
      me.discriminator && me.discriminator !== '0'
        ? `${me.username}#${me.discriminator}`
        : me.username;
    let guildName: string | null = null;
    if (vars['GUILD_ID']) {
      try {
        const guild = await discordApiRequest<{ name?: string }>(
          token,
          'GET',
          `/guilds/${vars['GUILD_ID']}`
        );
        guildName = guild.name || null;
      } catch {
        // bot may not be in guild yet even though token is valid
      }
    }
    const latencyMs = Date.now() - start;
    await fortressStore.recordIntegrationStatus('discord', {
      configured: true,
      connected: true,
      statusMessage: guildName ? `Connected as ${botTag} (${guildName})` : `Connected as ${botTag}`,
      latencyMs,
      details: { botId: me.id, botTag, guildName, guildId: vars['GUILD_ID'] || null },
    });
    return {
      configured: true,
      connected: true,
      botTag,
      guildName,
      latencyMs,
      error: null,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = redactSecrets(err instanceof Error ? err.message : 'Discord REST check failed.');
    await fortressStore.recordIntegrationStatus('discord', {
      configured: true,
      connected: false,
      statusMessage: message,
      latencyMs,
    });
    return {
      configured: true,
      connected: false,
      botTag: null,
      guildName: null,
      latencyMs,
      error: message,
    };
  }
}

export function validateParsedBotEnv(vars: Record<string, string>): string | null {
  const token = (vars['DISCORD_TOKEN'] || '').trim();
  const clientId = (vars['CLIENT_ID'] || '').trim();
  const guildId = (vars['GUILD_ID'] || '').trim();
  const ownerId = (vars['OWNER_ID'] || '').trim();

  if (!token || token.startsWith('PASTE_YOUR_') || token === KEEP_SECRET_PLACEHOLDER) {
    return 'DISCORD_TOKEN is missing or still uses the example placeholder.';
  }
  if (!clientId || !/^\d{17,22}$/.test(clientId)) {
    return 'CLIENT_ID must be a valid Discord snowflake ID (17–22 digits).';
  }
  if (!guildId || !/^\d{17,22}$/.test(guildId)) {
    return 'GUILD_ID must be a valid Discord snowflake ID (17–22 digits).';
  }
  if (!ownerId || !/^\d{17,22}$/.test(ownerId)) {
    return 'OWNER_ID must be a valid Discord snowflake ID (17–22 digits).';
  }
  return null;
}

export function summarizeEnvVars(
  vars: Record<string, string> | null,
  options?: { unsealFailed?: boolean; hasStoredBlob?: boolean }
): BotEnvSummary {
  const unsealFailed = Boolean(options?.unsealFailed);
  if (!vars || Object.keys(vars).length === 0) {
    return {
      hasEnv: Boolean(options?.hasStoredBlob),
      valid: false,
      unsealFailed,
      validationError: unsealFailed
        ? 'Saved .env could not be unlocked because the server encryption key changed. Set AUTH_SECRET or FORTRESS_ENCRYPTION_KEY in Settings → Secrets, then re-save your .env.'
        : 'Paste your raw .env variables to configure the hosted bot.',
      keyCount: 0,
      hasToken: false,
      tokenPreview: null,
      clientId: null,
      guildId: null,
      ownerId: null,
      keys: [],
      editableRawEnv: '',
    };
  }

  const validationError = validateParsedBotEnv(vars);
  const keys: BotParsedKeySummary[] = Object.entries(vars).map(([name, val]) => {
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
      return `${name}=${isSecret ? KEEP_SECRET_PLACEHOLDER : val}`;
    })
    .join('\n');

  const token = vars['DISCORD_TOKEN'] || '';
  return {
    hasEnv: true,
    valid: validationError === null,
    unsealFailed,
    validationError,
    keyCount: keys.length,
    hasToken: Boolean(token && !token.startsWith('PASTE_YOUR_')),
    tokenPreview: token ? maskSecretPreview(token) : null,
    clientId: vars['CLIENT_ID'] || null,
    guildId: vars['GUILD_ID'] || null,
    ownerId: vars['OWNER_ID'] || null,
    keys,
    editableRawEnv,
  };
}

export async function loadDecryptedBotEnv(): Promise<{ vars: Record<string, string>; validationError: string | null }> {
  const settings = await fortressStore.getBotHostSettings();
  if (settings.envEncrypted) {
    const unsealed = unsealSecretText(settings.envEncrypted);
    if (unsealed !== null) {
      const { vars } = parseRawEnvText(unsealed);
      const envFallback = readDiscordVarsFromProcessEnv();
      const merged = { ...envFallback, ...vars };
      return { vars: merged, validationError: validateParsedBotEnv(merged) };
    }
  }

  const recovered = await recoverDiscordVarsFromVault();
  if (Object.keys(recovered).length > 0) {
    return { vars: recovered, validationError: validateParsedBotEnv(recovered) };
  }

  if (!settings.envEncrypted) {
    return { vars: {}, validationError: 'Bot .env has not been configured yet.' };
  }
  return {
    vars: {},
    validationError:
      'Stored .env could not be unsealed with the active encryption key. Set AUTH_SECRET or FORTRESS_ENCRYPTION_KEY in Settings → Secrets and re-save your .env.',
  };
}

export async function getActiveDiscordBotCredentials(): Promise<{
  token: string;
  guildId: string;
  ownerId: string;
  clientId: string;
}> {
  const { vars } = await loadDecryptedBotEnv().catch(() => ({ vars: {} as Record<string, string> }));
  const rawToken = (vars['DISCORD_TOKEN'] || process.env['DISCORD_TOKEN'] || '').trim();
  const token = rawToken && !isMaskedOrPlaceholderSecret(rawToken) ? rawToken : '';
  const guildId = (vars['GUILD_ID'] || process.env['GUILD_ID'] || '').trim();
  const ownerId = (vars['OWNER_ID'] || process.env['OWNER_ID'] || '').trim();
  const clientId = (
    process.env['DISCORD_CLIENT_ID'] ||
    vars['CLIENT_ID'] ||
    process.env['CLIENT_ID'] ||
    ''
  ).trim();
  return { token, guildId, ownerId, clientId };
}

export interface DownloadableEnvResult {
  content: string;
  hasEnv: boolean;
  hasToken: boolean;
  keyCount: number;
  missingKeys: string[];
  validationError: string | null;
}

export async function buildDownloadableBotEnv(): Promise<DownloadableEnvResult> {
  const { vars, validationError } = await loadDecryptedBotEnv().catch(() => ({
    vars: {} as Record<string, string>,
    validationError: 'Unable to load saved Discord bot environment.',
  }));

  const cleaned: Record<string, string> = {};
  for (const [key, rawVal] of Object.entries(vars)) {
    const val = String(rawVal ?? '').trim();
    if (!val || isMaskedOrPlaceholderSecret(val)) continue;
    cleaned[key] = key === 'DISCORD_TOKEN' ? val.replace(/^(?:Bot|Bearer)\s+/i, '').trim() : val;
  }

  const hasSavedVars = Object.keys(cleaned).length > 0;
  const hasToken = Boolean(cleaned['DISCORD_TOKEN']);

  // Fill non-secret runtime defaults so the downloaded bot works out of the box
  const edgeLoader = (process.env['NAERO_EDGE_LOADER_URL'] || '').trim();
  const appUrl = (process.env['APP_URL'] || '').trim();
  if (!cleaned['LOADER_URL']) {
    cleaned['LOADER_URL'] = edgeLoader || 'https://naero.cyou/api/loader';
  }
  if (!cleaned['NAERO_API_URL'] && appUrl) {
    cleaned['NAERO_API_URL'] = appUrl.replace(/\/+$/, '');
  }
  if (!cleaned['NODE_ENV']) {
    cleaned['NODE_ENV'] = 'production';
  }
  if (!cleaned['DATA_DIR']) {
    cleaned['DATA_DIR'] = './data';
  }
  if (!cleaned['BACKUP_DIR']) {
    cleaned['BACKUP_DIR'] = './backups';
  }

  const required = ['DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'OWNER_ID'];
  const missingKeys = required.filter((k) => !cleaned[k]);

  const orderedKeys = [
    ...required.filter((k) => cleaned[k] !== undefined),
    ...['LOADER_URL', 'NAERO_API_URL', 'NAERO_API_SECRET', 'NODE_ENV', 'DATA_DIR', 'BACKUP_DIR'].filter(
      (k) => cleaned[k] !== undefined
    ),
    ...Object.keys(cleaned).filter(
      (k) =>
        !required.includes(k) &&
        !['LOADER_URL', 'NAERO_API_URL', 'NAERO_API_SECRET', 'NODE_ENV', 'DATA_DIR', 'BACKUP_DIR'].includes(k)
    ),
  ];

  const orderedVars: Record<string, string> = {};
  for (const key of orderedKeys) {
    orderedVars[key] = cleaned[key];
  }

  const header = [
    '# Naero Discord Bot — exported from Fortress Vault',
    '# Keep this file private. Do NOT commit it to git or share it publicly.',
    `# Exported at: ${new Date().toISOString()}`,
    '',
  ].join('\n');

  return {
    content: `${header}${serializeEnvVars(orderedVars)}\n`,
    hasEnv: hasSavedVars,
    hasToken,
    keyCount: Object.keys(orderedVars).length,
    missingKeys,
    validationError,
  };
}

function syncRebuilderConfigFile(cfg: BotHostRebuilderConfig): void {
  try {
    const dataDir = path.join(BOT_DIR, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'rebuilder-config.json'), JSON.stringify(cfg, null, 2), 'utf8');
  } catch {
    // non-fatal if directory is read-only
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
    const w = runtime.readyWaiters.shift();
    w?.reject(new Error(reason));
  }
}

async function waitForBotReady(timeoutMs = 20000): Promise<void> {
  if (runtime.status === 'online') return;
  if (!runtime.child) {
    throw new Error('Hosted bot is not running.');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for Discord Gateway ready signal.'));
    }, timeoutMs);
    runtime.readyWaiters.push({
      resolve: () => {
        clearTimeout(timer);
        resolve();
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
  });
}

async function sendIpcCommand<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 25000
): Promise<T> {
  if (!runtime.child || !runtime.child.connected) {
    throw new Error('Hosted bot IPC channel is not connected.');
  }
  const id = crypto.randomUUID();
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      runtime.pendingIpc.delete(id);
      reject(new Error(`Bot command "${action}" timed out.`));
    }, timeoutMs);

    runtime.pendingIpc.set(id, {
      resolve: resolve as (data: unknown) => void,
      reject,
      timer,
    });

    runtime.child!.send({ type: 'rpc_request', id, action, payload }, (err) => {
      if (err) {
        clearTimeout(timer);
        runtime.pendingIpc.delete(id);
        reject(new Error(`Failed to send IPC command: ${err.message}`));
      }
    });
  });
}

function formatFriendlyBotCrashReason(raw: string): string {
  const clean = redactSecrets(raw).trim();
  if (/TokenInvalid|invalid token/i.test(clean)) {
    return 'Invalid DISCORD_TOKEN — copy a fresh bot token from Discord Developer Portal → Bot and re-save your .env.';
  }
  if (/disallowed intents/i.test(clean)) {
    return 'Disallowed Gateway Intents — enable Server Members Intent under Discord Developer Portal → Bot → Privileged Gateway Intents.';
  }
  return clean;
}

function isPermanentBotStartupError(reason: string): boolean {
  return /Invalid DISCORD_TOKEN|TokenInvalid|invalid token|disallowed intents|Missing or placeholder environment variable|must be a valid Discord snowflake|Cannot find module/i.test(
    reason
  );
}

function scheduleCrashRecovery(reason: string) {
  void (async () => {
    const friendlyReason = formatFriendlyBotCrashReason(reason);
    const settings = await fortressStore.getBotHostSettings().catch(() => null);
    const autoRestart = settings?.rebuilderConfig.autoRestartOnCrash !== false;
    const alwaysOnline = settings?.rebuilderConfig.alwaysOnline !== false;

    if (isPermanentBotStartupError(friendlyReason)) {
      runtime.status = 'error';
      runtime.lastError = friendlyReason;
      runtime.nextRestartAt = null;
      pushLog('host', `Auto-restart paused for configuration error: ${friendlyReason}`);
      return;
    }

    if (runtime.expectedStop || (!autoRestart && !alwaysOnline)) {
      runtime.status = 'error';
      runtime.lastError = friendlyReason;
      runtime.nextRestartAt = null;
      return;
    }

    runtime.crashCount += 1;
    runtime.restartAttempt += 1;
    const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(4, runtime.restartAttempt - 1)));
    runtime.status = 'restarting';
    runtime.lastError = reason;
    runtime.nextRestartAt = new Date(Date.now() + delayMs).toISOString();

    pushLog(
      'host',
      `Crash recovery active (${reason}). Auto-restarting in ${Math.round(delayMs / 1000)}s (attempt #${runtime.restartAttempt})...`
    );

    if (runtime.restartTimer) {
      clearTimeout(runtime.restartTimer);
    }
    runtime.restartTimer = setTimeout(() => {
      runtime.restartTimer = null;
      runtime.nextRestartAt = null;
      if (runtime.expectedStop) return;
      void startHostedBot().catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        pushLog('host', `Auto-restart attempt failed: ${redactSecrets(msg)}`);
        scheduleCrashRecovery(msg);
      });
    }, delayMs);
    runtime.restartTimer.unref?.();
  })();
}

function startAlwaysOnlineWatchdog(child: ChildProcess) {
  if (runtime.watchdogTimer) clearInterval(runtime.watchdogTimer);
  runtime.consecutiveHeartbeatFailures = 0;

  runtime.watchdogTimer = setInterval(() => {
    if (runtime.expectedStop || runtime.child !== child) {
      if (runtime.watchdogTimer) clearInterval(runtime.watchdogTimer);
      runtime.watchdogTimer = null;
      return;
    }

    if (!child.connected) {
      runtime.consecutiveHeartbeatFailures += 1;
      if (runtime.consecutiveHeartbeatFailures >= 2) {
        pushLog('host', 'Watchdog detected disconnected bot IPC channel. Triggering recovery restart...');
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
      return;
    }

    void sendIpcCommand<{ ready?: boolean }>('ping', {}, 7000)
      .then((res) => {
        runtime.lastHeartbeatAt = new Date().toISOString();
        runtime.consecutiveHeartbeatFailures = 0;
        if (res?.ready && runtime.status !== 'online') {
          runtime.status = 'online';
        }
      })
      .catch(() => {
        runtime.consecutiveHeartbeatFailures += 1;
        if (runtime.consecutiveHeartbeatFailures >= 3) {
          pushLog('host', 'Watchdog heartbeat timed out 3 times; restarting bot process to keep it online...');
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
      });
  }, 20000);
  runtime.watchdogTimer.unref?.();
}

async function handleBotIncomingEvent(child: ChildProcess, record: Record<string, unknown>) {
  if (record.type === 'bot_event_rpc' && typeof record.id === 'string') {
    const eventName = String(record.event || '');
    const payload = (record.payload || {}) as Record<string, unknown>;
    const reply = (ok: boolean, dataOrErr: unknown) => {
      try {
        if (child.connected) {
          child.send({
            type: 'bot_event_reply',
            id: record.id,
            ok,
            ...(ok ? { data: dataOrErr } : { error: String(dataOrErr || 'Event rejected') }),
          });
        }
      } catch {
        // ignore
      }
    };

    try {
      if (eventName === 'discord_request_submit') {
        const rawCat = String(payload.category || 'support');
        const category: DiscordRequestCategory =
          rawCat === 'game-request' ||
          rawCat === 'script-support' ||
          rawCat === 'bug-report' ||
          rawCat === 'key-help' ||
          rawCat === 'support'
            ? rawCat
            : 'support';

        const created = await fortressStore.createDiscordRequest({
          category,
          discordUserId: String(payload.discordUserId || ''),
          discordUsername: String(payload.discordUsername || 'Discord User'),
          discordTag: String(payload.discordTag || '@user'),
          discordAvatarUrl: typeof payload.discordAvatarUrl === 'string' ? payload.discordAvatarUrl : null,
          guildId: String(payload.guildId || ''),
          channelId: String(payload.channelId || ''),
          channelName: typeof payload.channelName === 'string' ? payload.channelName : null,
          subject: String(payload.subject || 'New Discord Request'),
          details: String(payload.details || 'No details provided.'),
          extraMeta:
            payload.extraMeta && typeof payload.extraMeta === 'object'
              ? Object.fromEntries(
                  Object.entries(payload.extraMeta as Record<string, unknown>).map(([k, v]) => [
                    String(k),
                    String(v ?? ''),
                  ])
                )
              : {},
        });

        pushLog(
          'host',
          `New ${created.category} request ${created.ticketCode} from ${created.discordTag} synced to dashboard.`
        );
        reply(true, { id: created.id, ticketCode: created.ticketCode });
        return;
      }

      if (eventName === 'key_plans_list') {
        const result = await listBotKeyPlans();
        reply(true, result);
        return;
      }

      if (eventName === 'key_link_status') {
        const userId = String(payload.discordUserId || payload.userId || '').trim();
        const result = await getBotKeyLinkStatus({ platform: 'discord', userId });
        reply(true, result);
        return;
      }

      if (eventName === 'key_link_request') {
        const userId = String(payload.discordUserId || payload.userId || '').trim();
        const userTag = typeof payload.userTag === 'string' ? payload.userTag : null;
        const planId = String(payload.planId || '').trim();
        const provider = typeof payload.provider === 'string' ? payload.provider.trim() : null;
        const result = await requestBotKeyLink({
          platform: 'discord',
          userId,
          userTag,
          planId,
          provider,
        });
        reply(true, result);
        return;
      }

      if (eventName === 'key_link_claim') {
        const userId = String(payload.discordUserId || payload.userId || '').trim();
        const result = await claimBotKeyFromLink({ platform: 'discord', userId });
        reply(true, result);
        return;
      }

      if (eventName === 'key_link_my_key') {
        const userId = String(payload.discordUserId || payload.userId || '').trim();
        const key = await getBotOwnerActiveKey({ platform: 'discord', userId });
        reply(true, {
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
        });
        return;
      }

      reply(false, `Unknown bot event: ${eventName}`);
    } catch (err) {
      reply(false, err instanceof Error ? err.message : String(err));
    }
  }
}

export async function startHostedBot(options?: {
  forceRestart?: boolean;
}): Promise<{ status: BotRuntimeState; pid: number | null }> {
  if (runtime.child && !options?.forceRestart && (runtime.status === 'online' || runtime.status === 'starting')) {
    return { status: runtime.status, pid: runtime.pid };
  }
  if (runtime.child && options?.forceRestart) {
    await stopHostedBot();
  }

  clearSupervisorTimers();
  runtime.expectedStop = false;
  runtime.nextRestartAt = null;

  const entryFile = path.join(BOT_DIR, 'src', 'index.js');
  if (!fs.existsSync(entryFile)) {
    const missingMsg = `Discord bot entrypoint not found at ${entryFile}.`;
    runtime.status = 'error';
    runtime.lastError = missingMsg;
    pushLog('stderr', missingMsg);
    throw new Error(missingMsg);
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) {
    runtime.status = 'error';
    runtime.lastError = validationError;
    throw new Error(validationError);
  }

  const settings = await fortressStore.getBotHostSettings();
  syncRebuilderConfigFile(settings.rebuilderConfig);

  runtime.activeTokenForRedaction = vars['DISCORD_TOKEN'] || null;
  runtime.status = 'starting';
  runtime.lastError = null;
  runtime.lastFatalError = null;
  runtime.lastStderrLine = null;
  runtime.botIdentity = null;
  runtime.guildSummary = null;
  pushLog('host', 'Starting hosted Naero Discord bot process...');

  const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
  const botNodeModules = path.join(BOT_DIR, 'node_modules');
  const nodePathParts = [
    ...(process.env['NODE_PATH'] ? process.env['NODE_PATH'].split(path.delimiter) : []),
    botNodeModules,
    rootNodeModules,
  ].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...vars,
    NODE_ENV: vars['NODE_ENV'] || 'production',
    NODE_PATH: nodePathParts.join(path.delimiter),
  };

  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: BOT_DIR,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    shell: false,
  });

  runtime.child = child;
  runtime.pid = child.pid ?? null;
  runtime.startedAt = new Date().toISOString();

  child.stdout?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    pushLog('stdout', text);
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.includes('[ERROR]') || /TokenInvalid|disallowed intents|Cannot find module/i.test(trimmed)) {
        runtime.lastStderrLine = redactSecrets(trimmed).slice(0, 400);
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    pushLog('stderr', text);
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('at ')) {
        runtime.lastStderrLine = redactSecrets(trimmed).slice(0, 400);
      }
    }
  });

  child.on('message', (msg: unknown) => {
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;

    if (record.type === 'fatal_error' && typeof record.error === 'string') {
      runtime.lastFatalError = formatFriendlyBotCrashReason(record.error);
      pushLog('stderr', `Startup error: ${runtime.lastFatalError}`);
      return;
    }

    if (record.type === 'ready') {
      runtime.status = 'online';
      runtime.lastError = null;
      runtime.lastFatalError = null;
      runtime.lastStderrLine = null;
      runtime.lastHeartbeatAt = new Date().toISOString();
      const u = record.user as BotHostRuntime['botIdentity'];
      const g = record.guild as BotHostRuntime['guildSummary'];
      if (u && typeof u.id === 'string') {
        runtime.botIdentity = u;
      }
      if (g && typeof g.id === 'string') {
        runtime.guildSummary = g;
        pushLog('host', `Gateway online as ${u?.tag || 'Naero Bot'} in ${g.name}.`);
      } else {
        pushLog(
          'host',
          `Gateway online as ${u?.tag || 'Naero Bot'}, but the configured GUILD_ID was not found. Invite the bot to that server with "bot" + "applications.commands" scopes.`
        );
      }

      if (runtime.stableUptimeTimer) clearTimeout(runtime.stableUptimeTimer);
      runtime.stableUptimeTimer = setTimeout(() => {
        if (runtime.child === child && runtime.status === 'online') {
          runtime.restartAttempt = 0;
        }
      }, 45000);
      runtime.stableUptimeTimer.unref?.();

      startAlwaysOnlineWatchdog(child);

      while (runtime.readyWaiters.length > 0) {
        runtime.readyWaiters.shift()?.resolve();
      }
      return;
    }

    if (record.type === 'rpc_response' && typeof record.id === 'string') {
      const pending = runtime.pendingIpc.get(record.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      runtime.pendingIpc.delete(record.id);
      if (record.ok) {
        pending.resolve(record.data);
      } else {
        pending.reject(new Error(redactSecrets(String(record.error || 'Bot command failed.'))));
      }
      return;
    }

    if (record.type === 'bot_event_rpc') {
      void handleBotIncomingEvent(child, record);
    }
  });

  child.on('error', (err) => {
    if (runtime.child !== child) return;
    const cleanMsg = redactSecrets(err.message);
    clearSupervisorTimers();
    runtime.child = null;
    runtime.pid = null;
    pushLog('host', `Process error: ${cleanMsg}`);
    rejectPendingIpc(cleanMsg);
    if (!runtime.expectedStop) {
      scheduleCrashRecovery(cleanMsg);
    } else {
      runtime.status = 'stopped';
    }
  });

  child.on('exit', (code, signal) => {
    if (runtime.child !== child) return;
    clearSupervisorTimers();
    const expectedStop = runtime.expectedStop || runtime.status === 'stopped';
    const exitNote = `Bot process exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`;
    const detailReason =
      code && code !== 0 && (runtime.lastFatalError || runtime.lastStderrLine)
        ? formatFriendlyBotCrashReason(runtime.lastFatalError || runtime.lastStderrLine || exitNote)
        : exitNote;
    pushLog('host', detailReason === exitNote ? exitNote : `${exitNote} Reason: ${detailReason}`);
    runtime.child = null;
    runtime.pid = null;
    runtime.startedAt = null;
    rejectPendingIpc(detailReason === exitNote ? 'Bot process exited before completing command.' : detailReason);
    if (!expectedStop) {
      runtime.lastError = detailReason;
      scheduleCrashRecovery(detailReason);
    } else {
      runtime.status = 'stopped';
      runtime.nextRestartAt = null;
    }
  });

  return { status: runtime.status, pid: runtime.pid };
}

export async function stopHostedBot(): Promise<void> {
  runtime.expectedStop = true;
  clearSupervisorTimers();
  runtime.nextRestartAt = null;

  if (!runtime.child) {
    runtime.status = 'stopped';
    runtime.pid = null;
    runtime.startedAt = null;
    return;
  }

  const child = runtime.child;
  runtime.status = 'stopped';
  pushLog('host', 'Stopping hosted Naero Discord bot...');

  try {
    if (child.connected) {
      await Promise.race([
        sendIpcCommand('shutdown', {}, 2500),
        new Promise((r) => setTimeout(r, 2500)),
      ]).catch(() => {});
    }
  } catch {
    // ignore IPC error during teardown
  }

  if (child.exitCode === null && !child.killed) {
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        if (child.exitCode === null) {
          child.kill('SIGKILL');
        }
        resolve();
      }, 2500);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }

  runtime.child = null;
  runtime.pid = null;
  runtime.startedAt = null;
  pushLog('host', 'Hosted bot stopped cleanly.');
}

export async function restartHostedBot(): Promise<{ status: BotRuntimeState; pid: number | null }> {
  await stopHostedBot();
  return startHostedBot();
}

export async function autoStartBotIfConfigured(): Promise<void> {
  try {
    const settings = await fortressStore.getBotHostSettings();
    const shouldStayOnline = settings.autoStart || settings.rebuilderConfig.alwaysOnline !== false;
    if (!shouldStayOnline) return;
    const { validationError } = await loadDecryptedBotEnv();
    if (validationError) return;
    await startHostedBot();
  } catch (err) {
    console.warn('[Naero BotHost] Auto-start skipped:', err instanceof Error ? err.message : err);
  }
}

export async function getHostedBotSnapshot() {
  const settings = await fortressStore.getBotHostSettings();
  let vars: Record<string, string> | null = null;
  let unsealFailed = false;
  if (settings.envEncrypted) {
    const raw = unsealSecretText(settings.envEncrypted);
    if (raw !== null) {
      vars = { ...readDiscordVarsFromProcessEnv(), ...parseRawEnvText(raw).vars };
    } else {
      unsealFailed = true;
      const recovered = await recoverDiscordVarsFromVault();
      if (Object.keys(recovered).length > 0) {
        vars = recovered;
        unsealFailed = false;
      }
    }
  } else {
    const recovered = await recoverDiscordVarsFromVault();
    if (Object.keys(recovered).length > 0) {
      vars = recovered;
    }
  }

  const uptimeSeconds =
    runtime.startedAt && (runtime.status === 'online' || runtime.status === 'starting')
      ? Math.max(0, Math.floor((Date.now() - new Date(runtime.startedAt).getTime()) / 1000))
      : 0;

  return {
    status: runtime.status,
    pid: runtime.pid,
    startedAt: runtime.startedAt,
    uptimeSeconds,
    lastError: runtime.lastError,
    lastHeartbeatAt: runtime.lastHeartbeatAt,
    crashCount: runtime.crashCount,
    restartAttempt: runtime.restartAttempt,
    nextRestartAt: runtime.nextRestartAt,
    autoStart: settings.autoStart,
    alwaysOnline: settings.rebuilderConfig.alwaysOnline !== false,
    autoRestartOnCrash: settings.rebuilderConfig.autoRestartOnCrash !== false,
    botIdentity: runtime.botIdentity,
    guildSummary: runtime.guildSummary,
    env: summarizeEnvVars(vars, {
      unsealFailed,
      hasStoredBlob: Boolean(settings.envEncrypted),
    }),
    rebuilderConfig: settings.rebuilderConfig,
    logs: [...runtime.logs],
    updatedAt: settings.updatedAt,
  };
}

export async function deployHostedBotSlashCommands(): Promise<{
  deployedCount: number;
  commandNames: string[];
  guildId: string;
}> {
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) {
    throw new Error(validationError);
  }

  const commandsDir = path.join(BOT_DIR, 'src', 'commands');
  const files = fs.readdirSync(commandsDir).filter((f) => f.endsWith('.js')).sort();
  const requireCjs = createRequire(import.meta.url);

  const payload: unknown[] = [];
  const commandNames: string[] = [];

  for (const file of files) {
    const modPath = path.join(commandsDir, file);
    delete requireCjs.cache[modPath];
    const mod = requireCjs(modPath) as {
      data?: { name?: string; toJSON?: () => unknown };
      execute?: unknown;
    };
    if (mod?.data && typeof mod.data.toJSON === 'function' && typeof mod.execute === 'function') {
      payload.push(mod.data.toJSON());
      if (mod.data.name) commandNames.push(mod.data.name);
    }
  }

  const rest = new REST({ version: '10' }).setToken(vars['DISCORD_TOKEN']);
  const registered = await rest.put(
    Routes.applicationGuildCommands(vars['CLIENT_ID'], vars['GUILD_ID']),
    { body: payload }
  );

  const deployedCount = Array.isArray(registered) ? registered.length : payload.length;
  pushLog('host', `Deployed ${deployedCount} slash commands to guild ${vars['GUILD_ID']}.`);
  return {
    deployedCount,
    commandNames,
    guildId: vars['GUILD_ID'],
  };
}

export async function runHostedRebuilder(input: Partial<BotHostRebuilderConfig> & { adminId: string }) {
  const currentSettings = await fortressStore.getBotHostSettings();
  const nextCfg: Partial<BotHostRebuilderConfig> = {
    ...currentSettings.rebuilderConfig,
    ...(typeof input.brandName === 'string' && input.brandName.trim()
      ? { brandName: input.brandName.trim().slice(0, 48) }
      : {}),
    ...(typeof input.footerText === 'string' && input.footerText.trim()
      ? { footerText: input.footerText.trim().slice(0, 96) }
      : {}),
    ...(typeof input.accentColorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(input.accentColorHex.trim())
      ? { accentColorHex: `#${input.accentColorHex.trim().replace(/^#/, '').toUpperCase()}` }
      : {}),
    ...(typeof input.wipeBeforeRebuild === 'boolean'
      ? { wipeBeforeRebuild: input.wipeBeforeRebuild }
      : {}),
    ...(typeof input.addMissingOnly === 'boolean'
      ? { addMissingOnly: input.addMissingOnly }
      : {}),
    ...(typeof input.includeStatsChannels === 'boolean'
      ? { includeStatsChannels: input.includeStatsChannels }
      : {}),
    ...(typeof input.includeVoiceChannels === 'boolean'
      ? { includeVoiceChannels: input.includeVoiceChannels }
      : {}),
    ...(typeof input.includeSupportCategory === 'boolean'
      ? { includeSupportCategory: input.includeSupportCategory }
      : {}),
    ...(typeof input.includeCreationsCategory === 'boolean'
      ? { includeCreationsCategory: input.includeCreationsCategory }
      : {}),
    ...(typeof input.includeYoutubeCategory === 'boolean'
      ? { includeYoutubeCategory: input.includeYoutubeCategory }
      : {}),
    ...(typeof input.youtubeEnabled === 'boolean'
      ? { youtubeEnabled: input.youtubeEnabled }
      : {}),
    ...(typeof input.youtubeChannelUrl === 'string'
      ? (() => {
          const nextUrl = sanitizeYoutubeChannelUrl(input.youtubeChannelUrl);
          return {
            youtubeChannelUrl: nextUrl,
            ...(nextUrl !== currentSettings.rebuilderConfig.youtubeChannelUrl
              ? { youtubeChannelId: '' }
              : {}),
          };
        })()
      : {}),
    ...(typeof input.youtubePingEveryone === 'boolean'
      ? { youtubePingEveryone: input.youtubePingEveryone }
      : {}),
    ...(typeof input.syncAppearance === 'boolean' ? { syncAppearance: input.syncAppearance } : {}),
    ...(typeof input.publishPanels === 'boolean' ? { publishPanels: input.publishPanels } : {}),
    ...(typeof input.rebuildPanels === 'boolean' ? { rebuildPanels: input.rebuildPanels } : {}),
    ...(input.presenceStatus ? { presenceStatus: input.presenceStatus } : {}),
    ...(typeof input.presenceText === 'string' ? { presenceText: input.presenceText.trim().slice(0, 128) } : {}),
    ...(typeof input.presenceLogoUrl === 'string'
      ? { presenceLogoUrl: sanitizePresenceLogoUrl(input.presenceLogoUrl) }
      : {}),
    ...(typeof input.ownerRoleName === 'string' && input.ownerRoleName.trim()
      ? { ownerRoleName: input.ownerRoleName.trim().slice(0, 64) }
      : {}),
    ...(typeof input.ownerUsername === 'string'
      ? { ownerUsername: input.ownerUsername.trim().slice(0, 64) }
      : {}),
    ...(typeof input.panelBannerUrl === 'string'
      ? { panelBannerUrl: sanitizePanelBannerUrl(input.panelBannerUrl) }
      : {}),
  };

  const saved = await fortressStore.updateBotHostSettings({ rebuilderConfig: nextCfg }, input.adminId);
  syncRebuilderConfigFile(saved.rebuilderConfig);

  if (!runtime.child || runtime.status === 'stopped' || runtime.status === 'error' || runtime.status === 'restarting') {
    await startHostedBot();
  }
  await waitForBotReady(22000);

  const result = await sendIpcCommand('run_rebuilder', { ...saved.rebuilderConfig }, 240000);
  pushLog('host', 'Executed automated Discord server rebuilder from Fortress Admin.');
  return { config: saved.rebuilderConfig, result };
}

export function sanitizeYoutubeChannelUrl(raw: string): string {
  const value = raw.trim().slice(0, 300);
  if (!value) return '';
  if (/^@[a-zA-Z0-9._-]{2,40}$/.test(value)) return value;
  if (/^UC[a-zA-Z0-9_-]{20,26}$/.test(value)) return value;
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://www.youtube.com/${value.replace(/^\/+/, '')}`);
    if (
      parsed.protocol === 'https:' &&
      ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname.toLowerCase())
    ) {
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export async function syncHostedYoutubeLatest(input: {
  adminId: string;
  youtubeEnabled?: boolean;
  youtubeChannelUrl?: string;
  youtubePingEveryone?: boolean;
  forcePost?: boolean;
}) {
  const currentSettings = await fortressStore.getBotHostSettings();
  const nextCfg: Partial<BotHostRebuilderConfig> = {
    ...currentSettings.rebuilderConfig,
    ...(typeof input.youtubeEnabled === 'boolean' ? { youtubeEnabled: input.youtubeEnabled } : {}),
    ...(typeof input.youtubeChannelUrl === 'string'
      ? (() => {
          const nextUrl = sanitizeYoutubeChannelUrl(input.youtubeChannelUrl);
          return {
            youtubeChannelUrl: nextUrl,
            ...(nextUrl !== currentSettings.rebuilderConfig.youtubeChannelUrl
              ? { youtubeChannelId: '' }
              : {}),
          };
        })()
      : {}),
    ...(typeof input.youtubePingEveryone === 'boolean'
      ? { youtubePingEveryone: input.youtubePingEveryone }
      : {}),
  };
  const saved = await fortressStore.updateBotHostSettings({ rebuilderConfig: nextCfg }, input.adminId);
  syncRebuilderConfigFile(saved.rebuilderConfig);

  if (!runtime.child || runtime.status === 'stopped' || runtime.status === 'error' || runtime.status === 'restarting') {
    await startHostedBot();
  }
  await waitForBotReady(22000);

  const result = await sendIpcCommand(
    'youtube_sync_latest',
    {
      youtubeEnabled: saved.rebuilderConfig.youtubeEnabled,
      youtubeChannelUrl: saved.rebuilderConfig.youtubeChannelUrl,
      youtubePingEveryone: saved.rebuilderConfig.youtubePingEveryone,
      forcePost: input.forcePost !== false,
    },
    30000
  );
  pushLog('host', 'Checked/posted latest YouTube video from Fortress Admin.');
  return { config: saved.rebuilderConfig, result };
}

export function sanitizeOnboardingInput(raw: unknown) {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rolesRaw = Array.isArray(obj.roles) ? obj.roles : [];
  const roles = rolesRaw
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const r = item as Record<string, unknown>;
      const label = typeof r.label === 'string' ? r.label.trim().slice(0, 48) : '';
      if (!label) return null;
      const idSource = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : label;
      const id =
        idSource
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32) || `role-${idx + 1}`;
      const roleName =
        typeof r.roleName === 'string' && r.roleName.trim()
          ? r.roleName.trim().slice(0, 64)
          : `Ping · ${label}`;
      const emoji =
        typeof r.emoji === 'string' && r.emoji.trim() ? r.emoji.trim().slice(0, 12) : '🔔';
      const description =
        typeof r.description === 'string' ? r.description.trim().slice(0, 100) : '';
      const colorHex =
        typeof r.colorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(r.colorHex.trim())
          ? `#${r.colorHex.trim().replace(/^#/, '').toUpperCase()}`
          : '#B51F32';
      return { id, label, roleName, emoji, description, colorHex };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .slice(0, 15);

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 80)
        : 'Customize Your Pings',
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim().slice(0, 500)
        : 'Pick the exact notifications you want to receive.',
    footerNote:
      typeof obj.footerNote === 'string' && obj.footerNote.trim()
        ? obj.footerNote.trim().slice(0, 120)
        : 'You can change your notification preferences anytime.',
    channelMode: (obj.channelMode === 'buttons' ? 'buttons' : 'select') as 'select' | 'buttons',
    requireVerified: Boolean(obj.requireVerified),
    roles,
  };
}

export async function wipeAndRemakeHostedPanels(input: {
  adminId: string;
  rebuilderConfig?: Partial<BotHostRebuilderConfig>;
}) {
  const currentSettings = await fortressStore.getBotHostSettings();
  const nextCfg: Partial<BotHostRebuilderConfig> = {
    ...currentSettings.rebuilderConfig,
    ...(input.rebuilderConfig ?? {}),
  };
  const saved = await fortressStore.updateBotHostSettings({ rebuilderConfig: nextCfg }, input.adminId);
  syncRebuilderConfigFile(saved.rebuilderConfig);

  if (!runtime.child || runtime.status === 'stopped' || runtime.status === 'error' || runtime.status === 'restarting') {
    await startHostedBot();
  }
  await waitForBotReady(22000);

  const result = await sendIpcCommand('wipe_and_remake_panels', { ...saved.rebuilderConfig }, 90000);
  pushLog('host', 'Wiped and remade all Discord bot panels with fresh icon banners.');
  return { config: saved.rebuilderConfig, result };
}

export async function postAllHostedPanels(input: {
  adminId: string;
  rebuilderConfig?: Partial<BotHostRebuilderConfig>;
}) {
  const currentSettings = await fortressStore.getBotHostSettings();
  const nextCfg: Partial<BotHostRebuilderConfig> = {
    ...currentSettings.rebuilderConfig,
    ...(input.rebuilderConfig ?? {}),
  };
  const saved = await fortressStore.updateBotHostSettings({ rebuilderConfig: nextCfg }, input.adminId);
  syncRebuilderConfigFile(saved.rebuilderConfig);

  await ensureBotReadyForPanels();
  const result = await sendIpcCommand('post_all_panels', { ...saved.rebuilderConfig }, 90000);
  pushLog('host', 'Posted/refreshed all Discord bot panels.');
  return { config: saved.rebuilderConfig, result };
}

async function ensureBotReadyForPanels() {
  if (!runtime.child || runtime.status === 'stopped' || runtime.status === 'error' || runtime.status === 'restarting') {
    await startHostedBot();
  }
  await waitForBotReady(22000);
}

export async function listHostedBotPanels(): Promise<Record<string, unknown>> {
  await ensureBotReadyForPanels();
  const data = await sendIpcCommand('list_panels', {}, 30000);
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

export async function sendHostedBotPanel(input: {
  panelId: string;
  channelId?: string | null;
  forceNew?: boolean;
}) {
  await ensureBotReadyForPanels();
  const result = await sendIpcCommand(
    'send_panel',
    {
      panelId: input.panelId,
      channelId: input.channelId || null,
      forceNew: input.forceNew !== false,
    },
    30000
  );
  pushLog('host', `Sent panel "${input.panelId}" to Discord channel.`);
  return result;
}

export async function removeHostedBotPanel(input: { panelId: string }) {
  await ensureBotReadyForPanels();
  const result = await sendIpcCommand('remove_panel', { panelId: input.panelId }, 30000);
  pushLog('host', `Removed panel "${input.panelId}" from Discord.`);
  return result;
}

export async function sendHostedCustomPanel(input: {
  channelId: string;
  title: string;
  description: string;
  accentColorHex?: string;
  buttonMode?: string;
  buttonLabel?: string;
  buttonUrl?: string;
  useBanner?: boolean;
}) {
  await ensureBotReadyForPanels();
  const result = await sendIpcCommand('send_custom_panel', input, 30000);
  pushLog('host', `Sent custom panel "${input.title || 'Custom Panel'}" to Discord.`);
  return result;
}

export async function removeHostedCustomPanel(input: { customPanelId: string }) {
  await ensureBotReadyForPanels();
  const result = await sendIpcCommand(
    'remove_custom_panel',
    { customPanelId: input.customPanelId },
    30000
  );
  pushLog('host', `Removed custom panel "${input.customPanelId}" from Discord.`);
  return result;
}

export async function publishHostedOnboardingPanel(input: {
  adminId: string;
  onboarding: unknown;
  forceNew?: boolean;
}) {
  const sanitized = sanitizeOnboardingInput(input.onboarding);
  const currentSettings = await fortressStore.getBotHostSettings();
  const nextOnboarding = sanitized ?? currentSettings.rebuilderConfig.onboarding;
  const saved = await fortressStore.updateBotHostSettings(
    { rebuilderConfig: { onboarding: nextOnboarding } },
    input.adminId
  );
  syncRebuilderConfigFile(saved.rebuilderConfig);

  if (!runtime.child || runtime.status === 'stopped' || runtime.status === 'error' || runtime.status === 'restarting') {
    await startHostedBot();
  }
  await waitForBotReady(22000);

  const result = await sendIpcCommand(
    'publish_onboarding_panel',
    { onboarding: saved.rebuilderConfig.onboarding, forceNew: Boolean(input.forceNew) },
    45000
  );
  pushLog('host', 'Published Guild Onboarding ping selector panel.');
  return { onboarding: saved.rebuilderConfig.onboarding, result };
}

export async function discordApiRequest<T>(
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  endpoint: string,
  body?: Record<string, unknown>
): Promise<T> {
  const res = await fetch(`${DISCORD_API_BASE}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bot ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      'User-Agent': 'NaeroBotHost/1.0',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text().catch(() => '');
  let payload: Record<string, unknown> = {};
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  }
  if (!res.ok) {
    const errMsg =
      (typeof payload.message === 'string' && payload.message) ||
      `Discord API returned HTTP ${res.status}`;
    throw new Error(redactSecrets(errMsg));
  }
  return payload as T;
}

export async function listHostedGuildChannels(): Promise<{ guildId: string; channels: BotGuildChannel[] }> {
  if (runtime.child && runtime.status === 'online') {
    const res = await sendIpcCommand<{ channels: BotGuildChannel[] }>('list_channels', {}, 15000);
    return {
      guildId: runtime.guildSummary?.id || '',
      channels: res.channels || [],
    };
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);

  const rawChannels = await discordApiRequest<
    Array<{ id: string; name: string; type: number; parent_id?: string | null; position?: number }>
  >(vars['DISCORD_TOKEN'], 'GET', `/guilds/${vars['GUILD_ID']}/channels`);

  const categoryMap = new Map<string, string>();
  for (const ch of rawChannels) {
    if (ch.type === 4) categoryMap.set(ch.id, ch.name);
  }

  const channels: BotGuildChannel[] = rawChannels
    .filter((ch) => ch.type === 0 || ch.type === 5)
    .map((ch) => ({
      id: ch.id,
      name: ch.name,
      parentName: ch.parent_id ? categoryMap.get(ch.parent_id) ?? null : null,
      position: ch.position ?? 0,
      type: ch.type,
    }))
    .sort((a, b) => a.position - b.position);

  return { guildId: vars['GUILD_ID'], channels };
}

export async function postHostedBotMessage(input: {
  channelId: string;
  mode: 'plain' | 'embed';
  title?: string;
  content: string;
  accentColorHex?: string;
  pingEveryone?: boolean;
}) {
  const channelId = input.channelId.trim();
  if (!/^\d{17,22}$/.test(channelId)) {
    throw new Error('Select a valid Discord channel.');
  }
  const content = input.content.trim();
  const title = (input.title || '').trim();
  if (!content && !title) {
    throw new Error('Enter message text or a title before sending.');
  }

  if (runtime.child && runtime.status === 'online') {
    const res = await sendIpcCommand<{
      messageId: string;
      channelId: string;
      channelName: string;
      url: string;
    }>(
      'send_message',
      {
        channelId,
        mode: input.mode,
        title,
        content,
        accentColorHex: input.accentColorHex,
        pingEveryone: Boolean(input.pingEveryone),
      },
      15000
    );
    pushLog('host', `Posted ${input.mode} message to #${res.channelName}.`);
    return res;
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);

  const settings = await fortressStore.getBotHostSettings();
  const hexRaw = (input.accentColorHex || settings.rebuilderConfig.accentColorHex || '#B51F32')
    .trim()
    .replace(/^#/, '');
  const colorInt = /^[0-9a-fA-F]{6}$/.test(hexRaw) ? parseInt(hexRaw, 16) : 0xb51f32;

  const discordPayload: Record<string, unknown> = {
    allowed_mentions: input.pingEveryone ? { parse: ['everyone'] } : { parse: [] },
  };

  if (input.mode === 'plain') {
    discordPayload.content = `${input.pingEveryone ? '@everyone ' : ''}${title ? `**${title}**\n` : ''}${content}`.trim();
  } else {
    discordPayload.content = input.pingEveryone ? '@everyone' : undefined;
    discordPayload.embeds = [
      {
        title: title || settings.rebuilderConfig.brandName || 'Naero',
        description: content || undefined,
        color: colorInt,
        footer: { text: settings.rebuilderConfig.footerText || 'Naero' },
        timestamp: new Date().toISOString(),
      },
    ];
  }

  const sent = await discordApiRequest<{ id: string; channel_id: string }>(
    vars['DISCORD_TOKEN'],
    'POST',
    `/channels/${channelId}/messages`,
    discordPayload
  );

  pushLog('host', `Posted ${input.mode} message to channel ${channelId} via REST.`);
  return {
    messageId: sent.id,
    channelId: sent.channel_id,
    channelName: channelId,
    url: `https://discord.com/channels/${vars['GUILD_ID']}/${sent.channel_id}/${sent.id}`,
  };
}

interface RawDiscordChannel {
  id: string;
  name: string;
  type: number;
}

interface RawDiscordMessage {
  id: string;
  channel_id: string;
  content?: string;
  timestamp: string;
  author?: {
    id?: string;
    username?: string;
    global_name?: string | null;
    avatar?: string | null;
    bot?: boolean;
  };
  embeds?: Array<{
    title?: string;
    description?: string;
  }>;
}

function inferCategoryFromText(text: string): DiscordRequestCategory {
  const lower = text.toLowerCase();
  if (lower.includes('game request') || lower.includes('game-request') || lower.includes('request a game')) {
    return 'game-request';
  }
  if (lower.includes('bug report') || lower.includes('bug-report') || lower.includes('report a bug')) {
    return 'bug-report';
  }
  if (lower.includes('script support') || lower.includes('script-support') || lower.includes('script issue') || lower.includes('bug')) {
    return 'script-support';
  }
  if (lower.includes('key help') || lower.includes('key-help') || lower.includes('license') || lower.includes('checkpoint')) {
    return 'key-help';
  }
  return 'support';
}

function buildDiscordAvatarUrl(author?: RawDiscordMessage['author']): string | null {
  if (!author?.id || !author?.avatar) return null;
  const ext = author.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.${ext}?size=128`;
}

export async function syncOldDiscordRequests(): Promise<{
  scannedChannels: string[];
  imported: number;
  skipped: number;
  totalScannedMessages: number;
}> {
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const token = vars['DISCORD_TOKEN'];
  const guildId = vars['GUILD_ID'];

  const channels = await discordApiRequest<RawDiscordChannel[]>(
    token,
    'GET',
    `/guilds/${guildId}/channels`
  );
  if (!Array.isArray(channels)) {
    throw new Error('Could not read Discord guild channels.');
  }

  const targetDefs = channels.filter((ch) => {
    if (ch.type !== 0 && ch.type !== 5) return false;
    const name = ch.name.toLowerCase();
    return (
      name.includes('staff-chat') ||
      name.includes('script-support') ||
      name.includes('bug-report') ||
      name.includes('game-request') ||
      name.includes('key-help') ||
      (name.includes('support') && !name.includes('voice'))
    );
  });

  const existing = await fortressStore.listDiscordRequests({ limit: 500 });
  const existingCodes = new Set(existing.map((r) => r.ticketCode.toLowerCase()));
  const existingSourceMsgIds = new Set(
    existing
      .map((r) => r.extraMeta?.sourceMessageId)
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
  );

  const scannedChannels: string[] = [];
  let imported = 0;
  let skipped = 0;
  let totalScannedMessages = 0;

  // Scan staff-chat first so structured ticket embeds win deduplication by ticketCode
  const ordered = [...targetDefs].sort((a, b) => {
    const aStaff = a.name.toLowerCase().includes('staff-chat') ? 0 : 1;
    const bStaff = b.name.toLowerCase().includes('staff-chat') ? 0 : 1;
    return aStaff - bStaff;
  });

  for (const ch of ordered) {
    scannedChannels.push(`#${ch.name}`);
    let messages: RawDiscordMessage[] = [];
    try {
      const batch = await discordApiRequest<RawDiscordMessage[]>(
        token,
        'GET',
        `/channels/${ch.id}/messages?limit=100`
      );
      if (Array.isArray(batch)) messages = batch;
    } catch {
      continue;
    }

    const isStaffChat = ch.name.toLowerCase().includes('staff-chat');
    for (const msg of messages) {
      totalScannedMessages += 1;
      if (existingSourceMsgIds.has(msg.id)) {
        skipped += 1;
        continue;
      }

      const createdAt = new Date(msg.timestamp);
      const validCreatedAt = Number.isNaN(createdAt.getTime()) ? new Date() : createdAt;

      if (isStaffChat && Array.isArray(msg.embeds) && msg.embeds.length > 0) {
        for (const emb of msg.embeds) {
          const title = (emb.title || '').trim();
          const desc = (emb.description || '').trim();
          if (!title || !desc) continue;
          const codeMatch = title.match(/\b(NR-[A-Z0-9]{3,10})\b/i);
          if (!codeMatch) continue;
          const ticketCode = codeMatch[1].toUpperCase();
          if (existingCodes.has(ticketCode.toLowerCase())) {
            skipped += 1;
            continue;
          }

          const subjectMatch = desc.match(/\*\*Subject:\*\*\s*([^\n]+)/i);
          const userMatch = desc.match(/<@!?(\d{17,22})>/);
          const tagMatch = desc.match(/\(`([^`]+)`\)/);
          const detailsMatch = desc.match(/\*\*Details:\*\*\s*\n?([\s\S]+)/i);

          const discordUserId = userMatch?.[1] || msg.author?.id || '0';
          const discordTag = tagMatch?.[1] ? (tagMatch[1].startsWith('@') ? tagMatch[1] : `@${tagMatch[1]}`) : '@member';
          const discordUsername = discordTag.replace(/^@/, '').split('#')[0] || 'Member';
          const subject = subjectMatch?.[1]?.trim() || title;
          const details = detailsMatch?.[1]?.trim() || desc;
          const category = inferCategoryFromText(`${title} ${subject}`);

          await fortressStore.createDiscordRequest({
            ticketCode,
            category,
            discordUserId,
            discordUsername,
            discordTag,
            discordAvatarUrl: null,
            guildId,
            channelId: ch.id,
            channelName: ch.name,
            subject,
            details,
            createdAt: validCreatedAt,
            extraMeta: {
              platform: 'discord',
              source: 'discord_history_sync',
              sourceMessageId: msg.id,
            },
          });
          existingCodes.add(ticketCode.toLowerCase());
          existingSourceMsgIds.add(msg.id);
          imported += 1;
        }
        continue;
      }

      // Import older direct member messages posted inside support/script-support/game-requests/key-help
      if (!isStaffChat && !msg.author?.bot) {
        const text = (msg.content || '').trim();
        if (text.length < 4) continue;
        const category = inferCategoryFromText(ch.name);
        const authorName = msg.author?.global_name || msg.author?.username || 'Discord Member';
        const authorTag = msg.author?.username ? `@${msg.author.username}` : '@member';
        const subjectPreview = text.split('\n')[0].trim().slice(0, 90) || `Message in #${ch.name}`;
        const syntheticCode = `NR-H${msg.id.slice(-4)}`;
        if (existingCodes.has(syntheticCode.toLowerCase())) {
          skipped += 1;
          continue;
        }

        await fortressStore.createDiscordRequest({
          ticketCode: syntheticCode,
          category,
          discordUserId: msg.author?.id || '0',
          discordUsername: authorName,
          discordTag: authorTag,
          discordAvatarUrl: buildDiscordAvatarUrl(msg.author),
          guildId,
          channelId: ch.id,
          channelName: ch.name,
          subject: subjectPreview,
          details: text,
          createdAt: validCreatedAt,
          extraMeta: {
            platform: 'discord',
            source: 'discord_history_sync',
            sourceMessageId: msg.id,
          },
        });
        existingCodes.add(syntheticCode.toLowerCase());
        existingSourceMsgIds.add(msg.id);
        imported += 1;
      }
    }
  }

  pushLog(
    'host',
    `Synced old Discord support requests: ${imported} imported, ${skipped} skipped across ${scannedChannels.join(', ')}.`
  );
  return { scannedChannels, imported, skipped, totalScannedMessages };
}

export async function sendDiscordUserMessage(input: {
  discordUserId: string;
  ticketCode: string;
  categoryLabel: string;
  subject: string;
  message: string;
  statusLabel?: string;
  channelId?: string | null;
  alsoNotifyChannel?: boolean;
}): Promise<{
  dmDelivered: boolean;
  dmError: string | null;
  channelMessageUrl: string | null;
}> {
  const userId = input.discordUserId.trim();
  if (!/^\d{17,22}$/.test(userId)) {
    throw new Error('Target Discord user ID is invalid.');
  }
  const messageText = input.message.trim().slice(0, 1800);
  if (!messageText) {
    throw new Error('Reply message cannot be empty.');
  }

  if (runtime.child && runtime.status === 'online') {
    const res = await sendIpcCommand<{
      dmDelivered: boolean;
      dmError: string | null;
      channelMessageUrl: string | null;
    }>(
      'send_user_dm',
      {
        userId,
        ticketCode: input.ticketCode,
        categoryLabel: input.categoryLabel,
        subject: input.subject,
        message: messageText,
        statusLabel: input.statusLabel || 'Reviewing',
        channelId: input.channelId || null,
        alsoNotifyChannel: Boolean(input.alsoNotifyChannel),
      },
      15000
    );
    pushLog(
      'host',
      `Sent reply on ${input.ticketCode} to Discord user ${userId} (DM=${res.dmDelivered ? 'ok' : 'blocked'}).`
    );
    return res;
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const settings = await fortressStore.getBotHostSettings();
  const hexRaw = (settings.rebuilderConfig.accentColorHex || '#B51F32').trim().replace(/^#/, '');
  const colorInt = /^[0-9a-fA-F]{6}$/.test(hexRaw) ? parseInt(hexRaw, 16) : 0xb51f32;

  let dmDelivered = false;
  let dmError: string | null = null;
  let channelMessageUrl: string | null = null;

  try {
    const dmChannel = await discordApiRequest<{ id: string }>(
      vars['DISCORD_TOKEN'],
      'POST',
      '/users/@me/channels',
      { recipient_id: userId }
    );
    await discordApiRequest(vars['DISCORD_TOKEN'], 'POST', `/channels/${dmChannel.id}/messages`, {
      embeds: [
        {
          title: `${settings.rebuilderConfig.brandName || 'Naero'} Staff Response · ${input.ticketCode}`,
          description: messageText,
          color: colorInt,
          fields: [
            { name: 'Request', value: input.subject || input.categoryLabel, inline: true },
            { name: 'Status', value: input.statusLabel || 'Updated', inline: true },
          ],
          footer: { text: settings.rebuilderConfig.footerText || 'Naero Support' },
          timestamp: new Date().toISOString(),
        },
      ],
    });
    dmDelivered = true;
  } catch (err) {
    dmError = err instanceof Error ? err.message : 'User DMs are closed or unreachable.';
  }

  if ((!dmDelivered || input.alsoNotifyChannel) && input.channelId && /^\d{17,22}$/.test(input.channelId)) {
    try {
      const sent = await discordApiRequest<{ id: string; channel_id: string }>(
        vars['DISCORD_TOKEN'],
        'POST',
        `/channels/${input.channelId}/messages`,
        {
          content: `<@${userId}>`,
          embeds: [
            {
              title: `${input.categoryLabel} Update · ${input.ticketCode}`,
              description: messageText,
              color: colorInt,
              footer: { text: settings.rebuilderConfig.footerText || 'Naero Support' },
              timestamp: new Date().toISOString(),
            },
          ],
        }
      );
      channelMessageUrl = `https://discord.com/channels/${vars['GUILD_ID']}/${sent.channel_id}/${sent.id}`;
    } catch {
      // ignore fallback error
    }
  }

  return { dmDelivered, dmError, channelMessageUrl };
}

export async function getDiscordBotProfile(): Promise<BotDiscordProfile> {
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);

  const [user, app] = await Promise.all([
    discordApiRequest<{
      id: string;
      username: string;
      discriminator: string;
      avatar: string | null;
      banner?: string | null;
      display_name_styles?: {
        font_id?: number;
        effect_id?: number;
        colors?: number[];
      } | null;
    }>(vars['DISCORD_TOKEN'], 'GET', '/users/@me'),
    discordApiRequest<{
      id: string;
      description?: string;
      bot_public?: boolean;
    }>(vars['DISCORD_TOKEN'], 'GET', '/applications/@me').catch(() => ({
      id: vars['CLIENT_ID'],
      description: '',
      bot_public: false,
    })),
  ]);

  const avatarUrl = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256`
    : null;
  const bannerUrl = user.banner
    ? `https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${user.banner.startsWith('a_') ? 'gif' : 'png'}?size=600`
    : null;
  const tag =
    user.discriminator && user.discriminator !== '0'
      ? `${user.username}#${user.discriminator}`
      : `@${user.username}`;

  if (runtime.botIdentity) {
    runtime.botIdentity.avatarUrl = avatarUrl;
    runtime.botIdentity.username = user.username;
    runtime.botIdentity.tag = tag;
  }

  return {
    id: user.id,
    username: user.username,
    discriminator: user.discriminator,
    tag,
    avatarUrl,
    bannerUrl,
    bio: app.description || '',
    botPublic: Boolean(app.bot_public),
    displayNameStyles: user.display_name_styles ?? null,
  };
}

function isDisallowedIpAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  return false;
}

export function sanitizePresenceLogoUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    const b64 = trimmed.split(',')[1] || '';
    const estimatedBytes = Math.floor((b64.length * 3) / 4);
    if (estimatedBytes > 512 * 1024) {
      throw new Error('Playing logo exceeds the 512 KB limit.');
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Playing logo must be a valid HTTPS image URL or uploaded PNG/JPEG/WEBP/GIF image.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Playing logo URL must use HTTPS without embedded credentials.');
  }
  return parsed.toString().slice(0, 2048);
}

export function sanitizePanelBannerUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Custom panel banner must be a valid HTTPS image URL.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Custom panel banner URL must use HTTPS without embedded credentials.');
  }
  return parsed.toString().slice(0, 2048);
}

async function resolveDiscordImageDataUri(
  input: string,
  maxBytes: number,
  label: string
): Promise<string> {
  const trimmed = input.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    const b64 = trimmed.split(',')[1] || '';
    const estimatedBytes = Math.floor((b64.length * 3) / 4);
    if (estimatedBytes > maxBytes) {
      throw new Error(`Uploaded ${label} exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB Discord limit.`);
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} must be an uploaded image or a valid HTTPS image URL.`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} URL must use HTTPS.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} URL cannot contain embedded credentials.`);
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Private or local ${label.toLowerCase()} hostnames are not permitted.`);
  }
  if (net.isIP(host) && isDisallowedIpAddress(host)) {
    throw new Error(`Private or loopback ${label.toLowerCase()} IP addresses are not permitted.`);
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((entry) => isDisallowedIpAddress(entry.address))) {
    throw new Error(`${label} URL resolved to a restricted network address.`);
  }

  const response = await fetch(parsed.toString(), {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`Could not fetch ${label.toLowerCase()} image (HTTP ${response.status}).`);
  }

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(contentType)) {
    throw new Error(`${label} URL must point directly to a PNG, JPEG, WEBP, or GIF image.`);
  }

  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength > maxBytes) {
    throw new Error(`${label} image exceeds ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const normalizedMime = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
  return `data:${normalizedMime};base64,${Buffer.from(arrayBuf).toString('base64')}`;
}

export function sanitizeNameStyleInput(raw: unknown): BotNameStyleConfig {
  const def = createDefaultBotNameStyle();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const fontId =
    typeof obj.fontId === 'number' && Number.isInteger(obj.fontId) && obj.fontId >= 1 && obj.fontId <= 8
      ? obj.fontId
      : def.fontId;
  const effectId =
    typeof obj.effectId === 'number' && Number.isInteger(obj.effectId) && obj.effectId >= 1 && obj.effectId <= 5
      ? obj.effectId
      : def.effectId;
  const rawColors = Array.isArray(obj.colors) ? obj.colors : def.colors;
  const validColors = rawColors
    .map((c) => (typeof c === 'string' ? c.trim() : ''))
    .filter((c) => /^#?[0-9a-fA-F]{6}$/.test(c))
    .map((c) => `#${c.replace(/^#/, '').toUpperCase()}`)
    .slice(0, 2);

  return {
    fontId,
    effectId,
    colors: validColors.length > 0 ? validColors : def.colors,
    syncRoleColor: typeof obj.syncRoleColor === 'boolean' ? obj.syncRoleColor : def.syncRoleColor,
    applyUnicodeFont: typeof obj.applyUnicodeFont === 'boolean' ? obj.applyUnicodeFont : def.applyUnicodeFont,
  };
}

export function formatUnicodeDisplayName(name: string, fontId: number): string {
  const applyMap = (upperStart: number, lowerStart: number, digitStart?: number) =>
    [...name]
      .map((ch) => {
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
        if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
        if (digitStart !== undefined && code >= 48 && code <= 57) {
          return String.fromCodePoint(digitStart + (code - 48));
        }
        return ch;
      })
      .join('');

  switch (fontId) {
    case 2: // Tempo (Bold Serif)
      return applyMap(0x1d400, 0x1d41a, 0x1d7ce);
    case 3: // Sakura (Bold Script)
      return applyMap(0x1d4d0, 0x1d4ea);
    case 4: // Jellybean (Sans-Serif Bold)
      return applyMap(0x1d5d4, 0x1d5ee, 0x1d7ec);
    case 5: // Modern (Sans Bold Italic)
      return applyMap(0x1d63c, 0x1d656, 0x1d7ec);
    case 6: // Medieval (Bold Fraktur)
      return applyMap(0x1d56c, 0x1d586);
    case 7: // 8Bit (Monospace)
      return applyMap(0x1d670, 0x1d68a, 0x1d7f6);
    case 8: // Varsity (Double-Struck)
      return applyMap(0x1d538, 0x1d552, 0x1d7d8);
    default:
      return name;
  }
}

export function truncateDiscordNickname(text: string, maxUnits = 32): string {
  let out = '';
  let units = 0;
  let points = 0;
  for (const ch of text.trim()) {
    if (points + 1 > maxUnits || units + ch.length > maxUnits) break;
    out += ch;
    units += ch.length;
    points += 1;
  }
  return out;
}

export async function updateDiscordBotProfile(input: {
  adminId: string;
  avatarInput?: string | null;
  clearAvatar?: boolean;
  bannerInput?: string | null;
  clearBanner?: boolean;
  bio?: string;
  username?: string;
  presenceStatus?: 'online' | 'idle' | 'dnd' | 'invisible';
  presenceText?: string;
  presenceLogoUrl?: string | null;
  nameStyle?: BotNameStyleConfig;
}): Promise<{
  profile: BotDiscordProfile;
  syncNotes: string[];
  syncWarnings: string[];
  nameStyle?: BotNameStyleConfig;
}> {
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);

  const syncNotes: string[] = [];
  const syncWarnings: string[] = [];
  const userPatch: Record<string, unknown> = {};
  if (input.clearAvatar) {
    userPatch.avatar = null;
  } else if (typeof input.avatarInput === 'string' && input.avatarInput.trim()) {
    userPatch.avatar = await resolveDiscordImageDataUri(input.avatarInput, MAX_AVATAR_BYTES, 'Avatar');
  }
  if (input.clearBanner) {
    userPatch.banner = null;
  } else if (typeof input.bannerInput === 'string' && input.bannerInput.trim()) {
    userPatch.banner = await resolveDiscordImageDataUri(input.bannerInput, MAX_BANNER_BYTES, 'Banner');
  }
  if (typeof input.username === 'string' && input.username.trim()) {
    const cleanName = input.username.trim();
    if (cleanName.length < 2 || cleanName.length > 32) {
      throw new Error('Bot username must be between 2 and 32 characters.');
    }
    userPatch.username = cleanName;
  }

  if (Object.keys(userPatch).length > 0) {
    await discordApiRequest(vars['DISCORD_TOKEN'], 'PATCH', '/users/@me', userPatch);
    pushLog('host', 'Updated Discord bot profile (@me avatar/banner/username).');
  }

  if (typeof input.bio === 'string') {
    await discordApiRequest(vars['DISCORD_TOKEN'], 'PATCH', '/applications/@me', {
      description: input.bio.trim().slice(0, 400),
    });
    pushLog('host', 'Updated Discord bot Application About Me / bio.');
  }

  let normalizedStyle: BotNameStyleConfig | undefined;
  if (input.nameStyle) {
    normalizedStyle = sanitizeNameStyleInput(input.nameStyle);
    const primaryHex = normalizedStyle.colors[0] || '#FFFFFF';
    const secondaryHex = normalizedStyle.colors[1] || primaryHex;
    const primaryInt = parseInt(primaryHex.replace(/^#/, ''), 16);
    const secondaryInt = parseInt(secondaryHex.replace(/^#/, ''), 16);
    const useGradient = normalizedStyle.effectId === 2 && primaryInt !== secondaryInt;

    const currentSettings = await fortressStore.getBotHostSettings();
    let targetName =
      (typeof input.username === 'string' && input.username.trim()) ||
      runtime.botIdentity?.username ||
      '';
    if (!targetName && normalizedStyle.applyUnicodeFont) {
      try {
        const meUser = await discordApiRequest<{ username?: string }>(
          vars['DISCORD_TOKEN'],
          'GET',
          '/users/@me'
        );
        targetName = typeof meUser.username === 'string' ? meUser.username.trim() : '';
      } catch {
        // fallback below
      }
    }
    if (!targetName) {
      targetName = currentSettings.rebuilderConfig.savedUsername || 'Naero';
    }

    const rawStyledName = normalizedStyle.applyUnicodeFont
      ? formatUnicodeDisplayName(targetName, normalizedStyle.fontId)
      : targetName;
    const styledNickname = normalizedStyle.applyUnicodeFont
      ? truncateDiscordNickname(rawStyledName, 32)
      : null;

    if (styledNickname && rawStyledName.length > styledNickname.length) {
      syncWarnings.push(
        `Styled Unicode nickname exceeded Discord's 32-unit limit and was safely shortened to "${styledNickname}".`
      );
    }

    if (runtime.child && runtime.status === 'online') {
      try {
        const res = await sendIpcCommand<{
          roleUpdated?: boolean;
          nickUpdated?: boolean;
          note?: string;
          warnings?: string[];
        }>(
          'sync_name_style',
          {
            primaryColorHex: primaryHex,
            secondaryColorHex: secondaryHex,
            effectId: normalizedStyle.effectId,
            syncRoleColor: normalizedStyle.syncRoleColor,
            nickname: styledNickname,
            applyUnicodeFont: normalizedStyle.applyUnicodeFont,
            fontId: normalizedStyle.fontId,
          },
          15000
        );
        if (res?.note) syncNotes.push(res.note);
        if (Array.isArray(res?.warnings)) {
          for (const w of res.warnings) {
            if (typeof w === 'string' && w.trim()) syncWarnings.push(w.trim());
          }
        }
      } catch (ipcErr) {
        const msg = ipcErr instanceof Error ? ipcErr.message : String(ipcErr);
        syncWarnings.push(
          msg.includes('GUILD_ID')
            ? msg
            : `Could not sync display name style through live bot process (${msg}).`
        );
      }
    } else if (!vars['GUILD_ID']) {
      if (normalizedStyle.syncRoleColor || normalizedStyle.applyUnicodeFont) {
        syncWarnings.push(
          'Style saved, but GUILD_ID is missing from Raw .env so Discord role color and server nickname could not be applied.'
        );
      }
    } else {
      // REST fallback when bot is offline: apply both role color (non-destructively) and server nickname
      const guildId = vars['GUILD_ID'];
      if (normalizedStyle.syncRoleColor) {
        try {
          const roles = await discordApiRequest<
            Array<{ id: string; name: string; color: number; position: number; managed: boolean }>
          >(vars['DISCORD_TOKEN'], 'GET', `/guilds/${guildId}/roles`);
          const meMember = await discordApiRequest<{ roles?: string[]; nick?: string | null }>(
            vars['DISCORD_TOKEN'],
            'GET',
            `/guilds/${guildId}/members/@me`
          ).catch(() => null);
          const myRoleIds = new Set(Array.isArray(meMember?.roles) ? meMember.roles : []);
          const existingColorRole = roles.find((r) => r.name === 'Naero Bot Color');

          let roleId = existingColorRole?.id || '';
          let usedGradient = false;
          const rolePatchWithGradient = useGradient
            ? { color: primaryInt, colors: { primary_color: primaryInt, secondary_color: secondaryInt } }
            : { color: primaryInt };

          if (existingColorRole) {
            try {
              await discordApiRequest(
                vars['DISCORD_TOKEN'],
                'PATCH',
                `/guilds/${guildId}/roles/${existingColorRole.id}`,
                rolePatchWithGradient
              );
              usedGradient = useGradient;
            } catch (gradErr) {
              if (!useGradient) throw gradErr;
              await discordApiRequest(
                vars['DISCORD_TOKEN'],
                'PATCH',
                `/guilds/${guildId}/roles/${existingColorRole.id}`,
                { color: primaryInt }
              );
            }
          } else {
            let created: { id?: string } = {};
            try {
              created = await discordApiRequest<{ id?: string }>(
                vars['DISCORD_TOKEN'],
                'POST',
                `/guilds/${guildId}/roles`,
                {
                  name: 'Naero Bot Color',
                  ...rolePatchWithGradient,
                  hoist: false,
                  mentionable: false,
                }
              );
              usedGradient = useGradient;
            } catch (gradErr) {
              if (!useGradient) throw gradErr;
              created = await discordApiRequest<{ id?: string }>(
                vars['DISCORD_TOKEN'],
                'POST',
                `/guilds/${guildId}/roles`,
                {
                  name: 'Naero Bot Color',
                  color: primaryInt,
                  hoist: false,
                  mentionable: false,
                }
              );
            }
            roleId = typeof created.id === 'string' ? created.id : '';
          }

          if (roleId && !myRoleIds.has(roleId)) {
            await discordApiRequest(
              vars['DISCORD_TOKEN'],
              'PUT',
              `/guilds/${guildId}/members/@me/roles/${roleId}`
            );
          }

          // Warn or reposition if another colored role held by the bot sits above @Naero Bot Color
          if (roleId) {
            const myRoles = roles.filter((r) => myRoleIds.has(r.id) || r.id === roleId);
            const highestMyRolePos = myRoles.reduce((max, r) => Math.max(max, r.position || 0), 0);
            const highestOtherColoredPos = myRoles
              .filter((r) => r.id !== roleId && (r.color || 0) !== 0)
              .reduce((max, r) => Math.max(max, r.position || 0), 0);
            const currentPos = existingColorRole?.position ?? 1;
            if (highestOtherColoredPos > currentPos && highestMyRolePos > currentPos + 1) {
              const targetPos = Math.max(1, highestMyRolePos - 1);
              await discordApiRequest(
                vars['DISCORD_TOKEN'],
                'PATCH',
                `/guilds/${guildId}/roles`,
                [{ id: roleId, position: targetPos }] as unknown as Record<string, unknown>
              ).catch(() => {
                syncWarnings.push(
                  'Move the @Naero Bot Color role above your bot’s other colored roles in Server Settings → Roles so its color shows up.'
                );
              });
            } else if (highestOtherColoredPos > currentPos) {
              syncWarnings.push(
                'Another colored role on the bot sits above @Naero Bot Color — drag @Naero Bot Color higher in Server Settings → Roles for the color to show.'
              );
            }
          }

          syncNotes.push(
            usedGradient
              ? `Synced @Naero Bot Color gradient (${primaryHex} → ${secondaryHex}).`
              : `Synced @Naero Bot Color role to ${primaryHex}.`
          );
        } catch (err) {
          syncWarnings.push(
            `Could not sync @Naero Bot Color role (${err instanceof Error ? err.message : String(err)}). Ensure the bot has Manage Roles permission.`
          );
        }
      }

      if (normalizedStyle.applyUnicodeFont && styledNickname) {
        try {
          await discordApiRequest(
            vars['DISCORD_TOKEN'],
            'PATCH',
            `/guilds/${guildId}/members/@me`,
            { nick: styledNickname }
          );
          syncNotes.push(`Applied styled server nickname "${styledNickname}".`);
        } catch (err) {
          syncWarnings.push(
            `Could not set stylized server nickname (${err instanceof Error ? err.message : String(err)}). Ensure the bot has Change Nickname permission.`
          );
        }
      } else if (!normalizedStyle.applyUnicodeFont) {
        try {
          const meMember = await discordApiRequest<{ nick?: string | null }>(
            vars['DISCORD_TOKEN'],
            'GET',
            `/guilds/${guildId}/members/@me`
          ).catch(() => null);
          if (meMember?.nick) {
            await discordApiRequest(
              vars['DISCORD_TOKEN'],
              'PATCH',
              `/guilds/${guildId}/members/@me`,
              { nick: null }
            );
            syncNotes.push('Reset server nickname back to default bot username.');
          }
        } catch (err) {
          syncWarnings.push(
            `Could not reset server nickname (${err instanceof Error ? err.message : String(err)}).`
          );
        }
      }
    }

    if (normalizedStyle.syncRoleColor || normalizedStyle.applyUnicodeFont) {
      syncNotes.push(
        'Discord reserves native Nitro font/glow effects for human accounts — bot display names apply via server role color and styled Unicode nickname.'
      );
    }
  }

  const saved = await fortressStore.updateBotHostSettings(
    {
      rebuilderConfig: {
        ...(input.presenceStatus ? { presenceStatus: input.presenceStatus } : {}),
        ...(typeof input.presenceText === 'string'
          ? { presenceText: input.presenceText.trim().slice(0, 128) }
          : {}),
        ...(typeof input.presenceLogoUrl === 'string'
          ? { presenceLogoUrl: sanitizePresenceLogoUrl(input.presenceLogoUrl) }
          : {}),
        ...(typeof input.username === 'string' && input.username.trim()
          ? { savedUsername: input.username.trim().slice(0, 32) }
          : {}),
        ...(typeof input.bio === 'string' ? { savedBio: input.bio.trim().slice(0, 400) } : {}),
        ...(normalizedStyle ? { nameStyle: normalizedStyle } : {}),
      },
    },
    input.adminId
  );
  syncRebuilderConfigFile(saved.rebuilderConfig);

  if (runtime.child && runtime.status === 'online') {
    await sendIpcCommand('set_presence', {
      status: saved.rebuilderConfig.presenceStatus,
      activityText: saved.rebuilderConfig.presenceText,
      presenceLogoUrl: saved.rebuilderConfig.presenceLogoUrl,
    }).catch(() => {});
  }

  const profile = await getDiscordBotProfile();
  return {
    profile,
    syncNotes,
    syncWarnings,
    nameStyle: normalizedStyle ?? saved.rebuilderConfig.nameStyle,
  };
}

export async function pushLiveBotPresence(): Promise<void> {
  const saved = await fortressStore.getBotHostSettings();
  syncRebuilderConfigFile(saved.rebuilderConfig);
  if (!runtime.child || runtime.status !== 'online') return;
  await sendIpcCommand('set_presence', {
    status: saved.rebuilderConfig.presenceStatus,
    activityText: saved.rebuilderConfig.presenceText,
    presenceLogoUrl: saved.rebuilderConfig.presenceLogoUrl,
  }).catch(() => {});
}


