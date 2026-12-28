import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import {
  ensurePostgresSchema,
  getActiveDrizzleDb as getDrizzleDb,
  readLocalStore,
  writeLocalStore,
  type UserRecord,
} from './index.ts';
import * as schema from './schema.ts';
import type {
  BotHostRebuilderConfig,
  BotNameStyleConfig,
  CheckpointLinkConfig,
  DiscordRequestMessage,
  TelegramBotHostConfig,
} from './schema.ts';
import {
  buildLootlabsCheckpointUrl,
  buildPerUserReturnUrl,
  computeChecksum,
  generateOpaqueToken,
  generateSecureAccessKey,
  hmacKeyHash,
  hmacTokenHash,
  isMaskedOrPlaceholderSecret,
  issueAntiBypassToken,
  maskAccessKey,
  maskSecretPreview,
  sanitizeAuditMetadata,
  sealSecretText,
  unsealSecretText,
  verifyAntiBypassToken,
} from '../lib/fortress-security.ts';
import {
  attachEncryptedDataToLootlabsLink,
  createFreshLootlabsLink,
  encryptLootlabsAntiBypassUrl,
} from '../lib/lootlabs-api.ts';
import {
  buildLinkvertiseDynamicUrl,
  buildProviderCheckpointUrl,
  buildProviderSummary,
  LINKVERTISE_ALLOWED_DOMAINS,
  normalizeVerificationProvider,
  parseLinkvertiseFullScript,
  PROVIDER_META,
  verifyLinkvertiseAntiBypassHash,
  verifyWorkinkToken,
  WORKINK_ALLOWED_DOMAINS,
} from '../lib/verification-providers.ts';
import type { VerificationProvider, VerificationProviderSummary } from '../types/naero.ts';

export const LIFETIME_EXPIRES_AT_ISO = '9999-12-31T23:59:59.000Z';
export const MAX_FINITE_KEY_HOURS = 87_600; // 10 years; use 0 / lifetime for never-expiring keys.

export function isLifetimeExpiry(value: Date | string | null | undefined): boolean {
  if (!value) return true;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return d.getUTCFullYear() >= 9000;
}

export interface AccessPlanRecord {
  id: string;
  slug: string;
  name: string;
  durationHours: number;
  checkpointCount: number;
  description: string;
  enabled: boolean;
  sortOrder: number;
  updatedAt: Date;
}

export interface AccessKeyRecord {
  id: string;
  keyHash: string;
  keyPreview: string;
  keyPrefix: string;
  planId: string | null;
  tier: string;
  status: string;
  maxUses: number;
  usageCount: number;
  userId: string | null;
  guestId: string | null;
  boundUserId: string | null;
  allowedLoaderVersion: string | null;
  notes: string | null;
  createdByAdminId: string | null;
  redeemedByUserId: string | null;
  redeemedAt: Date | null;
  lastValidatedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

export interface AdminRoleRecord {
  id: string;
  userId: string;
  role: string;
  permissions: string[];
  grantedBy: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface VerificationSessionRecord {
  id: string;
  sessionTokenHash: string;
  claimTokenHash: string | null;
  userId: string | null;
  guestId: string | null;
  planId: string;
  planName: string;
  provider?: string;
  durationHours: number;
  requiredCheckpoints: number;
  completedCheckpoints: number;
  status: string;
  ipAddress: string | null;
  userAgent: string | null;
  startedAt: Date;
  completedAt: Date | null;
  claimedAt: Date | null;
  expiresAt: Date;
}

export interface VerificationCheckpointRecord {
  id: string;
  sessionId: string;
  checkpointIndex: number;
  title: string;
  targetUrl: string;
  clickToken: string;
  status: string;
  antiBypassNonceHash: string | null;
  dynamicApiGenerated: boolean;
  antiBypassUsedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  updatedAt: Date;
}

export interface BotKeyLinkRecord {
  ownerKey: string;
  platform: 'discord' | 'telegram';
  platformUserId: string;
  userTag: string | null;
  sessionId: string;
  sealedSessionToken: string;
  handoffTokenHash: string;
  planId: string;
  planName: string;
  durationHours: number;
  activeUrl: string;
  isDynamicLootlabs: boolean;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CheckpointEventRecord {
  id: number;
  sessionId: string | null;
  checkpointId: string | null;
  checkpointIndex: number | null;
  eventType: string;
  providerUniqueId: string | null;
  sourceIp: string | null;
  valid: boolean;
  reason: string | null;
  rawSummary: Record<string, unknown>;
  createdAt: Date;
}

export interface KeyClaimRecord {
  id: string;
  sessionId: string;
  keyId: string;
  userId: string | null;
  guestId: string | null;
  sealedKey: string | null;
  ipAddress: string | null;
  expiresAt: Date;
  claimedAt: Date;
}

export interface LootlabsSettingsRecord {
  id: string;
  enabled: boolean;
  apiTokenEncrypted: string | null;
  postbackSecretHash: string | null;
  postbackSecretPreview: string | null;
  antiBypassTokenEncrypted: string | null;
  antiBypassTokenPreview: string | null;
  antiBypassEnabled: boolean;
  dynamicLinkEnabled: boolean;
  dynamicTierId: number;
  dynamicTaskCount: number;
  dynamicTheme: number;
  dynamicThumbnail: string | null;
  publicVerificationUrl: string;
  returnUrl: string;
  postbackUrl: string;
  claimUrl: string;
  loaderUrl: string;
  sessionTtlMinutes: number;
  allowedRedirectDomains: string[];
  checkpointLinks: CheckpointLinkConfig[];
  updatedByAdminId: string | null;
  updatedAt: Date;
}

export interface LoaderVersionRecord {
  id: string;
  version: string;
  code: string;
  notes: string | null;
  status: string;
  checksum: string;
  authorId: string | null;
  authorLabel: string;
  publishedById: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LoaderSettingsRecord {
  id: string;
  publicEndpoint: string;
  requireValidKey: boolean;
  autoObfuscate: boolean;
  minLoaderVersion: string;
  contentType: string;
  updatedByAdminId: string | null;
  updatedAt: Date;
}

export interface AnalyticsEventRecord {
  id: number;
  eventType: string;
  planId: string | null;
  checkpointIndex: number | null;
  userId: string | null;
  statusCode: number | null;
  durationMs: number | null;
  metadataJson: Record<string, unknown>;
  createdAt: Date;
}

export interface AuditLogRecord {
  id: number;
  eventType: string;
  actorType: string;
  actorId: string | null;
  actorLabel: string;
  targetType: string | null;
  targetId: string | null;
  result: string;
  ipAddress: string | null;
  metadataJson: Record<string, unknown>;
  createdAt: Date;
}

export interface BotHostSettingsRecord {
  id: string;
  envEncrypted: string | null;
  autoStart: boolean;
  rebuilderConfig: BotHostRebuilderConfig;
  updatedByAdminId: string | null;
  updatedAt: Date;
}

export interface TelegramBotSettingsRecord {
  id: string;
  envEncrypted: string | null;
  autoStart: boolean;
  config: TelegramBotHostConfig;
  updatedByAdminId: string | null;
  updatedAt: Date;
}

export interface AppSettingsRecord {
  id: string;
  appName: string;
  websiteUrl: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowRegistrations: boolean;
  requireEmailVerification: boolean;
  sessionTtlHours: number;
  apiRateLimitPerMin: number;
  loaderDefaultEndpoint: string;
  updatedByAdminId: string | null;
  updatedAt: Date;
}

export type IntegrationProvider =
  | 'lootlabs'
  | 'discord'
  | 'telegram'
  | 'resend'
  | 'supabase'
  | 'database'
  | 'custom';

export interface IntegrationSecretSummary {
  id: string;
  integration: string;
  keyName: string;
  label: string;
  category: string;
  maskedPreview: string;
  isSecret: boolean;
  configured: boolean;
  metadata: Record<string, unknown>;
  updatedByAdminId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IntegrationStatusRecord {
  provider: string;
  configured: boolean;
  connected: boolean;
  statusMessage: string;
  latencyMs: number | null;
  lastCheckedAt: Date | null;
  details: Record<string, unknown>;
  updatedAt: Date;
}

export type DiscordRequestCategory = 'game-request' | 'script-support' | 'bug-report' | 'support' | 'key-help';
export type DiscordRequestStatus = 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed';

export interface DiscordRequestRecord {
  id: string;
  ticketCode: string;
  category: DiscordRequestCategory;
  status: DiscordRequestStatus;
  discordUserId: string;
  discordUsername: string;
  discordTag: string;
  discordAvatarUrl: string | null;
  guildId: string;
  channelId: string;
  channelName: string | null;
  subject: string;
  details: string;
  extraMeta: Record<string, string>;
  messages: DiscordRequestMessage[];
  reviewedByAdminId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HostedScriptRecord {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  content: string;
  contentType: string;
  enabled: boolean;
  isProtected: boolean;
  isObfuscated: boolean;
  sizeBytes: number;
  checksum: string;
  hitCount: number;
  lastAccessedAt: Date | null;
  authorId: string | null;
  authorLabel: string;
  createdAt: Date;
  updatedAt: Date;
}

export type HostedScriptSummary = Omit<HostedScriptRecord, 'content'>;

interface FortressLocalState {
  adminRoles: Array<Omit<AdminRoleRecord, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string }>;
  accessPlans: Array<Omit<AccessPlanRecord, 'updatedAt'> & { updatedAt: string }>;
  accessKeys: Array<
    Omit<AccessKeyRecord, 'redeemedAt' | 'lastValidatedAt' | 'expiresAt' | 'createdAt'> & {
      redeemedAt: string | null;
      lastValidatedAt: string | null;
      expiresAt: string;
      createdAt: string;
    }
  >;
  verificationSessions: Array<
    Omit<VerificationSessionRecord, 'startedAt' | 'completedAt' | 'claimedAt' | 'expiresAt'> & {
      startedAt: string;
      completedAt: string | null;
      claimedAt: string | null;
      expiresAt: string;
    }
  >;
  verificationCheckpoints: Array<
    Omit<VerificationCheckpointRecord, 'antiBypassUsedAt' | 'startedAt' | 'completedAt' | 'updatedAt'> & {
      antiBypassUsedAt?: string | null;
      startedAt: string | null;
      completedAt: string | null;
      updatedAt: string;
    }
  >;
  checkpointEvents: Array<Omit<CheckpointEventRecord, 'createdAt'> & { createdAt: string }>;
  keyClaims: Array<Omit<KeyClaimRecord, 'expiresAt' | 'claimedAt'> & { expiresAt: string; claimedAt: string }>;
  lootlabsSettings: Omit<LootlabsSettingsRecord, 'updatedAt'> & { updatedAt: string };
  monetizationProviderSettings?: Record<
    string,
    {
      provider: 'linkvertise' | 'workink';
      enabled: boolean;
      apiKeyEncrypted: string | null;
      apiKeyPreview: string | null;
      fullScriptApiEncrypted: string | null;
      fullScriptApiPreview: string | null;
      publisherId: string | null;
      linkUrl: string;
      antiBypassTokenEncrypted: string | null;
      antiBypassTokenPreview: string | null;
      antiBypassEnabled: boolean;
      allowedRedirectDomains: string[];
      checkpointLinks: CheckpointLinkConfig[];
      updatedByAdminId: string | null;
      updatedAt: string;
    }
  >;
  loaderVersions: Array<
    Omit<LoaderVersionRecord, 'publishedAt' | 'createdAt' | 'updatedAt'> & {
      publishedAt: string | null;
      createdAt: string;
      updatedAt: string;
    }
  >;
  loaderSettings: Omit<LoaderSettingsRecord, 'updatedAt'> & { updatedAt: string };
  botHostSettings?: Omit<BotHostSettingsRecord, 'updatedAt'> & { updatedAt: string };
  telegramBotSettings?: Omit<TelegramBotSettingsRecord, 'updatedAt'> & { updatedAt: string };
  telegramBotState?: Record<string, unknown>;
  appSettings?: Omit<AppSettingsRecord, 'updatedAt'> & { updatedAt: string };
  integrationSecrets?: Array<{
    id: string;
    integration: string;
    keyName: string;
    label: string;
    category: string;
    encryptedValue: string;
    maskedPreview: string;
    isSecret: boolean;
    metadataJson: Record<string, unknown>;
    updatedByAdminId: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  integrationStatuses?: Array<{
    provider: string;
    configured: boolean;
    connected: boolean;
    statusMessage: string;
    latencyMs: number | null;
    lastCheckedAt: string | null;
    detailsJson: Record<string, unknown>;
    updatedAt: string;
  }>;
  discordRequests?: Array<
    Omit<DiscordRequestRecord, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string }
  >;
  supportEmails?: Array<{
    id: string;
    recipientUserId: string | null;
    recipientEmail: string;
    recipientUsername: string | null;
    fromEmail: string;
    replyToEmail: string | null;
    category: string;
    subject: string;
    summary: string;
    messageLabel: string;
    messageBody: string;
    noteLabel: string | null;
    noteBody: string | null;
    provider: string;
    status: string;
    providerMessageId: string | null;
    errorMessage: string | null;
    sentByAdminId: string | null;
    sentByLabel: string;
    createdAt: string;
  }>;
  analyticsEvents: Array<Omit<AnalyticsEventRecord, 'createdAt'> & { createdAt: string }>;
  auditLogs: Array<Omit<AuditLogRecord, 'createdAt'> & { createdAt: string }>;
  botKeyLinks?: Array<
    Omit<BotKeyLinkRecord, 'expiresAt' | 'createdAt' | 'updatedAt'> & {
      expiresAt: string;
      createdAt: string;
      updatedAt: string;
    }
  >;
  hostedScripts?: Array<
    Omit<HostedScriptRecord, 'lastAccessedAt' | 'createdAt' | 'updatedAt'> & {
      lastAccessedAt: string | null;
      createdAt: string;
      updatedAt: string;
    }
  >;
  nextEventId: number;
  nextAnalyticsId: number;
  nextAuditId: number;
}

const DEFAULT_LOADER_CODE = `-- Naero Unified Loader v2.0.0
-- Endpoint: https://naero.cyou/api/loader
-- What this loader does (transparent by design):
--   1. Reads your license key from loader varargs: loadstring(...)("NR-...")
--      or an explicit script_key / NaeroKey value you set before running.
--   2. Sends ONLY { key, loaderVersion, nonce } over HTTPS POST to verify
--      your key on the server (no HWID, file, or device data is collected).
--   3. Fails closed unless the server returns valid=true, status="valid",
--      the matching nonce, and a signed integrity token.

local HttpService = game:GetService("HttpService")
local CoreGui = game:GetService("CoreGui")

local VERSION = "2.0.0"
local VALIDATOR_URL = "https://naero.cyou/api/keys/validate"

local function readProvidedKey(...)
    local argKey = ...
    if type(argKey) == "string" and #argKey > 0 then
        return argKey:match("^%s*(.-)%s*$")
    end
    local env = (type(getgenv) == "function" and getgenv()) or _G
    if type(env) == "table" then
        local raw = rawget(env, "script_key") or rawget(env, "NaeroKey")
        if type(raw) == "string" and #raw > 0 then
            return raw:match("^%s*(.-)%s*$")
        end
    end
    return nil
end

local function makeNonce()
    local ok, guid = pcall(function()
        return HttpService:GenerateGUID(false)
    end)
    if ok and type(guid) == "string" then
        local cleaned = guid:gsub("[^%w_-]", "")
        if #cleaned >= 8 then
            return cleaned:sub(1, 32)
        end
    end
    return tostring(os.time()) .. "_" .. tostring(math.random(100000, 999999))
end

local function validateKey(userKey)
    if type(userKey) ~= "string" then
        return false, "missing_key"
    end
    userKey = userKey:match("^%s*(.-)%s*$")
    if #userKey < 8 or #userKey > 80 then
        return false, "invalid_format"
    end

    local requestFn = request or http_request or (syn and syn.request)
    if type(requestFn) ~= "function" then
        return false, "unsupported_executor"
    end

    local nonce = makeNonce()
    local ok, response = pcall(function()
        return requestFn({
            Url = VALIDATOR_URL,
            Method = "POST",
            Headers = {
                ["Content-Type"] = "application/json",
                ["Accept"] = "application/json",
            },
            Body = HttpService:JSONEncode({
                key = userKey,
                loaderVersion = VERSION,
                nonce = nonce,
            }),
        })
    end)

    if not ok or type(response) ~= "table" or response.StatusCode ~= 200 then
        return false, "validation_failed"
    end

    local decodedOk, decoded = pcall(function()
        return HttpService:JSONDecode(response.Body)
    end)
    if not decodedOk or type(decoded) ~= "table" then
        return false, "invalid_response"
    end

    -- Verify exact server receipt fields, echoed nonce, and 64-char hex HMAC token format
    local token = decoded.integrityToken
    local validToken = type(token) == "string" and #token == 64 and token:match("^[0-9a-fA-F]+$") ~= nil
    if decoded.valid ~= true or decoded.status ~= "valid" or decoded.nonce ~= nonce or not validToken then
        return false, type(decoded.status) == "string" and decoded.status or "invalid_receipt"
    end

    return true, "valid"
end

local function showStatusGui(titleText, isOk)
    local parent = (gethui and gethui()) or CoreGui
    local old = parent:FindFirstChild("NaeroStatusGui")
    if old then old:Destroy() end

    local gui = Instance.new("ScreenGui")
    gui.Name = "NaeroStatusGui"
    gui.ResetOnSpawn = false
    gui.Parent = parent

    local frame = Instance.new("Frame")
    frame.Size = UDim2.new(0, 280, 0, 118)
    frame.Position = UDim2.new(0.5, -140, 0.5, -59)
    frame.BackgroundColor3 = Color3.fromRGB(16, 16, 20)
    frame.BorderSizePixel = 0
    frame.Active = true
    frame.Draggable = true
    frame.Parent = gui

    local corner = Instance.new("UICorner")
    corner.CornerRadius = UDim.new(0, 14)
    corner.Parent = frame

    local stroke = Instance.new("UIStroke")
    stroke.Color = isOk and Color3.fromRGB(60, 180, 110) or Color3.fromRGB(181, 31, 50)
    stroke.Thickness = 1.2
    stroke.Parent = frame

    local label = Instance.new("TextLabel")
    label.Size = UDim2.new(1, -24, 0, 48)
    label.Position = UDim2.new(0, 12, 0, 18)
    label.BackgroundTransparency = 1
    label.Text = titleText
    label.TextColor3 = Color3.fromRGB(242, 241, 237)
    label.Font = Enum.Font.GothamBold
    label.TextSize = 20
    label.Parent = frame

    local close = Instance.new("TextButton")
    close.Size = UDim2.new(0, 100, 0, 28)
    close.Position = UDim2.new(0.5, -50, 1, -38)
    close.BackgroundColor3 = Color3.fromRGB(242, 241, 237)
    close.TextColor3 = Color3.fromRGB(10, 10, 12)
    close.Font = Enum.Font.GothamSemibold
    close.TextSize = 13
    close.Text = "Close"
    close.BorderSizePixel = 0
    close.Parent = frame

    local btnCorner = Instance.new("UICorner")
    btnCorner.CornerRadius = UDim.new(0, 8)
    btnCorner.Parent = close

    close.MouseButton1Click:Connect(function()
        gui:Destroy()
    end)
end

-- Enforce key check BEFORE running anything else (fails closed on any error)
local providedKey = readProvidedKey(...)
local ok, status = validateKey(providedKey)
providedKey = nil

if not ok then
    showStatusGui("Key Required (" .. tostring(status) .. ")", false)
    return false, status
end

showStatusGui("Verified", true)
return true
`;

function createDefaultPlans(): AccessPlanRecord[] {
  const now = new Date();
  return [
    {
      id: 'plan-24h',
      slug: '24h',
      name: '24 Hours',
      durationHours: 24,
      checkpointCount: 2,
      description: 'Standard 24-hour execution window across all Naero hubs.',
      enabled: true,
      sortOrder: 1,
      updatedAt: now,
    },
    {
      id: 'plan-48h',
      slug: '48h',
      name: '48 Hours',
      durationHours: 48,
      checkpointCount: 4,
      description: 'Extended 48-hour session with priority module routing.',
      enabled: true,
      sortOrder: 2,
      updatedAt: now,
    },
    {
      id: 'plan-72h',
      slug: '72h',
      name: '72 Hours',
      durationHours: 72,
      checkpointCount: 5,
      description: 'Maximum 72-hour license window for continuous deployment.',
      enabled: true,
      sortOrder: 3,
      updatedAt: now,
    },
  ];
}

function createDefaultLootlabsSettings(): LootlabsSettingsRecord {
  const envSecret = process.env['LOOTLABS_POSTBACK_SECRET']?.trim();
  const initialSecret = envSecret || generateOpaqueToken(24);
  const envAntiBypass = process.env['LOOTLABS_ANTI_BYPASS_TOKEN']?.trim();
  const initialAntiBypass = envAntiBypass || `ab_${generateOpaqueToken(24)}`;
  return {
    id: 'default',
    enabled: false,
    apiTokenEncrypted: null,
    postbackSecretHash: initialSecret ? hmacTokenHash(initialSecret) : null,
    postbackSecretPreview: initialSecret ? maskSecretPreview(initialSecret) : null,
    antiBypassTokenEncrypted: initialAntiBypass ? sealSecretText(initialAntiBypass) : null,
    antiBypassTokenPreview: initialAntiBypass ? maskSecretPreview(initialAntiBypass) : null,
    antiBypassEnabled: true,
    dynamicLinkEnabled: true,
    dynamicTierId: 1,
    dynamicTaskCount: 3,
    dynamicTheme: 1,
    dynamicThumbnail: null,
    publicVerificationUrl: 'https://naero.cyou/verify',
    returnUrl: 'https://naero.cyou/verify',
    postbackUrl: 'https://naero.cyou/api/lootlabs/postback',
    claimUrl: 'https://naero.cyou/claim',
    loaderUrl: 'https://naero.cyou/api/loader',
    sessionTtlMinutes: 45,
    allowedRedirectDomains: [
      'lootlabs.gg',
      'loot-link.com',
      'lootdest.org',
      'lootdest.info',
      'lootdest.net',
      'loot-links.com',
      'naero.cyou',
    ],
    checkpointLinks: [
      { index: 1, label: 'Checkpoint 1', url: '', enabled: false },
      { index: 2, label: 'Checkpoint 2', url: '', enabled: false },
      { index: 3, label: 'Checkpoint 3', url: '', enabled: false },
      { index: 4, label: 'Checkpoint 4', url: '', enabled: false },
      { index: 5, label: 'Checkpoint 5', url: '', enabled: false },
    ],
    updatedByAdminId: null,
    updatedAt: new Date(),
  };
}

function createDefaultLocalFortressState(): FortressLocalState {
  const now = new Date().toISOString();
  const plans = createDefaultPlans().map((p) => ({ ...p, updatedAt: p.updatedAt.toISOString() }));
  const ll = createDefaultLootlabsSettings();
  return {
    adminRoles: [],
    accessPlans: plans,
    accessKeys: [],
    verificationSessions: [],
    verificationCheckpoints: [],
    checkpointEvents: [],
    keyClaims: [],
    lootlabsSettings: { ...ll, updatedAt: ll.updatedAt.toISOString() },
    loaderVersions: [
      {
        id: 'loader-v1-0-0',
        version: '1.0.0',
        code: DEFAULT_LOADER_CODE,
        notes: 'Initial unified Naero loader bootstrapper.',
        status: 'published',
        checksum: computeChecksum(DEFAULT_LOADER_CODE),
        authorId: null,
        authorLabel: 'System',
        publishedById: null,
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    loaderSettings: {
      id: 'default',
      publicEndpoint: 'https://naero.cyou/api/loader',
      requireValidKey: true,
      autoObfuscate: true,
      minLoaderVersion: '1.0.0',
      contentType: 'text/plain',
      updatedByAdminId: null,
      updatedAt: now,
    },
    analyticsEvents: [],
    auditLogs: [],
    botHostSettings: {
      id: 'default',
      envEncrypted: null,
      autoStart: true,
      rebuilderConfig: createDefaultBotRebuilderConfig(),
      updatedByAdminId: null,
      updatedAt: now,
    },
    telegramBotSettings: {
      id: 'default',
      envEncrypted: null,
      autoStart: true,
      config: createDefaultTelegramConfig(),
      updatedByAdminId: null,
      updatedAt: now,
    },
    telegramBotState: {},
    appSettings: {
      id: 'default',
      appName: 'Naero',
      websiteUrl: 'https://naero.cyou',
      maintenanceMode: false,
      maintenanceMessage: 'Naero is undergoing scheduled maintenance. Please check back shortly.',
      allowRegistrations: true,
      requireEmailVerification: true,
      sessionTtlHours: 720,
      apiRateLimitPerMin: 60,
      loaderDefaultEndpoint: 'https://naero.cyou/api/loader',
      updatedByAdminId: null,
      updatedAt: now,
    },
    integrationSecrets: [],
    integrationStatuses: [],
    discordRequests: [],
    botKeyLinks: [],
    hostedScripts: [],
    nextEventId: 1,
    nextAnalyticsId: 1,
    nextAuditId: 1,
  };
}

export function createDefaultBotNameStyle(): BotNameStyleConfig {
  return {
    fontId: 1,
    effectId: 2,
    colors: ['#FFFFFF', '#5865F2'],
    syncRoleColor: true,
    applyUnicodeFont: false,
  };
}

export function createDefaultBotOnboardingConfig() {
  return {
    enabled: true,
    title: 'Customize Your Pings',
    description:
      'Pick the exact notifications you want to receive. Select or unselect any role below at any time — zero unwanted spam.',
    footerNote: 'You can change your notification preferences anytime.',
    channelMode: 'select' as const,
    requireVerified: false,
    roles: [
      {
        id: 'announcements',
        label: 'Announcements',
        roleName: 'Ping · Announcements',
        emoji: '📢',
        description: 'Major hub updates, server news, and important alerts',
        colorHex: '#5865F2',
      },
      {
        id: 'script-updates',
        label: 'Script Updates',
        roleName: 'Ping · Script Updates',
        emoji: '⚡',
        description: 'New releases, patches, and loader changelogs',
        colorHex: '#818CF8',
      },
      {
        id: 'giveaways',
        label: 'Giveaways & Events',
        roleName: 'Ping · Giveaways',
        emoji: '🎁',
        description: 'Community giveaways, key drops, and special events',
        colorHex: '#A855F7',
      },
      {
        id: 'status-alerts',
        label: 'Status Alerts',
        roleName: 'Ping · Status Alerts',
        emoji: '🟢',
        description: 'Executor compatibility, maintenance, and uptime notices',
        colorHex: '#3FDC9A',
      },
      {
        id: 'sneak-peeks',
        label: 'Sneak Peeks',
        roleName: 'Ping · Sneak Peeks',
        emoji: '👀',
        description: 'Early previews of upcoming scripts and features',
        colorHex: '#FFC861',
      },
    ],
  };
}

export function createDefaultBotRebuilderConfig(): BotHostRebuilderConfig {
  return {
    brandName: 'Naero',
    footerText: 'Naero · Automated Access & Community Platform',
    accentColorHex: '#B51F32',
    wipeBeforeRebuild: true,
    addMissingOnly: false,
    includeStatsChannels: true,
    includeVoiceChannels: true,
    includeSupportCategory: true,
    includeCreationsCategory: true,
    includeYoutubeCategory: true,
    youtubeEnabled: false,
    youtubeChannelUrl: '',
    youtubeChannelId: '',
    youtubePingEveryone: false,
    syncAppearance: true,
    publishPanels: true,
    rebuildPanels: true,
    presenceStatus: 'online',
    presenceText: '',
    presenceLogoUrl: '',
    autoRestartOnCrash: true,
    alwaysOnline: true,
    savedUsername: 'Naero',
    savedBio: '',
    savedAvatarUrl: '',
    savedBannerUrl: '',
    ownerRoleName: 'The Whale himself',
    ownerUsername: 'Felix',
    panelBannerUrl: '',
    nameStyle: createDefaultBotNameStyle(),
    onboarding: { ...createDefaultBotOnboardingConfig(), enabled: false },
  };
}

function mergeRebuilderConfig(
  base: BotHostRebuilderConfig,
  patch?: Partial<BotHostRebuilderConfig> | null
): BotHostRebuilderConfig {
  const defaults = createDefaultBotRebuilderConfig();
  const defaultOnboarding = createDefaultBotOnboardingConfig();
  const nextOnboarding = {
    ...defaultOnboarding,
    ...(base.onboarding ?? {}),
    ...(patch?.onboarding ?? {}),
    roles: Array.isArray(patch?.onboarding?.roles)
      ? patch!.onboarding!.roles
      : Array.isArray(base.onboarding?.roles)
        ? base.onboarding!.roles
        : defaultOnboarding.roles,
  };
  return {
    ...defaults,
    ...base,
    ...(patch ?? {}),
    nameStyle: {
      ...createDefaultBotNameStyle(),
      ...(base.nameStyle ?? {}),
      ...(patch?.nameStyle ?? {}),
    },
    onboarding: nextOnboarding,
    customInvites: Array.isArray(patch?.customInvites)
      ? patch!.customInvites
      : Array.isArray(base.customInvites)
        ? base.customInvites
        : [],
  };
}

export function createDefaultTelegramConfig(): TelegramBotHostConfig {
  return {
    brandName: 'Naero',
    welcomeText:
      'Welcome to Naero — complete verification, claim a personal license key, grab your PC or Mobile loader, or open a support ticket straight from the menu.',
    footerText: 'Naero · Telegram Access & Support Hub',
    supportEnabled: true,
    verifyEnabled: true,
    keyClaimEnabled: true,
    loaderMenuEnabled: true,
    alwaysOnline: true,
    autoRestartOnCrash: true,
  };
}

function mergeTelegramConfig(
  base: TelegramBotHostConfig,
  patch?: Partial<TelegramBotHostConfig> | null
): TelegramBotHostConfig {
  return {
    ...createDefaultTelegramConfig(),
    ...base,
    ...(patch ?? {}),
  };
}

function getFortressLocal(): FortressLocalState {
  const root = readLocalStore();
  const raw = root.fortress as FortressLocalState | undefined;
  if (!raw || !Array.isArray(raw.accessPlans) || raw.accessPlans.length === 0) {
    const initialized = createDefaultLocalFortressState();
    root.fortress = initialized as unknown as Record<string, unknown>;
    writeLocalStore(root);
    return initialized;
  }
  return {
    ...createDefaultLocalFortressState(),
    ...raw,
  };
}

function saveFortressLocal(state: FortressLocalState): void {
  const root = readLocalStore();
  root.fortress = state as unknown as Record<string, unknown>;
  writeLocalStore(root);
}

let pgSeedPromise: Promise<void> | null = null;

export async function ensureFortressSeeded(): Promise<void> {
  const db = getDrizzleDb();
  if (!db) {
    getFortressLocal();
    return;
  }
  await ensurePostgresSchema();
  if (!pgSeedPromise) {
    pgSeedPromise = (async () => {
      const existingPlans = await db.select().from(schema.accessPlans).limit(1);
      if (existingPlans.length === 0) {
        const defaults = createDefaultPlans();
        await db.insert(schema.accessPlans).values(defaults).onConflictDoNothing();
      }

      const existingLl = await db
        .select()
        .from(schema.lootlabsSettings)
        .where(eq(schema.lootlabsSettings.id, 'default'))
        .limit(1);
      if (existingLl.length === 0) {
        await db.insert(schema.lootlabsSettings).values(createDefaultLootlabsSettings()).onConflictDoNothing();
      }

      const existingLoaders = await db.select().from(schema.loaderVersions).limit(1);
      if (existingLoaders.length === 0) {
        const now = new Date();
        await db
          .insert(schema.loaderVersions)
          .values({
            id: 'loader-v1-0-0',
            version: '1.0.0',
            code: DEFAULT_LOADER_CODE,
            notes: 'Initial unified Naero loader bootstrapper.',
            status: 'published',
            checksum: computeChecksum(DEFAULT_LOADER_CODE),
            authorId: null,
            authorLabel: 'System',
            publishedById: null,
            publishedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }

      const existingLoaderSettings = await db
        .select()
        .from(schema.loaderSettings)
        .where(eq(schema.loaderSettings.id, 'default'))
        .limit(1);
      if (existingLoaderSettings.length === 0) {
        await db
          .insert(schema.loaderSettings)
          .values({
            id: 'default',
            publicEndpoint: 'https://naero.cyou/api/loader',
            requireValidKey: true,
            autoObfuscate: true,
            minLoaderVersion: '1.0.0',
            contentType: 'text/plain',
            updatedAt: new Date(),
          })
          .onConflictDoNothing();
      }

      const existingAppSettings = await db
        .select()
        .from(schema.appSettings)
        .where(eq(schema.appSettings.id, 'default'))
        .limit(1);
      if (existingAppSettings.length === 0) {
        await db
          .insert(schema.appSettings)
          .values({
            id: 'default',
            appName: 'Naero',
            websiteUrl: process.env['APP_URL']?.trim() || 'https://naero.cyou',
            maintenanceMode: false,
            maintenanceMessage: 'Naero is undergoing scheduled maintenance. Please check back shortly.',
            allowRegistrations: true,
            requireEmailVerification: true,
            sessionTtlHours: 720,
            apiRateLimitPerMin: 60,
            loaderDefaultEndpoint: 'https://naero.cyou/api/loader',
            updatedAt: new Date(),
          })
          .onConflictDoNothing();
      }
    })().catch((err) => {
      pgSeedPromise = null;
      throw err;
    });
  }
  await pgSeedPromise;
}

export function resolveEffectiveKeyStatus(key: Pick<AccessKeyRecord, 'status' | 'expiresAt' | 'maxUses' | 'usageCount'>): string {
  if (key.status === 'revoked' || key.status === 'suspended') {
    return key.status;
  }
  if (new Date(key.expiresAt).getTime() <= Date.now()) {
    return 'expired';
  }
  if (key.maxUses > 0 && key.usageCount >= key.maxUses) {
    return key.status === 'redeemed' ? 'redeemed' : 'usage_limit_reached';
  }
  return key.status;
}

export const fortressStore = {
  // ---------------- AUDIT & ANALYTICS LOGGING ----------------
  async recordAuditLog(input: {
    eventType: string;
    actorType: 'admin' | 'system' | 'user' | 'provider';
    actorId?: string | null;
    actorLabel?: string;
    targetType?: string | null;
    targetId?: string | null;
    result?: 'success' | 'rejected' | 'failure';
    ipAddress?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const cleanMeta = sanitizeAuditMetadata(input.metadata);
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db.insert(schema.auditLogs).values({
        eventType: input.eventType,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        actorLabel: input.actorLabel || 'System',
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        result: input.result || 'success',
        ipAddress: input.ipAddress ?? null,
        metadataJson: cleanMeta,
        createdAt: new Date(),
      });
      return;
    }
    const state = getFortressLocal();
    state.auditLogs.unshift({
      id: state.nextAuditId++,
      eventType: input.eventType,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      actorLabel: input.actorLabel || 'System',
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      result: input.result || 'success',
      ipAddress: input.ipAddress ?? null,
      metadataJson: cleanMeta,
      createdAt: new Date().toISOString(),
    });
    if (state.auditLogs.length > 1000) {
      state.auditLogs = state.auditLogs.slice(0, 1000);
    }
    saveFortressLocal(state);
  },

  async recordAnalyticsEvent(input: {
    eventType: string;
    planId?: string | null;
    checkpointIndex?: number | null;
    userId?: string | null;
    statusCode?: number | null;
    durationMs?: number | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const cleanMeta = sanitizeAuditMetadata(input.metadata);
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db.insert(schema.analyticsEvents).values({
        eventType: input.eventType,
        planId: input.planId ?? null,
        checkpointIndex: input.checkpointIndex ?? null,
        userId: input.userId ?? null,
        statusCode: input.statusCode ?? null,
        durationMs: input.durationMs ?? null,
        metadataJson: cleanMeta,
        createdAt: new Date(),
      });
      return;
    }
    const state = getFortressLocal();
    state.analyticsEvents.push({
      id: state.nextAnalyticsId++,
      eventType: input.eventType,
      planId: input.planId ?? null,
      checkpointIndex: input.checkpointIndex ?? null,
      userId: input.userId ?? null,
      statusCode: input.statusCode ?? null,
      durationMs: input.durationMs ?? null,
      metadataJson: cleanMeta,
      createdAt: new Date().toISOString(),
    });
    if (state.analyticsEvents.length > 5000) {
      state.analyticsEvents = state.analyticsEvents.slice(-5000);
    }
    saveFortressLocal(state);
  },

  // ---------------- ADMIN ROLES ----------------
  async countActiveAdmins(): Promise<number> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.adminRoles)
        .where(eq(schema.adminRoles.active, true));
      return rows[0]?.count ?? 0;
    }
    const state = getFortressLocal();
    return state.adminRoles.filter((r) => r.active).length;
  },

  async getAdminRoleForUser(userId: string): Promise<AdminRoleRecord | null> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.adminRoles)
        .where(and(eq(schema.adminRoles.userId, userId), eq(schema.adminRoles.active, true)))
        .limit(1);
      return rows[0] ?? null;
    }
    const state = getFortressLocal();
    const match = state.adminRoles.find((r) => r.userId === userId && r.active);
    return match
      ? { ...match, createdAt: new Date(match.createdAt), updatedAt: new Date(match.updatedAt) }
      : null;
  },

  async grantAdminRole(input: {
    userId: string;
    role?: 'super_admin' | 'admin' | 'moderator';
    permissions?: string[];
    grantedBy?: string | null;
  }): Promise<AdminRoleRecord> {
    const now = new Date();
    const roleName = input.role || 'admin';
    const perms = input.permissions ?? ['*'];
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const existing = await db
        .select()
        .from(schema.adminRoles)
        .where(eq(schema.adminRoles.userId, input.userId))
        .limit(1);
      await db
        .update(schema.users)
        .set({ role: roleName, updatedAt: now })
        .where(eq(schema.users.id, input.userId));

      if (existing[0]) {
        const updated = await db
          .update(schema.adminRoles)
          .set({ role: roleName, permissions: perms, active: true, grantedBy: input.grantedBy ?? null, updatedAt: now })
          .where(eq(schema.adminRoles.userId, input.userId))
          .returning();
        return updated[0];
      }
      const inserted = await db
        .insert(schema.adminRoles)
        .values({
          id: crypto.randomUUID(),
          userId: input.userId,
          role: roleName,
          permissions: perms,
          grantedBy: input.grantedBy ?? null,
          active: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted[0];
    }

    const root = readLocalStore();
    const user = root.users.find((u) => u.id === input.userId);
    if (user) {
      user.role = roleName;
      user.updatedAt = now.toISOString();
      writeLocalStore(root);
    }

    const state = getFortressLocal();
    const existing = state.adminRoles.find((r) => r.userId === input.userId);
    if (existing) {
      existing.role = roleName;
      existing.permissions = perms;
      existing.active = true;
      existing.grantedBy = input.grantedBy ?? null;
      existing.updatedAt = now.toISOString();
      saveFortressLocal(state);
      return { ...existing, createdAt: new Date(existing.createdAt), updatedAt: now };
    }
    const created: AdminRoleRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      role: roleName,
      permissions: perms,
      grantedBy: input.grantedBy ?? null,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    state.adminRoles.push({
      ...created,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    saveFortressLocal(state);
    return created;
  },

  // ---------------- ACCESS PLANS ----------------
  async listAccessPlans(onlyEnabled = false): Promise<AccessPlanRecord[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = onlyEnabled
        ? await db
            .select()
            .from(schema.accessPlans)
            .where(eq(schema.accessPlans.enabled, true))
            .orderBy(schema.accessPlans.sortOrder)
        : await db.select().from(schema.accessPlans).orderBy(schema.accessPlans.sortOrder);
      return rows;
    }
    const state = getFortressLocal();
    return state.accessPlans
      .filter((p) => (onlyEnabled ? p.enabled : true))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p) => ({ ...p, updatedAt: new Date(p.updatedAt) }));
  },

  async getAccessPlanById(id: string): Promise<AccessPlanRecord | null> {
    const plans = await this.listAccessPlans(false);
    return plans.find((p) => p.id === id || p.slug === id) ?? null;
  },

  async updateAccessPlan(
    id: string,
    patch: Partial<Pick<AccessPlanRecord, 'name' | 'durationHours' | 'checkpointCount' | 'description' | 'enabled'>>
  ): Promise<AccessPlanRecord | null> {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.accessPlans)
        .set({ ...patch, updatedAt: now })
        .where(eq(schema.accessPlans.id, id))
        .returning();
      return updated[0] ?? null;
    }
    const state = getFortressLocal();
    const target = state.accessPlans.find((p) => p.id === id);
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: now.toISOString() });
    saveFortressLocal(state);
    return { ...target, updatedAt: now };
  },

  // ---------------- KEYS & KEY GENERATOR & LUA VALIDATOR ----------------
  async generateAdminKeys(input: {
    count: number;
    prefix: string;
    expirationHours: number;
    lifetime?: boolean;
    maxUses: number;
    planId?: string | null;
    tier: string;
    boundUserId?: string | null;
    allowedLoaderVersion?: string | null;
    notes?: string | null;
    createdByAdminId: string;
  }): Promise<Array<{ record: AccessKeyRecord; plaintextKey: string }>> {
    const results: Array<{ record: AccessKeyRecord; plaintextKey: string }> = [];
    const now = new Date();
    const isLifetime = input.lifetime === true || input.expirationHours === 0;
    const boundedHours = isLifetime
      ? 0
      : Math.min(MAX_FINITE_KEY_HOURS, Math.max(1, Math.round(input.expirationHours || 24)));
    const expiresAt = isLifetime
      ? new Date(LIFETIME_EXPIRES_AT_ISO)
      : new Date(now.getTime() + boundedHours * 60 * 60 * 1000);
    const db = getDrizzleDb();

    if (db) {
      await ensureFortressSeeded();
      await db.transaction(async (tx) => {
        for (let i = 0; i < input.count; i++) {
          let plaintextKey = generateSecureAccessKey(input.prefix);
          let keyHash = hmacKeyHash(plaintextKey);
          // Guard against astronomical CSPRNG collision
          const dup = await tx
            .select({ id: schema.accessKeys.id })
            .from(schema.accessKeys)
            .where(eq(schema.accessKeys.keyHash, keyHash))
            .limit(1);
          if (dup[0]) {
            plaintextKey = generateSecureAccessKey(input.prefix);
            keyHash = hmacKeyHash(plaintextKey);
          }

          const row = await tx
            .insert(schema.accessKeys)
            .values({
              id: crypto.randomUUID(),
              keyHash,
              keyPreview: maskAccessKey(plaintextKey),
              keyPrefix: input.prefix.toUpperCase().slice(0, 10) || 'NR',
              planId: input.planId ?? null,
              tier: input.tier,
              status: 'unclaimed',
              maxUses: input.maxUses,
              usageCount: 0,
              userId: input.boundUserId ?? null,
              guestId: null,
              boundUserId: input.boundUserId ?? null,
              allowedLoaderVersion: input.allowedLoaderVersion?.trim() || null,
              notes: input.notes?.trim() || null,
              createdByAdminId: input.createdByAdminId,
              expiresAt,
              createdAt: now,
            })
            .returning();
          results.push({ record: row[0], plaintextKey });
        }
      });
      return results;
    }

    const state = getFortressLocal();
    const existingHashes = new Set(state.accessKeys.map((k) => k.keyHash));
    for (let i = 0; i < input.count; i++) {
      let plaintextKey = generateSecureAccessKey(input.prefix);
      let keyHash = hmacKeyHash(plaintextKey);
      while (existingHashes.has(keyHash)) {
        plaintextKey = generateSecureAccessKey(input.prefix);
        keyHash = hmacKeyHash(plaintextKey);
      }
      existingHashes.add(keyHash);
      const record: AccessKeyRecord = {
        id: crypto.randomUUID(),
        keyHash,
        keyPreview: maskAccessKey(plaintextKey),
        keyPrefix: input.prefix.toUpperCase().slice(0, 10) || 'NR',
        planId: input.planId ?? null,
        tier: input.tier,
        status: 'unclaimed',
        maxUses: input.maxUses,
        usageCount: 0,
        userId: input.boundUserId ?? null,
        guestId: null,
        boundUserId: input.boundUserId ?? null,
        allowedLoaderVersion: input.allowedLoaderVersion?.trim() || null,
        notes: input.notes?.trim() || null,
        createdByAdminId: input.createdByAdminId,
        redeemedByUserId: null,
        redeemedAt: null,
        lastValidatedAt: null,
        expiresAt,
        createdAt: now,
      };
      state.accessKeys.unshift({
        ...record,
        redeemedAt: null,
        lastValidatedAt: null,
        expiresAt: expiresAt.toISOString(),
        createdAt: now.toISOString(),
      });
      results.push({ record, plaintextKey });
    }
    saveFortressLocal(state);
    return results;
  },

  async listAdminKeys(filters: { search?: string; status?: string; limit?: number }): Promise<
    Array<AccessKeyRecord & { effectiveStatus: string; username?: string | null; redeemedUsername?: string | null }>
  > {
    const limit = Math.min(250, Math.max(1, filters.limit ?? 100));
    const search = filters.search?.trim().toLowerCase() || '';
    const statusFilter = filters.status?.trim().toLowerCase() || 'all';

    const db = getDrizzleDb();
    let keys: AccessKeyRecord[] = [];
    let userMap = new Map<string, string>();

    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.accessKeys)
        .orderBy(desc(schema.accessKeys.createdAt))
        .limit(400);
      keys = rows;
      const userRows = await db
        .select({ id: schema.users.id, displayUsername: schema.users.displayUsername })
        .from(schema.users);
      for (const u of userRows) {
        userMap.set(u.id, u.displayUsername);
      }
    } else {
      const root = readLocalStore();
      for (const u of root.users) {
        userMap.set(u.id, u.displayUsername);
      }
      const state = getFortressLocal();
      keys = state.accessKeys.map((k) => ({
        ...k,
        redeemedAt: k.redeemedAt ? new Date(k.redeemedAt) : null,
        lastValidatedAt: k.lastValidatedAt ? new Date(k.lastValidatedAt) : null,
        expiresAt: new Date(k.expiresAt),
        createdAt: new Date(k.createdAt),
      }));
    }

    return keys
      .map((k) => ({
        ...k,
        effectiveStatus: resolveEffectiveKeyStatus(k),
        username: k.userId ? userMap.get(k.userId) ?? null : k.boundUserId ? userMap.get(k.boundUserId) ?? null : null,
        redeemedUsername: k.redeemedByUserId ? userMap.get(k.redeemedByUserId) ?? null : null,
      }))
      .filter((k) => {
        const statusMatches =
          statusFilter === 'all' ||
          k.effectiveStatus === statusFilter ||
          k.status === statusFilter;
        const textMatches =
          !search ||
          k.keyPreview.toLowerCase().includes(search) ||
          k.tier.toLowerCase().includes(search) ||
          (k.notes || '').toLowerCase().includes(search) ||
          (k.username || '').toLowerCase().includes(search) ||
          (k.redeemedUsername || '').toLowerCase().includes(search) ||
          k.id.toLowerCase().includes(search);
        return statusMatches && textMatches;
      })
      .slice(0, limit);
  },

  async findAdminKeyById(id: string): Promise<AccessKeyRecord | null> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db.select().from(schema.accessKeys).where(eq(schema.accessKeys.id, id)).limit(1);
      return rows[0] ?? null;
    }
    const state = getFortressLocal();
    const match = state.accessKeys.find((k) => k.id === id);
    return match
      ? {
          ...match,
          redeemedAt: match.redeemedAt ? new Date(match.redeemedAt) : null,
          lastValidatedAt: match.lastValidatedAt ? new Date(match.lastValidatedAt) : null,
          expiresAt: new Date(match.expiresAt),
          createdAt: new Date(match.createdAt),
        }
      : null;
  },

  async updateAdminKey(
    id: string,
    patch: {
      status?: string;
      notes?: string | null;
      maxUses?: number;
      expiresAt?: Date;
      boundUserId?: string | null;
      allowedLoaderVersion?: string | null;
    }
  ): Promise<AccessKeyRecord | null> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.accessKeys)
        .set(patch)
        .where(eq(schema.accessKeys.id, id))
        .returning();
      return updated[0] ?? null;
    }
    const state = getFortressLocal();
    const match = state.accessKeys.find((k) => k.id === id);
    if (!match) return null;
    if (patch.status !== undefined) match.status = patch.status;
    if (patch.notes !== undefined) match.notes = patch.notes;
    if (patch.maxUses !== undefined) match.maxUses = patch.maxUses;
    if (patch.expiresAt !== undefined) match.expiresAt = patch.expiresAt.toISOString();
    if (patch.boundUserId !== undefined) match.boundUserId = patch.boundUserId;
    if (patch.allowedLoaderVersion !== undefined) match.allowedLoaderVersion = patch.allowedLoaderVersion;
    saveFortressLocal(state);
    return {
      ...match,
      redeemedAt: match.redeemedAt ? new Date(match.redeemedAt) : null,
      lastValidatedAt: match.lastValidatedAt ? new Date(match.lastValidatedAt) : null,
      expiresAt: new Date(match.expiresAt),
      createdAt: new Date(match.createdAt),
    };
  },

  async deleteAdminKey(id: string): Promise<boolean> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const deleted = await db
        .delete(schema.accessKeys)
        .where(eq(schema.accessKeys.id, id))
        .returning({ id: schema.accessKeys.id });
      return deleted.length > 0;
    }
    const state = getFortressLocal();
    const before = state.accessKeys.length;
    state.accessKeys = state.accessKeys.filter((k) => k.id !== id);
    if (state.accessKeys.length === before) return false;
    saveFortressLocal(state);
    return true;
  },

  async validateLuaKey(input: {
    rawKey: string;
    loaderVersion?: string;
    userId?: string;
    consumeUse?: boolean;
  }): Promise<{
    status: 'valid' | 'invalid' | 'expired' | 'revoked' | 'suspended' | 'usage_limit_reached';
    valid: boolean;
    tier?: string;
    expiresAt?: Date;
    remainingUses?: number | null;
    keyId?: string;
    keyPreview?: string;
  }> {
    const cleanKey = input.rawKey.trim().toUpperCase();
    const keyHash = hmacKeyHash(cleanKey);
    const now = new Date();
    const consume = input.consumeUse !== false;

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.accessKeys)
        .where(eq(schema.accessKeys.keyHash, keyHash))
        .limit(1);
      const found = rows[0];

      if (!found) {
        // Fallback check against legacy licenseKeys table
        const legacy = await db
          .select()
          .from(schema.licenseKeys)
          .where(eq(schema.licenseKeys.keyValue, cleanKey))
          .limit(1);
        const leg = legacy[0];
        if (!leg) {
          return { status: 'invalid', valid: false };
        }
        if (leg.status === 'revoked') {
          return { status: 'revoked', valid: false, keyPreview: maskAccessKey(cleanKey) };
        }
        if (leg.status === 'suspended') {
          return { status: 'suspended', valid: false, keyPreview: maskAccessKey(cleanKey) };
        }
        if (new Date(leg.expiresAt).getTime() <= now.getTime()) {
          return { status: 'expired', valid: false, keyPreview: maskAccessKey(cleanKey) };
        }
        return {
          status: 'valid',
          valid: true,
          tier: leg.tier,
          expiresAt: leg.expiresAt,
          remainingUses: null,
          keyId: leg.id,
          keyPreview: maskAccessKey(cleanKey),
        };
      }

      if (found.status === 'revoked') {
        return { status: 'revoked', valid: false, keyId: found.id, keyPreview: found.keyPreview };
      }
      if (found.status === 'suspended') {
        return { status: 'suspended', valid: false, keyId: found.id, keyPreview: found.keyPreview };
      }
      if (new Date(found.expiresAt).getTime() <= now.getTime()) {
        if (found.status === 'active' || found.status === 'unclaimed') {
          await db
            .update(schema.accessKeys)
            .set({ status: 'expired' })
            .where(eq(schema.accessKeys.id, found.id));
        }
        return { status: 'expired', valid: false, keyId: found.id, keyPreview: found.keyPreview };
      }
      if (found.maxUses > 0 && found.usageCount >= found.maxUses) {
        return {
          status: 'usage_limit_reached',
          valid: false,
          keyId: found.id,
          keyPreview: found.keyPreview,
        };
      }
      if (found.boundUserId && (!input.userId || found.boundUserId !== input.userId)) {
        return { status: 'invalid', valid: false, keyId: found.id, keyPreview: found.keyPreview };
      }
      if (
        found.allowedLoaderVersion &&
        (!input.loaderVersion || found.allowedLoaderVersion !== input.loaderVersion.trim())
      ) {
        return { status: 'invalid', valid: false, keyId: found.id, keyPreview: found.keyPreview };
      }

      if (consume) {
        const updated = await db
          .update(schema.accessKeys)
          .set({
            usageCount: sql`${schema.accessKeys.usageCount} + 1`,
            status:
              found.status === 'unclaimed'
                ? found.maxUses === 1
                  ? 'redeemed'
                  : 'active'
                : found.maxUses === 1
                  ? 'redeemed'
                  : found.status,
            redeemedAt: found.redeemedAt ?? now,
            redeemedByUserId: found.redeemedByUserId ?? input.userId ?? found.userId ?? null,
            lastValidatedAt: now,
          })
          .where(
            and(
              eq(schema.accessKeys.id, found.id),
              found.maxUses > 0
                ? sql`${schema.accessKeys.usageCount} < ${found.maxUses}`
                : sql`true`
            )
          )
          .returning();

        if (!updated[0]) {
          return {
            status: 'usage_limit_reached',
            valid: false,
            keyId: found.id,
            keyPreview: found.keyPreview,
          };
        }
        const nextRow = updated[0];
        return {
          status: 'valid',
          valid: true,
          tier: nextRow.tier,
          expiresAt: nextRow.expiresAt,
          remainingUses: nextRow.maxUses > 0 ? Math.max(0, nextRow.maxUses - nextRow.usageCount) : null,
          keyId: nextRow.id,
          keyPreview: nextRow.keyPreview,
        };
      }

      return {
        status: 'valid',
        valid: true,
        tier: found.tier,
        expiresAt: found.expiresAt,
        remainingUses: found.maxUses > 0 ? Math.max(0, found.maxUses - found.usageCount) : null,
        keyId: found.id,
        keyPreview: found.keyPreview,
      };
    }

    // Local preview fallback
    const root = readLocalStore();
    const state = getFortressLocal();
    const found = state.accessKeys.find((k) => k.keyHash === keyHash);
    if (!found) {
      const leg = root.licenseKeys.find((k) => k.keyValue === cleanKey);
      if (!leg) return { status: 'invalid', valid: false };
      if (leg.status === 'revoked') return { status: 'revoked', valid: false };
      if (leg.status === 'suspended') return { status: 'suspended', valid: false };
      if (new Date(leg.expiresAt).getTime() <= now.getTime()) {
        return { status: 'expired', valid: false };
      }
      return {
        status: 'valid',
        valid: true,
        tier: leg.tier,
        expiresAt: new Date(leg.expiresAt),
        remainingUses: null,
        keyId: leg.id,
        keyPreview: maskAccessKey(cleanKey),
      };
    }

    if (found.status === 'revoked') {
      return { status: 'revoked', valid: false, keyId: found.id, keyPreview: found.keyPreview };
    }
    if (found.status === 'suspended') {
      return { status: 'suspended', valid: false, keyId: found.id, keyPreview: found.keyPreview };
    }
    if (new Date(found.expiresAt).getTime() <= now.getTime()) {
      if (found.status === 'active' || found.status === 'unclaimed') {
        found.status = 'expired';
        saveFortressLocal(state);
      }
      return { status: 'expired', valid: false, keyId: found.id, keyPreview: found.keyPreview };
    }
    if (found.maxUses > 0 && found.usageCount >= found.maxUses) {
      return {
        status: 'usage_limit_reached',
        valid: false,
        keyId: found.id,
        keyPreview: found.keyPreview,
      };
    }
    if (found.boundUserId && (!input.userId || found.boundUserId !== input.userId)) {
      return { status: 'invalid', valid: false, keyId: found.id, keyPreview: found.keyPreview };
    }
    if (
      found.allowedLoaderVersion &&
      (!input.loaderVersion || found.allowedLoaderVersion !== input.loaderVersion.trim())
    ) {
      return { status: 'invalid', valid: false, keyId: found.id, keyPreview: found.keyPreview };
    }

    if (consume) {
      found.usageCount += 1;
      found.lastValidatedAt = now.toISOString();
      if (!found.redeemedAt) found.redeemedAt = now.toISOString();
      if (!found.redeemedByUserId && (input.userId || found.userId)) {
        found.redeemedByUserId = input.userId ?? found.userId;
      }
      if (found.maxUses === 1) {
        found.status = 'redeemed';
      } else if (found.status === 'unclaimed') {
        found.status = 'active';
      }
      saveFortressLocal(state);
    }

    return {
      status: 'valid',
      valid: true,
      tier: found.tier,
      expiresAt: new Date(found.expiresAt),
      remainingUses: found.maxUses > 0 ? Math.max(0, found.maxUses - found.usageCount) : null,
      keyId: found.id,
      keyPreview: found.keyPreview,
    };
  },

  // ---------------- LOOTLABS & VERIFICATION SETTINGS ----------------
  async getLootlabsSettings(): Promise<LootlabsSettingsRecord> {
    const defaults = createDefaultLootlabsSettings();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.lootlabsSettings)
        .where(eq(schema.lootlabsSettings.id, 'default'))
        .limit(1);
      if (!rows[0]) return defaults;
      return {
        ...defaults,
        ...rows[0],
        antiBypassEnabled: rows[0].antiBypassEnabled ?? true,
        dynamicLinkEnabled: rows[0].dynamicLinkEnabled ?? true,
        dynamicTierId: rows[0].dynamicTierId ?? 1,
        dynamicTaskCount: rows[0].dynamicTaskCount ?? 3,
        dynamicTheme: rows[0].dynamicTheme ?? 1,
        dynamicThumbnail: rows[0].dynamicThumbnail ?? null,
      };
    }
    const state = getFortressLocal();
    return {
      ...defaults,
      ...state.lootlabsSettings,
      antiBypassEnabled: state.lootlabsSettings.antiBypassEnabled ?? true,
      dynamicLinkEnabled: state.lootlabsSettings.dynamicLinkEnabled ?? true,
      dynamicTierId: state.lootlabsSettings.dynamicTierId ?? 1,
      dynamicTaskCount: state.lootlabsSettings.dynamicTaskCount ?? 3,
      dynamicTheme: state.lootlabsSettings.dynamicTheme ?? 1,
      dynamicThumbnail: state.lootlabsSettings.dynamicThumbnail ?? null,
      updatedAt: new Date(state.lootlabsSettings.updatedAt),
    };
  },

  async updateLootlabsSettings(input: {
    enabled?: boolean;
    apiTokenPlain?: string | null;
    postbackSecretPlain?: string | null;
    antiBypassTokenPlain?: string | null;
    antiBypassEnabled?: boolean;
    dynamicLinkEnabled?: boolean;
    dynamicTierId?: number;
    dynamicTaskCount?: number;
    dynamicTheme?: number;
    dynamicThumbnail?: string | null;
    publicVerificationUrl?: string;
    returnUrl?: string;
    postbackUrl?: string;
    claimUrl?: string;
    loaderUrl?: string;
    sessionTtlMinutes?: number;
    allowedRedirectDomains?: string[];
    checkpointLinks?: CheckpointLinkConfig[];
    updatedByAdminId: string;
  }): Promise<LootlabsSettingsRecord> {
    const current = await this.getLootlabsSettings();
    const now = new Date();
    const keepOrReplaceSecret = (
      candidate: string | null | undefined,
      existingSealed: string | null
    ): { sealed: string | null; plainToMirror: string | null } => {
      if (candidate === null) {
        return { sealed: null, plainToMirror: null };
      }
      if (typeof candidate === 'string' && !isMaskedOrPlaceholderSecret(candidate)) {
        const trimmed = candidate.trim();
        return { sealed: sealSecretText(trimmed), plainToMirror: trimmed };
      }
      return { sealed: existingSealed, plainToMirror: null };
    };

    const apiTokenUpdate = keepOrReplaceSecret(input.apiTokenPlain, current.apiTokenEncrypted);
    const antiBypassUpdate = keepOrReplaceSecret(
      input.antiBypassTokenPlain,
      current.antiBypassTokenEncrypted
    );

    const hasRealPostback =
      typeof input.postbackSecretPlain === 'string' &&
      !isMaskedOrPlaceholderSecret(input.postbackSecretPlain);
    const trimmedPostback = hasRealPostback ? input.postbackSecretPlain!.trim() : null;

    const pickNonEmptyUrl = (incoming: string | undefined, fallback: string) =>
      typeof incoming === 'string' && incoming.trim() ? incoming.trim() : fallback;

    const next: LootlabsSettingsRecord = {
      ...current,
      enabled: input.enabled ?? current.enabled,
      apiTokenEncrypted: apiTokenUpdate.sealed,
      postbackSecretHash: trimmedPostback ? hmacTokenHash(trimmedPostback) : current.postbackSecretHash,
      postbackSecretPreview: trimmedPostback
        ? maskSecretPreview(trimmedPostback)
        : current.postbackSecretPreview,
      antiBypassTokenEncrypted: antiBypassUpdate.sealed,
      antiBypassTokenPreview:
        input.antiBypassTokenPlain === null
          ? null
          : antiBypassUpdate.plainToMirror
            ? maskSecretPreview(antiBypassUpdate.plainToMirror)
            : current.antiBypassTokenPreview,
      antiBypassEnabled: input.antiBypassEnabled ?? current.antiBypassEnabled,
      dynamicLinkEnabled: input.dynamicLinkEnabled ?? current.dynamicLinkEnabled,
      dynamicTierId:
        typeof input.dynamicTierId === 'number'
          ? Math.min(4, Math.max(1, Math.round(input.dynamicTierId)))
          : current.dynamicTierId,
      dynamicTaskCount:
        typeof input.dynamicTaskCount === 'number'
          ? Math.min(5, Math.max(1, Math.round(input.dynamicTaskCount)))
          : current.dynamicTaskCount,
      dynamicTheme:
        typeof input.dynamicTheme === 'number'
          ? Math.min(5, Math.max(1, Math.round(input.dynamicTheme)))
          : current.dynamicTheme,
      dynamicThumbnail:
        input.dynamicThumbnail === null
          ? null
          : typeof input.dynamicThumbnail === 'string'
            ? input.dynamicThumbnail.trim() || null
            : current.dynamicThumbnail,
      publicVerificationUrl: pickNonEmptyUrl(input.publicVerificationUrl, current.publicVerificationUrl),
      returnUrl: pickNonEmptyUrl(input.returnUrl, current.returnUrl),
      postbackUrl: pickNonEmptyUrl(input.postbackUrl, current.postbackUrl),
      claimUrl: pickNonEmptyUrl(input.claimUrl, current.claimUrl),
      loaderUrl: pickNonEmptyUrl(input.loaderUrl, current.loaderUrl),
      sessionTtlMinutes: input.sessionTtlMinutes ?? current.sessionTtlMinutes,
      allowedRedirectDomains: input.allowedRedirectDomains ?? current.allowedRedirectDomains,
      checkpointLinks: input.checkpointLinks ?? current.checkpointLinks,
      updatedByAdminId: input.updatedByAdminId,
      updatedAt: now,
    };

    const db = getDrizzleDb();
    let result: LootlabsSettingsRecord = next;
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.lootlabsSettings)
        .set({
          enabled: next.enabled,
          apiTokenEncrypted: next.apiTokenEncrypted,
          postbackSecretHash: next.postbackSecretHash,
          postbackSecretPreview: next.postbackSecretPreview,
          antiBypassTokenEncrypted: next.antiBypassTokenEncrypted,
          antiBypassTokenPreview: next.antiBypassTokenPreview,
          antiBypassEnabled: next.antiBypassEnabled,
          dynamicLinkEnabled: next.dynamicLinkEnabled,
          dynamicTierId: next.dynamicTierId,
          dynamicTaskCount: next.dynamicTaskCount,
          dynamicTheme: next.dynamicTheme,
          dynamicThumbnail: next.dynamicThumbnail,
          publicVerificationUrl: next.publicVerificationUrl,
          returnUrl: next.returnUrl,
          postbackUrl: next.postbackUrl,
          claimUrl: next.claimUrl,
          loaderUrl: next.loaderUrl,
          sessionTtlMinutes: next.sessionTtlMinutes,
          allowedRedirectDomains: next.allowedRedirectDomains,
          checkpointLinks: next.checkpointLinks,
          updatedByAdminId: next.updatedByAdminId,
          updatedAt: now,
        })
        .where(eq(schema.lootlabsSettings.id, 'default'))
        .returning();
      result = updated[0] ?? next;
    } else {
      const state = getFortressLocal();
      state.lootlabsSettings = { ...next, updatedAt: now.toISOString() };
      saveFortressLocal(state);
    }

    // Mirror credentials into centralized integration_secrets vault
    if (apiTokenUpdate.plainToMirror) {
      await this.upsertIntegrationSecret({
        integration: 'lootlabs',
        keyName: 'LOOTLABS_API_TOKEN',
        label: 'LootLabs API Token',
        category: 'token',
        valuePlain: apiTokenUpdate.plainToMirror,
        isSecret: true,
        updatedByAdminId: input.updatedByAdminId,
      });
    } else if (input.apiTokenPlain === null) {
      await this.deleteIntegrationSecretByKey('lootlabs', 'LOOTLABS_API_TOKEN');
    }
    if (trimmedPostback) {
      await this.upsertIntegrationSecret({
        integration: 'lootlabs',
        keyName: 'LOOTLABS_POSTBACK_SECRET',
        label: 'LootLabs Postback Secret',
        category: 'credential',
        valuePlain: trimmedPostback,
        isSecret: true,
        updatedByAdminId: input.updatedByAdminId,
      });
    }
    if (antiBypassUpdate.plainToMirror) {
      await this.upsertIntegrationSecret({
        integration: 'lootlabs',
        keyName: 'LOOTLABS_ANTI_BYPASS_TOKEN',
        label: 'LootLabs Anti-Bypass Secret',
        category: 'token',
        valuePlain: antiBypassUpdate.plainToMirror,
        isSecret: true,
        updatedByAdminId: input.updatedByAdminId,
      });
    } else if (input.antiBypassTokenPlain === null) {
      await this.deleteIntegrationSecretByKey('lootlabs', 'LOOTLABS_ANTI_BYPASS_TOKEN');
    }

    await this.recordIntegrationStatus('lootlabs', {
      configured: Boolean(result.apiTokenEncrypted || result.postbackSecretHash),
      connected: Boolean(result.enabled && result.apiTokenEncrypted),
      statusMessage: result.enabled
        ? result.apiTokenEncrypted
          ? 'LootLabs dynamic verification active'
          : 'Enabled (API token not set; using static checkpoint URLs)'
        : 'LootLabs verification paused',
      details: {
        dynamicLinkEnabled: result.dynamicLinkEnabled,
        antiBypassEnabled: result.antiBypassEnabled,
        hasApiToken: Boolean(result.apiTokenEncrypted),
        hasAntiBypassToken: Boolean(result.antiBypassTokenEncrypted),
      },
    });

    return result;
  },

  // ---------------- VERIFICATION SESSIONS & CHECKPOINTS ----------------
  async createVerificationSession(input: {
    planId: string;
    provider?: VerificationProvider;
    userId: string | null;
    guestId: string | null;
    ipAddress: string | null;
    userAgent: string | null;
    replaceExisting?: boolean;
  }): Promise<{
    rawSessionToken: string;
    session: VerificationSessionRecord;
    checkpoints: VerificationCheckpointRecord[];
  }> {
    const plan = await this.getAccessPlanById(input.planId);
    if (!plan || !plan.enabled) {
      throw new Error('Selected access plan is unavailable.');
    }
    const provider = normalizeVerificationProvider(input.provider);
    const settings = await this.getLootlabsSettings();
    const providerCfg =
      provider === 'lootlabs'
        ? null
        : await this.getMonetizationProviderSettings(provider);
    const sourceLinks =
      provider === 'lootlabs'
        ? settings.checkpointLinks
        : providerCfg?.checkpointLinks ?? [];
    const defaultLinkUrl =
      provider === 'lootlabs' ? '' : (providerCfg?.linkUrl || '').trim();

    const now = new Date();
    const expiresAt = new Date(now.getTime() + Math.max(10, settings.sessionTtlMinutes) * 60 * 1000);
    const rawSessionToken = generateOpaqueToken(32);
    const sessionTokenHash = hmacTokenHash(rawSessionToken);
    const sessionId = crypto.randomUUID();

    const checkpointInputs: VerificationCheckpointRecord[] = [];
    for (let idx = 1; idx <= plan.checkpointCount; idx++) {
      const cfg = sourceLinks.find((c) => c.index === idx);
      const clickToken = generateOpaqueToken(18);
      checkpointInputs.push({
        id: crypto.randomUUID(),
        sessionId,
        checkpointIndex: idx,
        title: cfg?.label || `Checkpoint ${idx}`,
        targetUrl: cfg?.url?.trim() || defaultLinkUrl || '',
        clickToken,
        status: idx === 1 ? 'available' : 'locked',
        antiBypassNonceHash: null,
        dynamicApiGenerated: false,
        antiBypassUsedAt: null,
        startedAt: null,
        completedAt: null,
        updatedAt: now,
      });
    }

    const sessionRecord: VerificationSessionRecord = {
      id: sessionId,
      sessionTokenHash,
      claimTokenHash: null,
      userId: input.userId,
      guestId: input.guestId,
      planId: plan.id,
      planName: plan.name,
      provider,
      durationHours: plan.durationHours,
      requiredCheckpoints: plan.checkpointCount,
      completedCheckpoints: 0,
      status: 'active',
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      startedAt: now,
      completedAt: null,
      claimedAt: null,
      expiresAt,
    };

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db.transaction(async (tx) => {
        if (input.replaceExisting && (input.userId || input.guestId)) {
          await tx
            .update(schema.verificationSessions)
            .set({ status: 'abandoned' })
            .where(
              and(
                eq(schema.verificationSessions.status, 'active'),
                input.userId
                  ? eq(schema.verificationSessions.userId, input.userId)
                  : eq(schema.verificationSessions.guestId, input.guestId!)
              )
            );
        }
        await tx.insert(schema.verificationSessions).values(sessionRecord);
        await tx.insert(schema.verificationCheckpoints).values(checkpointInputs);
      });
    } else {
      const state = getFortressLocal();
      if (input.replaceExisting) {
        for (const s of state.verificationSessions) {
          if (
            s.status === 'active' &&
            ((input.userId && s.userId === input.userId) ||
              (input.guestId && s.guestId === input.guestId))
          ) {
            s.status = 'abandoned';
          }
        }
      }
      state.verificationSessions.unshift({
        ...sessionRecord,
        startedAt: now.toISOString(),
        completedAt: null,
        claimedAt: null,
        expiresAt: expiresAt.toISOString(),
      });
      for (const cp of checkpointInputs) {
        state.verificationCheckpoints.push({
          ...cp,
          antiBypassUsedAt: null,
          startedAt: null,
          completedAt: null,
          updatedAt: now.toISOString(),
        });
      }
      saveFortressLocal(state);
    }

    await this.recordAnalyticsEvent({
      eventType: 'verification_started',
      planId: plan.id,
      userId: input.userId,
      metadata: { requiredCheckpoints: plan.checkpointCount },
    });
    await this.recordAuditLog({
      eventType: 'verification_started',
      actorType: input.userId ? 'user' : 'system',
      actorId: input.userId,
      actorLabel: input.userId ? `User ${input.userId.slice(0, 8)}` : 'Guest Session',
      targetType: 'verification_session',
      targetId: sessionId,
      result: 'success',
      ipAddress: input.ipAddress,
      metadata: { planId: plan.id, requiredCheckpoints: plan.checkpointCount },
    });

    return {
      rawSessionToken,
      session: sessionRecord,
      checkpoints: checkpointInputs,
    };
  },

  async getVerificationSessionByToken(rawSessionToken: string): Promise<{
    session: VerificationSessionRecord;
    checkpoints: VerificationCheckpointRecord[];
    elapsedSeconds: number;
    remainingSeconds: number;
  } | null> {
    if (!rawSessionToken.trim()) return null;
    const tokenHash = hmacTokenHash(rawSessionToken);
    const now = new Date();
    const db = getDrizzleDb();

    if (db) {
      await ensureFortressSeeded();
      const sRows = await db
        .select()
        .from(schema.verificationSessions)
        .where(eq(schema.verificationSessions.sessionTokenHash, tokenHash))
        .limit(1);
      let session = sRows[0];
      if (!session) return null;

      if (
        (session.status === 'active' || session.status === 'completed') &&
        new Date(session.expiresAt).getTime() <= now.getTime()
      ) {
        const updated = await db
          .update(schema.verificationSessions)
          .set({ status: 'expired' })
          .where(eq(schema.verificationSessions.id, session.id))
          .returning();
        session = updated[0] ?? session;
      }

      const cps = await db
        .select()
        .from(schema.verificationCheckpoints)
        .where(eq(schema.verificationCheckpoints.sessionId, session.id))
        .orderBy(schema.verificationCheckpoints.checkpointIndex);

      const elapsedSeconds = Math.max(
        0,
        Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 1000)
      );
      const remainingSeconds = Math.max(
        0,
        Math.floor((new Date(session.expiresAt).getTime() - now.getTime()) / 1000)
      );

      return { session, checkpoints: cps, elapsedSeconds, remainingSeconds };
    }

    const state = getFortressLocal();
    const s = state.verificationSessions.find((x) => x.sessionTokenHash === tokenHash);
    if (!s) return null;

    if (
      (s.status === 'active' || s.status === 'completed') &&
      new Date(s.expiresAt).getTime() <= now.getTime()
    ) {
      s.status = 'expired';
      saveFortressLocal(state);
    }

    const session: VerificationSessionRecord = {
      ...s,
      startedAt: new Date(s.startedAt),
      completedAt: s.completedAt ? new Date(s.completedAt) : null,
      claimedAt: s.claimedAt ? new Date(s.claimedAt) : null,
      expiresAt: new Date(s.expiresAt),
    };
    const checkpoints = state.verificationCheckpoints
      .filter((c) => c.sessionId === s.id)
      .sort((a, b) => a.checkpointIndex - b.checkpointIndex)
      .map((c) => ({
        ...c,
        antiBypassNonceHash: c.antiBypassNonceHash ?? null,
        dynamicApiGenerated: Boolean(c.dynamicApiGenerated),
        antiBypassUsedAt: c.antiBypassUsedAt ? new Date(c.antiBypassUsedAt) : null,
        startedAt: c.startedAt ? new Date(c.startedAt) : null,
        completedAt: c.completedAt ? new Date(c.completedAt) : null,
        updatedAt: new Date(c.updatedAt),
      }));

    return {
      session,
      checkpoints,
      elapsedSeconds: Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000)),
      remainingSeconds: Math.max(
        0,
        Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000)
      ),
    };
  },

  async findActiveSessionForVisitor(owner: { userId?: string | null; guestId?: string | null }): Promise<string | null> {
    const db = getDrizzleDb();
    const now = new Date();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.verificationSessions)
        .where(
          and(
            owner.userId
              ? eq(schema.verificationSessions.userId, owner.userId)
              : eq(schema.verificationSessions.guestId, owner.guestId || ''),
            gtOrEqStatus(now)
          )
        )
        .orderBy(desc(schema.verificationSessions.startedAt))
        .limit(1);
      return rows[0]?.id ?? null;
    }
    const state = getFortressLocal();
    const match = state.verificationSessions.find(
      (s) =>
        (s.status === 'active' || s.status === 'completed') &&
        new Date(s.expiresAt).getTime() > now.getTime() &&
        ((owner.userId && s.userId === owner.userId) || (owner.guestId && s.guestId === owner.guestId))
    );
    return match?.id ?? null;
  },

  async startCheckpointRedirect(
    rawSessionToken: string,
    checkpointIndex: number,
    options?: { baseOrigin?: string | null }
  ): Promise<{
    redirectUrl: string;
    clickToken: string;
    dynamicGenerated: boolean;
    linkMode: 'lootlabs_api' | 'url_encryptor' | 'static_fallback';
    warning: string | null;
    antiBypassRedirectUrl: string;
    checkpoint: VerificationCheckpointRecord;
  }> {
    const found = await this.getVerificationSessionByToken(rawSessionToken);
    if (!found) {
      throw new Error('Verification session not found.');
    }
    const { session, checkpoints } = found;
    if (session.status !== 'active') {
      throw new Error(`Verification session is ${session.status}.`);
    }
    const cp = checkpoints.find((c) => c.checkpointIndex === checkpointIndex);
    if (!cp) {
      throw new Error('Checkpoint not found.');
    }
    if (cp.status === 'completed') {
      throw new Error('Checkpoint already completed.');
    }
    if (cp.status === 'locked') {
      throw new Error('Complete previous checkpoints before continuing.');
    }

    const provider = normalizeVerificationProvider(session.provider);
    const settings = await this.getLootlabsSettings();

    if (provider === 'linkvertise' || provider === 'workink') {
      const provSettings = await this.getMonetizationProviderSettings(provider);
      const provMeta = PROVIDER_META[provider];
      if (!provSettings.enabled) {
        throw new Error(
          `${provMeta.label} verification is currently paused. Turn on "Integration Enabled" in Admin → Access Flow → ${provMeta.label}.`
        );
      }

      const freshClickToken = generateOpaqueToken(18);
      const antiBypassNonce = generateOpaqueToken(18);
      const antiBypassNonceHash = hmacTokenHash(antiBypassNonce);
      const antiBypassCustomSecret = unsealSecretText(provSettings.antiBypassTokenEncrypted);
      const cleanOrigin = (options?.baseOrigin?.trim() || 'https://naero.cyou').replace(/\/+$/, '');
      const baseAntiBypassEndpoint = `${cleanOrigin}/api/access/${provider}/redirect`;

      const signedAbToken = provSettings.antiBypassEnabled
        ? issueAntiBypassToken(
            {
              s: session.id,
              u: session.userId ?? '',
              cp: checkpointIndex,
              c: freshClickToken,
              n: antiBypassNonce,
              exp: Math.min(new Date(session.expiresAt).getTime(), Date.now() + 30 * 60 * 1000),
            },
            antiBypassCustomSecret
          )
        : null;

      const perUserDestinationUrl = buildPerUserReturnUrl(
        baseAntiBypassEndpoint,
        checkpointIndex,
        freshClickToken,
        signedAbToken
      );

      const cpOverrideUrl =
        provSettings.checkpointLinks.find((l) => l.index === checkpointIndex)?.url?.trim() || '';
      const configuredProviderUrl =
        cpOverrideUrl || provSettings.linkUrl.trim() || cp.targetUrl.trim();

      let redirectUrl = '';
      let storedTargetUrl = configuredProviderUrl;
      let dynamicApiGenerated = false;
      let linkMode: 'lootlabs_api' | 'url_encryptor' | 'static_fallback' = 'static_fallback';

      if (provider === 'linkvertise' && provSettings.publisherId) {
        redirectUrl = buildLinkvertiseDynamicUrl(provSettings.publisherId, perUserDestinationUrl);
        storedTargetUrl = redirectUrl;
        dynamicApiGenerated = true;
        linkMode = 'lootlabs_api';
      } else if (configuredProviderUrl) {
        redirectUrl = buildProviderCheckpointUrl(
          configuredProviderUrl,
          freshClickToken,
          checkpointIndex,
          perUserDestinationUrl
        );
        storedTargetUrl = configuredProviderUrl;
        // Work.ink / configured link with signed anti-bypass callback URL
        dynamicApiGenerated = Boolean(provSettings.antiBypassEnabled && signedAbToken);
        linkMode = dynamicApiGenerated ? 'url_encryptor' : 'static_fallback';
      } else {
        throw new Error(
          provider === 'linkvertise'
            ? `Paste your Linkvertise Full Script API (or link URL) in Admin → Access Flow → Linkvertise first.`
            : `Add your Work.ink link URL in Admin → Access Flow → Work.ink first.`
        );
      }

      const now = new Date();
      const db = getDrizzleDb();
      if (db) {
        await db
          .update(schema.verificationCheckpoints)
          .set({
            status: 'in_progress',
            clickToken: freshClickToken,
            antiBypassNonceHash,
            dynamicApiGenerated,
            antiBypassUsedAt: null,
            startedAt: now,
            targetUrl: storedTargetUrl,
            updatedAt: now,
          })
          .where(eq(schema.verificationCheckpoints.id, cp.id));
      } else {
        const state = getFortressLocal();
        const target = state.verificationCheckpoints.find((c) => c.id === cp.id);
        if (target) {
          target.status = 'in_progress';
          target.clickToken = freshClickToken;
          target.antiBypassNonceHash = antiBypassNonceHash;
          target.dynamicApiGenerated = dynamicApiGenerated;
          target.antiBypassUsedAt = null;
          target.startedAt = now.toISOString();
          target.targetUrl = storedTargetUrl;
          target.updatedAt = now.toISOString();
          saveFortressLocal(state);
        }
      }

      return {
        redirectUrl,
        clickToken: freshClickToken,
        dynamicGenerated: dynamicApiGenerated,
        linkMode,
        warning: null,
        antiBypassRedirectUrl: baseAntiBypassEndpoint,
        checkpoint: {
          ...cp,
          status: 'in_progress',
          clickToken: freshClickToken,
          antiBypassNonceHash,
          dynamicApiGenerated,
          antiBypassUsedAt: null,
          startedAt: now,
          targetUrl: storedTargetUrl,
          updatedAt: now,
        },
      };
    }

    const linkCfg = settings.checkpointLinks.find((l) => l.index === checkpointIndex);
    const configuredUrl = linkCfg?.url?.trim() || cp.targetUrl.trim();
    if (!settings.enabled) {
      throw new Error(
        'LootLabs verification is currently paused. Turn on "Integration Enabled" in Admin → Verification → LootLabs.'
      );
    }

    // Always mint a fresh click token + single-use anti-bypass nonce per user attempt
    const freshClickToken = generateOpaqueToken(18);
    const antiBypassNonce = generateOpaqueToken(18);
    const antiBypassNonceHash = hmacTokenHash(antiBypassNonce);
    const antiBypassCustomSecret = unsealSecretText(settings.antiBypassTokenEncrypted);
    const apiTokenPlain =
      unsealSecretText(settings.apiTokenEncrypted) ||
      process.env['LOOTLABS_API_TOKEN']?.trim() ||
      null;

    // Derive server-side anti-bypass redirect endpoint from configured returnUrl or active origin
    const configuredReturn = settings.returnUrl?.trim() || '';
    const isFrontendVerifyUrl = (raw: string) => {
      try {
        const parsed = new URL(raw);
        return parsed.pathname === '/verify' || parsed.pathname === '/verify/';
      } catch {
        return false;
      }
    };
    let baseAntiBypassEndpoint = '';
    if (options?.baseOrigin?.trim()) {
      const cleanOrigin = options.baseOrigin.trim().replace(/\/+$/, '');
      if (
        !configuredReturn ||
        isFrontendVerifyUrl(configuredReturn) ||
        configuredReturn.includes('/api/access/lootlabs/redirect') ||
        configuredReturn.includes('/api/lootlabs/redirect')
      ) {
        baseAntiBypassEndpoint = `${cleanOrigin}/api/access/lootlabs/redirect`;
      } else {
        baseAntiBypassEndpoint = configuredReturn;
      }
    } else if (configuredReturn && !isFrontendVerifyUrl(configuredReturn)) {
      baseAntiBypassEndpoint = configuredReturn;
    } else if (configuredReturn && isFrontendVerifyUrl(configuredReturn)) {
      const parsed = new URL(configuredReturn);
      baseAntiBypassEndpoint = `${parsed.origin}/api/access/lootlabs/redirect`;
    } else {
      baseAntiBypassEndpoint = 'https://naero.cyou/api/access/lootlabs/redirect';
    }

    const signedAbToken = settings.antiBypassEnabled
      ? issueAntiBypassToken(
          {
            s: session.id,
            u: session.userId ?? '',
            cp: checkpointIndex,
            c: freshClickToken,
            n: antiBypassNonce,
            exp: Math.min(new Date(session.expiresAt).getTime(), Date.now() + 30 * 60 * 1000),
          },
          antiBypassCustomSecret
        )
      : null;

    const perUserDestinationUrl = buildPerUserReturnUrl(
      baseAntiBypassEndpoint,
      checkpointIndex,
      freshClickToken,
      signedAbToken
    );

    let redirectUrl = '';
    let storedTargetUrl = configuredUrl;
    let dynamicApiGenerated = false;
    let linkMode: 'lootlabs_api' | 'url_encryptor' | 'static_fallback' = 'static_fallback';
    let apiErrorNote: string | null = null;

    // Primary per-user fresh link generation via LootLabs official Content Locker API
    if (settings.dynamicLinkEnabled && apiTokenPlain) {
      const apiRes = await createFreshLootlabsLink({
        apiToken: apiTokenPlain,
        title: `Naero CP${checkpointIndex} ${session.id.slice(0, 6)}`,
        destinationUrl: perUserDestinationUrl,
        tierId: settings.dynamicTierId,
        numberOfTasks: settings.dynamicTaskCount,
        theme: settings.dynamicTheme,
        thumbnail: settings.dynamicThumbnail,
        allowedDomains: settings.allowedRedirectDomains,
      });
      if (apiRes.ok && apiRes.lootUrl) {
        dynamicApiGenerated = true;
        linkMode = 'lootlabs_api';
        storedTargetUrl = apiRes.lootUrl;
        // Pass puid for S2S postback matching without leaking the signed destination URL query param
        redirectUrl = buildLootlabsCheckpointUrl(apiRes.lootUrl, freshClickToken, checkpointIndex);
      } else {
        apiErrorNote = apiRes.error || 'LootLabs API failed to return a fresh link.';
      }
    }

    // Secondary anti-bypass redirect: encrypt per-user destination into `&data=` via LootLabs url_encryptor
    if (!redirectUrl && configuredUrl && settings.antiBypassEnabled && apiTokenPlain) {
      const encRes = await encryptLootlabsAntiBypassUrl({
        apiToken: apiTokenPlain,
        destinationUrl: perUserDestinationUrl,
      });
      if (encRes.ok && encRes.encryptedData) {
        const encryptedLink = attachEncryptedDataToLootlabsLink(configuredUrl, encRes.encryptedData);
        redirectUrl = buildLootlabsCheckpointUrl(encryptedLink, freshClickToken, checkpointIndex);
        storedTargetUrl = configuredUrl;
        dynamicApiGenerated = true;
        linkMode = 'url_encryptor';
      } else if (!apiErrorNote) {
        apiErrorNote = encRes.error || 'LootLabs URL Encryptor failed.';
      }
    }

    if (!redirectUrl) {
      if (!configuredUrl) {
        throw new Error(
          apiErrorNote
            ? `Unable to create fresh LootLabs link (${apiErrorNote}), and no fallback URL is set for Checkpoint ${checkpointIndex}.`
            : `Checkpoint ${checkpointIndex} URL or LootLabs API Token is not configured in Fortress yet.`
        );
      }
      // Static fallback: never leak signedAbToken in the client-visible outgoing query string
      redirectUrl = buildLootlabsCheckpointUrl(
        configuredUrl,
        freshClickToken,
        checkpointIndex,
        baseAntiBypassEndpoint
      );
      storedTargetUrl = configuredUrl;
      dynamicApiGenerated = false;
      linkMode = 'static_fallback';
    }

    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await db
        .update(schema.verificationCheckpoints)
        .set({
          status: 'in_progress',
          clickToken: freshClickToken,
          antiBypassNonceHash,
          dynamicApiGenerated,
          antiBypassUsedAt: null,
          startedAt: now,
          targetUrl: storedTargetUrl,
          updatedAt: now,
        })
        .where(eq(schema.verificationCheckpoints.id, cp.id));
    } else {
      const state = getFortressLocal();
      const target = state.verificationCheckpoints.find((c) => c.id === cp.id);
      if (target) {
        target.status = 'in_progress';
        target.clickToken = freshClickToken;
        target.antiBypassNonceHash = antiBypassNonceHash;
        target.dynamicApiGenerated = dynamicApiGenerated;
        target.antiBypassUsedAt = null;
        target.startedAt = now.toISOString();
        target.targetUrl = storedTargetUrl;
        target.updatedAt = now.toISOString();
        saveFortressLocal(state);
      }
    }

    await this.recordAnalyticsEvent({
      eventType: dynamicApiGenerated ? 'fresh_link_created' : 'checkpoint_redirect_started',
      planId: session.planId,
      checkpointIndex,
      userId: session.userId,
      statusCode: 200,
      metadata: {
        sessionId: session.id,
        dynamicApiGenerated,
        tierId: settings.dynamicTierId,
        numberOfTasks: settings.dynamicTaskCount,
        theme: settings.dynamicTheme,
        fallbackReason: apiErrorNote,
      },
    });

    return {
      redirectUrl,
      clickToken: freshClickToken,
      dynamicGenerated: dynamicApiGenerated,
      linkMode,
      warning: apiErrorNote,
      antiBypassRedirectUrl: perUserDestinationUrl,
      checkpoint: {
        ...cp,
        clickToken: freshClickToken,
        antiBypassNonceHash,
        dynamicApiGenerated,
        antiBypassUsedAt: null,
        status: 'in_progress',
        startedAt: now,
      },
    };
  },

  async testFreshLootlabsLink(
    adminId: string,
    overrides?: {
      baseOrigin?: string | null;
      title?: string;
      destinationUrl?: string;
      tierId?: number;
      numberOfTasks?: number;
      theme?: number;
      thumbnail?: string | null;
      baseLootUrl?: string;
    }
  ): Promise<{
    ok: boolean;
    mode: 'lootlabs_api' | 'url_encryptor' | 'preview_only';
    generatedLootUrl: string | null;
    encryptedBaseLootUrl: string | null;
    antiBypassRedirectEndpoint: string;
    destinationRedirectUrl: string;
    antiBypassVerified: boolean;
    hasAntiBypassToken: boolean;
    paramsUsed: {
      title: string;
      tierId: number;
      numberOfTasks: number;
      theme: number;
      thumbnail: string | null;
    };
    apiError: string | null;
    latencyMs: number;
  }> {
    const settings = await this.getLootlabsSettings();
    const apiTokenPlain =
      unsealSecretText(settings.apiTokenEncrypted) ||
      process.env['LOOTLABS_API_TOKEN']?.trim() ||
      null;
    const antiBypassCustomSecret = unsealSecretText(settings.antiBypassTokenEncrypted);
    const testClick = generateOpaqueToken(12);
    const testNonce = generateOpaqueToken(12);

    const originClean = overrides?.baseOrigin?.trim().replace(/\/+$/, '') || '';
    const antiBypassRedirectEndpoint = originClean
      ? `${originClean}/api/access/lootlabs/redirect`
      : settings.returnUrl?.trim() || 'https://naero.cyou/api/access/lootlabs/redirect';

    const baseTargetUrl = overrides?.destinationUrl?.trim() || antiBypassRedirectEndpoint;

    const tierId =
      typeof overrides?.tierId === 'number' && Number.isFinite(overrides.tierId)
        ? Math.min(4, Math.max(1, Math.round(overrides.tierId)))
        : settings.dynamicTierId;
    const numberOfTasks =
      typeof overrides?.numberOfTasks === 'number' && Number.isFinite(overrides.numberOfTasks)
        ? Math.min(5, Math.max(1, Math.round(overrides.numberOfTasks)))
        : settings.dynamicTaskCount;
    const theme =
      typeof overrides?.theme === 'number' && Number.isFinite(overrides.theme)
        ? Math.min(5, Math.max(1, Math.round(overrides.theme)))
        : settings.dynamicTheme;
    const thumbnail =
      overrides?.thumbnail !== undefined
        ? overrides.thumbnail?.trim() || null
        : settings.dynamicThumbnail || null;
    const title = (overrides?.title?.trim() || `Naero Link ${testClick.slice(0, 6)}`).slice(0, 30);

    const signedAb = issueAntiBypassToken(
      {
        s: `test-${adminId.slice(0, 8)}`,
        u: adminId,
        cp: 1,
        c: testClick,
        n: testNonce,
        exp: Date.now() + 10 * 60 * 1000,
      },
      antiBypassCustomSecret
    );
    const destinationRedirectUrl = buildPerUserReturnUrl(baseTargetUrl, 1, testClick, signedAb);
    const verifyCheck = verifyAntiBypassToken(signedAb, antiBypassCustomSecret);

    const paramsUsed = { title, tierId, numberOfTasks, theme, thumbnail };

    if (!apiTokenPlain) {
      return {
        ok: true,
        mode: 'preview_only',
        generatedLootUrl: null,
        encryptedBaseLootUrl: null,
        antiBypassRedirectEndpoint,
        destinationRedirectUrl,
        antiBypassVerified: verifyCheck.valid,
        hasAntiBypassToken: Boolean(antiBypassCustomSecret),
        paramsUsed,
        apiError:
          'No LootLabs API token saved yet — save your API token to mint live LootLabs links with these tasks, theme, and ad category.',
        latencyMs: 0,
      };
    }

    const apiRes = await createFreshLootlabsLink({
      apiToken: apiTokenPlain,
      title,
      destinationUrl: destinationRedirectUrl,
      tierId,
      numberOfTasks,
      theme,
      thumbnail,
      allowedDomains: settings.allowedRedirectDomains,
    });

    let encryptedBaseLootUrl: string | null = null;
    const baseLootCandidate =
      overrides?.baseLootUrl?.trim() ||
      settings.checkpointLinks.find((l) => Boolean(l.url.trim()))?.url.trim() ||
      '';
    if (baseLootCandidate) {
      const encRes = await encryptLootlabsAntiBypassUrl({
        apiToken: apiTokenPlain,
        destinationUrl: destinationRedirectUrl,
      });
      if (encRes.ok && encRes.encryptedData) {
        try {
          encryptedBaseLootUrl = attachEncryptedDataToLootlabsLink(baseLootCandidate, encRes.encryptedData);
        } catch {
          encryptedBaseLootUrl = null;
        }
      }
    }

    return {
      ok: apiRes.ok || Boolean(encryptedBaseLootUrl),
      mode: apiRes.ok ? 'lootlabs_api' : encryptedBaseLootUrl ? 'url_encryptor' : 'preview_only',
      generatedLootUrl: apiRes.lootUrl ?? null,
      encryptedBaseLootUrl,
      antiBypassRedirectEndpoint,
      destinationRedirectUrl,
      antiBypassVerified: verifyCheck.valid,
      hasAntiBypassToken: Boolean(antiBypassCustomSecret),
      paramsUsed,
      apiError: apiRes.error ?? null,
      latencyMs: apiRes.latencyMs,
    };
  },

  async verifyCheckpointAntiBypassReturn(input: {
    rawSessionToken: string;
    checkpointIndex: number;
    abToken: string;
    clickId?: string | null;
    providerHash?: string | null;
    workinkToken?: string | null;
    userId: string;
    sourceIp: string | null;
  }): Promise<{
    accepted: boolean;
    alreadyCompleted?: boolean;
    statusCode: number;
    reason: string;
    allCompleted?: boolean;
  }> {
    const found = await this.getVerificationSessionByToken(input.rawSessionToken);
    if (!found) {
      return { accepted: false, statusCode: 404, reason: 'Verification session not found or expired.' };
    }
    const { session, checkpoints } = found;
    if (session.userId && session.userId !== input.userId) {
      return { accepted: false, statusCode: 403, reason: 'Session belongs to a different account.' };
    }
    const cp = checkpoints.find((c) => c.checkpointIndex === input.checkpointIndex);
    if (!cp) {
      return { accepted: false, statusCode: 404, reason: 'Checkpoint not found.' };
    }
    if (cp.status === 'completed') {
      return {
        accepted: true,
        alreadyCompleted: true,
        statusCode: 200,
        reason: 'Checkpoint already verified.',
        allCompleted: session.completedCheckpoints >= session.requiredCheckpoints,
      };
    }

    const provider = normalizeVerificationProvider(session.provider);
    const provLabel = PROVIDER_META[provider].label;
    let providerEnabled = false;
    let antiBypassEnabled = true;
    let antiBypassCustomSecret: string | null = null;
    let providerApiKey: string | null = null;

    if (provider === 'linkvertise' || provider === 'workink') {
      const ps = await this.getMonetizationProviderSettings(provider);
      providerEnabled = ps.enabled;
      antiBypassEnabled = ps.antiBypassEnabled;
      antiBypassCustomSecret = unsealSecretText(ps.antiBypassTokenEncrypted);
      providerApiKey = unsealSecretText(ps.apiKeyEncrypted);
    } else {
      const settings = await this.getLootlabsSettings();
      providerEnabled = settings.enabled;
      antiBypassEnabled = settings.antiBypassEnabled;
      antiBypassCustomSecret = unsealSecretText(settings.antiBypassTokenEncrypted);
    }

    if (!providerEnabled) {
      return { accepted: false, statusCode: 503, reason: `${provLabel} verification is currently disabled.` };
    }
    if (!antiBypassEnabled) {
      return {
        accepted: false,
        statusCode: 403,
        reason: 'Anti-bypass return verification is disabled; awaiting S2S postback.',
      };
    }
    if (!cp.dynamicApiGenerated) {
      return {
        accepted: false,
        statusCode: 403,
        reason: 'Static checkpoint links require S2S postback confirmation.',
      };
    }
    if (cp.antiBypassUsedAt || !cp.antiBypassNonceHash) {
      return {
        accepted: false,
        statusCode: 409,
        reason: 'Anti-bypass token was already used or not issued for this attempt.',
      };
    }

    // Provider-specific upstream anti-bypass verification when callback supplies hash/token
    if (provider === 'linkvertise' && input.providerHash && antiBypassCustomSecret) {
      const lvCheck = await verifyLinkvertiseAntiBypassHash(
        antiBypassCustomSecret,
        input.providerHash
      );
      if (!lvCheck.ok) {
        return {
          accepted: false,
          statusCode: 403,
          reason: lvCheck.reason || 'Linkvertise anti-bypass check failed.',
        };
      }
    }
    if (provider === 'workink' && input.workinkToken) {
      const wiCheck = await verifyWorkinkToken(input.workinkToken, providerApiKey);
      if (!wiCheck.ok) {
        return {
          accepted: false,
          statusCode: 403,
          reason: wiCheck.reason || 'Work.ink token validation failed.',
        };
      }
    }

    const verified = verifyAntiBypassToken(input.abToken, antiBypassCustomSecret);
    if (!verified.valid || !verified.payload) {
      await this.recordAuditLog({
        eventType: 'anti_bypass_rejected',
        actorType: 'user',
        actorId: input.userId,
        actorLabel: `User ${input.userId.slice(0, 8)}`,
        targetType: 'verification_session',
        targetId: session.id,
        result: 'rejected',
        ipAddress: input.sourceIp,
        metadata: { checkpointIndex: input.checkpointIndex, reason: verified.reason || 'invalid_token' },
      });
      return {
        accepted: false,
        statusCode: 403,
        reason: verified.reason || 'Invalid or expired anti-bypass token.',
      };
    }

    const p = verified.payload;
    if (
      p.s !== session.id ||
      (p.u && p.u !== input.userId) ||
      p.cp !== input.checkpointIndex ||
      p.c !== cp.clickToken ||
      (input.clickId && input.clickId.trim() && input.clickId.trim() !== cp.clickToken)
    ) {
      await this.recordAuditLog({
        eventType: 'anti_bypass_rejected',
        actorType: 'user',
        actorId: input.userId,
        actorLabel: `User ${input.userId.slice(0, 8)}`,
        targetType: 'verification_session',
        targetId: session.id,
        result: 'rejected',
        ipAddress: input.sourceIp,
        metadata: { checkpointIndex: input.checkpointIndex, reason: 'binding_mismatch' },
      });
      return { accepted: false, statusCode: 403, reason: 'Anti-bypass token does not match this session.' };
    }

    const expectedNonceBuf = Buffer.from(cp.antiBypassNonceHash, 'hex');
    const actualNonceBuf = Buffer.from(hmacTokenHash(p.n), 'hex');
    if (
      expectedNonceBuf.length !== actualNonceBuf.length ||
      !crypto.timingSafeEqual(expectedNonceBuf, actualNonceBuf)
    ) {
      return { accepted: false, statusCode: 403, reason: 'Anti-bypass nonce mismatch.' };
    }

    // Require minimum realistic time in LootLabs locker (prevents instant replay)
    const now = new Date();
    if (cp.startedAt && now.getTime() - new Date(cp.startedAt).getTime() < 5000) {
      return {
        accepted: false,
        statusCode: 429,
        reason: 'Checkpoint completed too quickly. Finish all LootLabs tasks before returning.',
      };
    }

    if (session.status !== 'active' || new Date(session.expiresAt).getTime() <= now.getTime()) {
      return { accepted: false, statusCode: 400, reason: 'Verification session is inactive or expired.' };
    }

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      return await db.transaction(async (tx) => {
        const freshCpRows = await tx
          .select()
          .from(schema.verificationCheckpoints)
          .where(eq(schema.verificationCheckpoints.id, cp.id))
          .limit(1);
        const freshCp = freshCpRows[0];
        if (!freshCp || freshCp.status === 'completed') {
          return {
            accepted: true,
            alreadyCompleted: true,
            statusCode: 200,
            reason: 'Checkpoint already verified.',
            allCompleted: session.completedCheckpoints >= session.requiredCheckpoints,
          };
        }
        if (freshCp.antiBypassUsedAt || !freshCp.antiBypassNonceHash) {
          return { accepted: false, statusCode: 409, reason: 'Anti-bypass token already redeemed.' };
        }

        await tx
          .update(schema.verificationCheckpoints)
          .set({
            status: 'completed',
            antiBypassUsedAt: now,
            antiBypassNonceHash: null,
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(schema.verificationCheckpoints.id, cp.id));

        const nextIndex = cp.checkpointIndex + 1;
        if (nextIndex <= session.requiredCheckpoints) {
          await tx
            .update(schema.verificationCheckpoints)
            .set({ status: 'available', updatedAt: now })
            .where(
              and(
                eq(schema.verificationCheckpoints.sessionId, session.id),
                eq(schema.verificationCheckpoints.checkpointIndex, nextIndex)
              )
            );
        }

        const newCompletedCount = Math.min(session.requiredCheckpoints, session.completedCheckpoints + 1);
        const allCompleted = newCompletedCount >= session.requiredCheckpoints;
        const claimTokenHash = allCompleted ? hmacTokenHash(generateOpaqueToken(32)) : session.claimTokenHash;

        await tx
          .update(schema.verificationSessions)
          .set({
            completedCheckpoints: newCompletedCount,
            status: allCompleted ? 'completed' : 'active',
            completedAt: allCompleted ? now : null,
            claimTokenHash,
          })
          .where(eq(schema.verificationSessions.id, session.id));

        await tx.insert(schema.checkpointEvents).values({
          sessionId: session.id,
          checkpointId: cp.id,
          checkpointIndex: cp.checkpointIndex,
          eventType: 'completed',
          sourceIp: input.sourceIp,
          valid: true,
          reason: 'anti_bypass_return_verified',
          rawSummary: sanitizeAuditMetadata({
            checkpointIndex: cp.checkpointIndex,
            dynamicApiGenerated: true,
          }),
          createdAt: now,
        });

        await tx.insert(schema.analyticsEvents).values({
          eventType: 'checkpoint_completed',
          planId: session.planId,
          checkpointIndex: cp.checkpointIndex,
          userId: session.userId,
          statusCode: 200,
          metadataJson: { sessionId: session.id, method: 'anti_bypass_return' },
          createdAt: now,
        });

        if (allCompleted) {
          const durationMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
          await tx.insert(schema.analyticsEvents).values({
            eventType: 'verification_completed',
            planId: session.planId,
            userId: session.userId,
            statusCode: 200,
            durationMs,
            metadataJson: { sessionId: session.id, method: 'anti_bypass_return' },
            createdAt: now,
          });
        }

        return {
          accepted: true,
          statusCode: 200,
          reason: allCompleted
            ? 'All checkpoints verified via anti-bypass token.'
            : 'Checkpoint verified via anti-bypass token.',
          allCompleted,
        };
      });
    }

    const state = getFortressLocal();
    const localSession = state.verificationSessions.find((s) => s.id === session.id);
    const localCp = state.verificationCheckpoints.find((c) => c.id === cp.id);
    if (!localSession || !localCp) {
      return { accepted: false, statusCode: 404, reason: 'Checkpoint not found.' };
    }
    if (localCp.status === 'completed') {
      return {
        accepted: true,
        alreadyCompleted: true,
        statusCode: 200,
        reason: 'Checkpoint already verified.',
        allCompleted: localSession.completedCheckpoints >= localSession.requiredCheckpoints,
      };
    }

    localCp.status = 'completed';
    localCp.antiBypassUsedAt = now.toISOString();
    localCp.antiBypassNonceHash = null;
    localCp.completedAt = now.toISOString();
    localCp.updatedAt = now.toISOString();

    const nextLocal = state.verificationCheckpoints.find(
      (c) => c.sessionId === localSession.id && c.checkpointIndex === localCp.checkpointIndex + 1
    );
    if (nextLocal && nextLocal.status === 'locked') {
      nextLocal.status = 'available';
      nextLocal.updatedAt = now.toISOString();
    }

    localSession.completedCheckpoints = Math.min(
      localSession.requiredCheckpoints,
      localSession.completedCheckpoints + 1
    );
    const allCompleted = localSession.completedCheckpoints >= localSession.requiredCheckpoints;
    if (allCompleted) {
      localSession.status = 'completed';
      localSession.completedAt = now.toISOString();
      localSession.claimTokenHash = hmacTokenHash(generateOpaqueToken(32));
    }

    state.checkpointEvents.push({
      id: state.nextEventId++,
      sessionId: localSession.id,
      checkpointId: localCp.id,
      checkpointIndex: localCp.checkpointIndex,
      eventType: 'completed',
      providerUniqueId: null,
      sourceIp: input.sourceIp,
      valid: true,
      reason: 'anti_bypass_return_verified',
      rawSummary: { checkpointIndex: localCp.checkpointIndex, dynamicApiGenerated: true },
      createdAt: now.toISOString(),
    });
    saveFortressLocal(state);

    return {
      accepted: true,
      statusCode: 200,
      reason: allCompleted
        ? 'All checkpoints verified via anti-bypass token.'
        : 'Checkpoint verified via anti-bypass token.',
      allCompleted,
    };
  },

  async processLootlabsPostback(input: {
    clickId: string;
    uniqueId?: string | null;
    providedSecret?: string | null;
    providedAntiBypassToken?: string | null;
    sourceIp: string | null;
    rawSummary: Record<string, unknown>;
  }): Promise<{
    accepted: boolean;
    duplicate?: boolean;
    statusCode: number;
    reason: string;
    sessionId?: string;
    checkpointIndex?: number;
    allCompleted?: boolean;
  }> {
    const settings = await this.getLootlabsSettings();
    if (!settings.enabled) {
      await this.recordAuditLog({
        eventType: 'postback_rejected',
        actorType: 'provider',
        actorLabel: 'LootLabs Postback',
        result: 'rejected',
        ipAddress: input.sourceIp,
        metadata: { reason: 'integration_disabled' },
      });
      await this.recordAnalyticsEvent({
        eventType: 'postback_rejected',
        statusCode: 503,
        metadata: { reason: 'integration_disabled' },
      });
      return { accepted: false, statusCode: 503, reason: 'LootLabs integration is disabled.' };
    }

    // Verify configured postback secret using timing-safe HMAC digest comparison
    if (settings.postbackSecretHash) {
      const provided = input.providedSecret?.trim() || '';
      if (!provided) {
        await this.recordAuditLog({
          eventType: 'postback_rejected',
          actorType: 'provider',
          actorLabel: 'LootLabs Postback',
          result: 'rejected',
          ipAddress: input.sourceIp,
          metadata: { reason: 'missing_postback_secret' },
        });
        await this.recordAnalyticsEvent({
          eventType: 'postback_rejected',
          statusCode: 403,
          metadata: { reason: 'missing_postback_secret' },
        });
        return { accepted: false, statusCode: 403, reason: 'Missing postback verification secret.' };
      }
      const expectedBuf = Buffer.from(settings.postbackSecretHash, 'hex');
      const actualBuf = Buffer.from(hmacTokenHash(provided), 'hex');
      const ok = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
      if (!ok) {
        await this.recordAuditLog({
          eventType: 'postback_rejected',
          actorType: 'provider',
          actorLabel: 'LootLabs Postback',
          result: 'rejected',
          ipAddress: input.sourceIp,
          metadata: { reason: 'invalid_postback_secret' },
        });
        await this.recordAnalyticsEvent({
          eventType: 'postback_rejected',
          statusCode: 403,
          metadata: { reason: 'invalid_postback_secret' },
        });
        return { accepted: false, statusCode: 403, reason: 'Invalid postback secret.' };
      }
    }

    // If postback carries anti_bypass_token and admin has configured one, validate it timing-safely
    if (input.providedAntiBypassToken?.trim() && settings.antiBypassTokenEncrypted) {
      const configuredAb = unsealSecretText(settings.antiBypassTokenEncrypted) || '';
      const expectedBuf = Buffer.from(hmacTokenHash(configuredAb), 'hex');
      const actualBuf = Buffer.from(hmacTokenHash(input.providedAntiBypassToken.trim()), 'hex');
      const match = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
      if (!match) {
        await this.recordAuditLog({
          eventType: 'postback_rejected',
          actorType: 'provider',
          actorLabel: 'LootLabs Postback',
          result: 'rejected',
          ipAddress: input.sourceIp,
          metadata: { reason: 'invalid_anti_bypass_token' },
        });
        return { accepted: false, statusCode: 403, reason: 'Invalid anti-bypass token on postback.' };
      }
    }

    const clickId = input.clickId.trim();
    const uniqueId = input.uniqueId?.trim() || null;
    const now = new Date();
    const db = getDrizzleDb();

    if (db) {
      await ensureFortressSeeded();
      return await db.transaction(async (tx) => {
        if (uniqueId) {
          const dupEvent = await tx
            .select()
            .from(schema.checkpointEvents)
            .where(eq(schema.checkpointEvents.providerUniqueId, uniqueId))
            .limit(1);
          if (dupEvent[0]) {
            return {
              accepted: false,
              duplicate: true,
              statusCode: 409,
              reason: 'Duplicate postback transaction rejected.',
            };
          }
        }

        const cpRows = await tx
          .select()
          .from(schema.verificationCheckpoints)
          .where(eq(schema.verificationCheckpoints.clickToken, clickId))
          .limit(1);
        const cp = cpRows[0];
        if (!cp) {
          await tx.insert(schema.checkpointEvents).values({
            eventType: 'postback_rejected',
            sourceIp: input.sourceIp,
            valid: false,
            reason: 'unknown_click_id',
            rawSummary: sanitizeAuditMetadata(input.rawSummary),
            createdAt: now,
          });
          return { accepted: false, statusCode: 404, reason: 'Unknown checkpoint click identifier.' };
        }

        const sRows = await tx
          .select()
          .from(schema.verificationSessions)
          .where(eq(schema.verificationSessions.id, cp.sessionId))
          .limit(1);
        const session = sRows[0];
        if (!session || session.status !== 'active' || new Date(session.expiresAt).getTime() <= now.getTime()) {
          await tx.insert(schema.checkpointEvents).values({
            sessionId: cp.sessionId,
            checkpointId: cp.id,
            checkpointIndex: cp.checkpointIndex,
            eventType: 'postback_rejected',
            sourceIp: input.sourceIp,
            valid: false,
            reason: 'session_inactive_or_expired',
            rawSummary: sanitizeAuditMetadata(input.rawSummary),
            createdAt: now,
          });
          return { accepted: false, statusCode: 400, reason: 'Verification session is inactive or expired.' };
        }

        if (cp.status === 'completed') {
          await tx.insert(schema.checkpointEvents).values({
            sessionId: session.id,
            checkpointId: cp.id,
            checkpointIndex: cp.checkpointIndex,
            eventType: 'duplicate_rejected',
            sourceIp: input.sourceIp,
            valid: false,
            reason: 'checkpoint_already_completed',
            rawSummary: sanitizeAuditMetadata(input.rawSummary),
            createdAt: now,
          });
          return {
            accepted: false,
            duplicate: true,
            statusCode: 409,
            reason: 'Checkpoint already completed.',
            sessionId: session.id,
            checkpointIndex: cp.checkpointIndex,
          };
        }

        if (cp.status !== 'available' && cp.status !== 'in_progress') {
          return { accepted: false, statusCode: 400, reason: 'Checkpoint is locked and cannot be completed out of order.' };
        }

        await tx
          .update(schema.verificationCheckpoints)
          .set({ status: 'completed', completedAt: now, updatedAt: now })
          .where(eq(schema.verificationCheckpoints.id, cp.id));

        const nextIndex = cp.checkpointIndex + 1;
        if (nextIndex <= session.requiredCheckpoints) {
          await tx
            .update(schema.verificationCheckpoints)
            .set({ status: 'available', updatedAt: now })
            .where(
              and(
                eq(schema.verificationCheckpoints.sessionId, session.id),
                eq(schema.verificationCheckpoints.checkpointIndex, nextIndex)
              )
            );
        }

        const newCompletedCount = Math.min(session.requiredCheckpoints, session.completedCheckpoints + 1);
        const allCompleted = newCompletedCount >= session.requiredCheckpoints;
        const claimTokenHash = allCompleted ? hmacTokenHash(generateOpaqueToken(32)) : session.claimTokenHash;

        await tx
          .update(schema.verificationSessions)
          .set({
            completedCheckpoints: newCompletedCount,
            status: allCompleted ? 'completed' : 'active',
            completedAt: allCompleted ? now : null,
            claimTokenHash,
          })
          .where(eq(schema.verificationSessions.id, session.id));

        await tx.insert(schema.checkpointEvents).values({
          sessionId: session.id,
          checkpointId: cp.id,
          checkpointIndex: cp.checkpointIndex,
          eventType: 'completed',
          providerUniqueId: uniqueId,
          sourceIp: input.sourceIp,
          valid: true,
          reason: 'postback_verified',
          rawSummary: sanitizeAuditMetadata(input.rawSummary),
          createdAt: now,
        });

        await tx.insert(schema.analyticsEvents).values({
          eventType: 'checkpoint_completed',
          planId: session.planId,
          checkpointIndex: cp.checkpointIndex,
          userId: session.userId,
          statusCode: 200,
          metadataJson: { sessionId: session.id },
          createdAt: now,
        });

        if (allCompleted) {
          const durationMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
          await tx.insert(schema.analyticsEvents).values({
            eventType: 'verification_completed',
            planId: session.planId,
            userId: session.userId,
            statusCode: 200,
            durationMs,
            metadataJson: { sessionId: session.id },
            createdAt: now,
          });
        }

        return {
          accepted: true,
          statusCode: 200,
          reason: allCompleted ? 'All checkpoints completed.' : 'Checkpoint completed.',
          sessionId: session.id,
          checkpointIndex: cp.checkpointIndex,
          allCompleted,
        };
      });
    }

    // Local preview fallback
    const state = getFortressLocal();
    if (uniqueId && state.checkpointEvents.some((e) => e.providerUniqueId === uniqueId)) {
      return {
        accepted: false,
        duplicate: true,
        statusCode: 409,
        reason: 'Duplicate postback transaction rejected.',
      };
    }

    const cp = state.verificationCheckpoints.find((c) => c.clickToken === clickId);
    if (!cp) {
      state.checkpointEvents.push({
        id: state.nextEventId++,
        sessionId: null,
        checkpointId: null,
        checkpointIndex: null,
        eventType: 'postback_rejected',
        providerUniqueId: null,
        sourceIp: input.sourceIp,
        valid: false,
        reason: 'unknown_click_id',
        rawSummary: sanitizeAuditMetadata(input.rawSummary),
        createdAt: now.toISOString(),
      });
      saveFortressLocal(state);
      return { accepted: false, statusCode: 404, reason: 'Unknown checkpoint click identifier.' };
    }

    const session = state.verificationSessions.find((s) => s.id === cp.sessionId);
    if (!session || session.status !== 'active' || new Date(session.expiresAt).getTime() <= now.getTime()) {
      return { accepted: false, statusCode: 400, reason: 'Verification session is inactive or expired.' };
    }

    if (cp.status === 'completed') {
      state.checkpointEvents.push({
        id: state.nextEventId++,
        sessionId: session.id,
        checkpointId: cp.id,
        checkpointIndex: cp.checkpointIndex,
        eventType: 'duplicate_rejected',
        providerUniqueId: null,
        sourceIp: input.sourceIp,
        valid: false,
        reason: 'checkpoint_already_completed',
        rawSummary: sanitizeAuditMetadata(input.rawSummary),
        createdAt: now.toISOString(),
      });
      saveFortressLocal(state);
      return {
        accepted: false,
        duplicate: true,
        statusCode: 409,
        reason: 'Checkpoint already completed.',
        sessionId: session.id,
        checkpointIndex: cp.checkpointIndex,
      };
    }

    if (cp.status !== 'available' && cp.status !== 'in_progress') {
      return { accepted: false, statusCode: 400, reason: 'Checkpoint is locked and cannot be completed out of order.' };
    }

    cp.status = 'completed';
    cp.completedAt = now.toISOString();
    cp.updatedAt = now.toISOString();

    const nextCp = state.verificationCheckpoints.find(
      (c) => c.sessionId === session.id && c.checkpointIndex === cp.checkpointIndex + 1
    );
    if (nextCp && nextCp.status === 'locked') {
      nextCp.status = 'available';
      nextCp.updatedAt = now.toISOString();
    }

    session.completedCheckpoints = Math.min(
      session.requiredCheckpoints,
      session.completedCheckpoints + 1
    );
    const allCompleted = session.completedCheckpoints >= session.requiredCheckpoints;
    if (allCompleted) {
      session.status = 'completed';
      session.completedAt = now.toISOString();
      session.claimTokenHash = hmacTokenHash(generateOpaqueToken(32));
    }

    state.checkpointEvents.push({
      id: state.nextEventId++,
      sessionId: session.id,
      checkpointId: cp.id,
      checkpointIndex: cp.checkpointIndex,
      eventType: 'completed',
      providerUniqueId: uniqueId,
      sourceIp: input.sourceIp,
      valid: true,
      reason: 'postback_verified',
      rawSummary: sanitizeAuditMetadata(input.rawSummary),
      createdAt: now.toISOString(),
    });
    state.analyticsEvents.push({
      id: state.nextAnalyticsId++,
      eventType: 'checkpoint_completed',
      planId: session.planId,
      checkpointIndex: cp.checkpointIndex,
      userId: session.userId,
      statusCode: 200,
      durationMs: null,
      metadataJson: { sessionId: session.id },
      createdAt: now.toISOString(),
    });
    if (allCompleted) {
      state.analyticsEvents.push({
        id: state.nextAnalyticsId++,
        eventType: 'verification_completed',
        planId: session.planId,
        checkpointIndex: null,
        userId: session.userId,
        statusCode: 200,
        durationMs: Math.max(0, now.getTime() - new Date(session.startedAt).getTime()),
        metadataJson: { sessionId: session.id },
        createdAt: now.toISOString(),
      });
    }
    saveFortressLocal(state);

    return {
      accepted: true,
      statusCode: 200,
      reason: allCompleted ? 'All checkpoints completed.' : 'Checkpoint completed.',
      sessionId: session.id,
      checkpointIndex: cp.checkpointIndex,
      allCompleted,
    };
  },

  // ---------------- ATOMIC, IDEMPOTENT CLAIM ----------------
  async claimKeyForVerificationSession(input: {
    rawSessionToken: string;
    ipAddress: string | null;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    reason?: string;
    alreadyClaimed?: boolean;
    key?: string;
    keyPreview?: string;
    planName?: string;
    expiresAt?: Date;
  }> {
    const found = await this.getVerificationSessionByToken(input.rawSessionToken);
    if (!found) {
      return { ok: false, statusCode: 403, reason: 'No active verification session found. Complete verification first.' };
    }
    const { session } = found;
    const now = new Date();

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      return await db.transaction(async (tx) => {
        // Check idempotent existing claim first
        const existingClaims = await tx
          .select()
          .from(schema.keyClaims)
          .where(eq(schema.keyClaims.sessionId, session.id))
          .limit(1);
        const existingClaim = existingClaims[0];
        if (existingClaim) {
          const existingKeyRows = await tx
            .select()
            .from(schema.accessKeys)
            .where(eq(schema.accessKeys.id, existingClaim.keyId))
            .limit(1);
          const unsealed = unsealSecretText(existingClaim.sealedKey);
          return {
            ok: true,
            statusCode: 200,
            alreadyClaimed: true,
            key: unsealed ?? existingKeyRows[0]?.keyPreview ?? 'CLAIMED',
            keyPreview: existingKeyRows[0]?.keyPreview,
            planName: session.planName,
            expiresAt: existingClaim.expiresAt,
          };
        }

        if (session.status === 'expired' || new Date(session.expiresAt).getTime() <= now.getTime()) {
          return { ok: false, statusCode: 403, reason: 'Verification session has expired.' };
        }
        if (session.status !== 'completed' || session.completedCheckpoints < session.requiredCheckpoints) {
          return {
            ok: false,
            statusCode: 403,
            reason: `Verification incomplete (${session.completedCheckpoints}/${session.requiredCheckpoints} checkpoints verified).`,
          };
        }

        const plaintextKey = generateSecureAccessKey('NR');
        const keyExpiresAt = new Date(now.getTime() + session.durationHours * 60 * 60 * 1000);
        const keyId = crypto.randomUUID();
        const keyPreview = maskAccessKey(plaintextKey);

        await tx.insert(schema.accessKeys).values({
          id: keyId,
          keyHash: hmacKeyHash(plaintextKey),
          keyPreview,
          keyPrefix: 'NR',
          planId: session.planId,
          tier: session.planName,
          status: 'active',
          maxUses: 0, // Valid within its duration window
          usageCount: 0,
          userId: session.userId,
          guestId: session.guestId,
          boundUserId: session.userId,
          notes: `Claimed via ${session.planName} verification`,
          expiresAt: keyExpiresAt,
          createdAt: now,
        });

        await tx.insert(schema.keyClaims).values({
          id: crypto.randomUUID(),
          sessionId: session.id,
          keyId,
          userId: session.userId,
          guestId: session.guestId,
          sealedKey: sealSecretText(plaintextKey),
          ipAddress: input.ipAddress,
          expiresAt: keyExpiresAt,
          claimedAt: now,
        });

        await tx
          .update(schema.verificationSessions)
          .set({ status: 'claimed', claimedAt: now, claimTokenHash: null })
          .where(eq(schema.verificationSessions.id, session.id));

        await tx.insert(schema.analyticsEvents).values({
          eventType: 'key_generated',
          planId: session.planId,
          userId: session.userId,
          statusCode: 201,
          metadataJson: { source: 'claim', keyId },
          createdAt: now,
        });

        return {
          ok: true,
          statusCode: 200,
          alreadyClaimed: false,
          key: plaintextKey,
          keyPreview,
          planName: session.planName,
          expiresAt: keyExpiresAt,
        };
      });
    }

    // Local preview store atomic/idempotent claim
    const state = getFortressLocal();
    const existingClaim = state.keyClaims.find((c) => c.sessionId === session.id);
    if (existingClaim) {
      const keyRow = state.accessKeys.find((k) => k.id === existingClaim.keyId);
      const unsealed = unsealSecretText(existingClaim.sealedKey);
      return {
        ok: true,
        statusCode: 200,
        alreadyClaimed: true,
        key: unsealed ?? keyRow?.keyPreview ?? 'CLAIMED',
        keyPreview: keyRow?.keyPreview,
        planName: session.planName,
        expiresAt: new Date(existingClaim.expiresAt),
      };
    }

    if (session.status === 'expired' || session.expiresAt.getTime() <= now.getTime()) {
      return { ok: false, statusCode: 403, reason: 'Verification session has expired.' };
    }
    if (session.status !== 'completed' || session.completedCheckpoints < session.requiredCheckpoints) {
      return {
        ok: false,
        statusCode: 403,
        reason: `Verification incomplete (${session.completedCheckpoints}/${session.requiredCheckpoints} checkpoints verified).`,
      };
    }

    const plaintextKey = generateSecureAccessKey('NR');
    const keyExpiresAt = new Date(now.getTime() + session.durationHours * 60 * 60 * 1000);
    const keyId = crypto.randomUUID();
    const keyPreview = maskAccessKey(plaintextKey);

    state.accessKeys.unshift({
      id: keyId,
      keyHash: hmacKeyHash(plaintextKey),
      keyPreview,
      keyPrefix: 'NR',
      planId: session.planId,
      tier: session.planName,
      status: 'active',
      maxUses: 0,
      usageCount: 0,
      userId: session.userId,
      guestId: session.guestId,
      boundUserId: session.userId,
      allowedLoaderVersion: null,
      notes: `Claimed via ${session.planName} verification`,
      createdByAdminId: null,
      redeemedByUserId: null,
      redeemedAt: null,
      lastValidatedAt: null,
      expiresAt: keyExpiresAt.toISOString(),
      createdAt: now.toISOString(),
    });

    state.keyClaims.push({
      id: crypto.randomUUID(),
      sessionId: session.id,
      keyId,
      userId: session.userId,
      guestId: session.guestId,
      sealedKey: sealSecretText(plaintextKey),
      ipAddress: input.ipAddress,
      expiresAt: keyExpiresAt.toISOString(),
      claimedAt: now.toISOString(),
    });

    const targetSession = state.verificationSessions.find((s) => s.id === session.id);
    if (targetSession) {
      targetSession.status = 'claimed';
      targetSession.claimedAt = now.toISOString();
      targetSession.claimTokenHash = null;
    }

    state.analyticsEvents.push({
      id: state.nextAnalyticsId++,
      eventType: 'key_generated',
      planId: session.planId,
      checkpointIndex: null,
      userId: session.userId,
      statusCode: 201,
      durationMs: null,
      metadataJson: { source: 'claim', keyId },
      createdAt: now.toISOString(),
    });
    saveFortressLocal(state);

    return {
      ok: true,
      statusCode: 200,
      alreadyClaimed: false,
      key: plaintextKey,
      keyPreview,
      planName: session.planName,
      expiresAt: keyExpiresAt,
    };
  },

  // ---------------- LOADER VERSIONS & SETTINGS ----------------
  async getLoaderSettings(): Promise<LoaderSettingsRecord> {
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Configure and verify DATABASE_URL before using the shared loader.');
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.loaderSettings)
        .where(eq(schema.loaderSettings.id, 'default'))
        .limit(1);
      return (
        rows[0] ?? {
          id: 'default',
          publicEndpoint: 'https://naero.cyou/api/loader',
          requireValidKey: true,
          autoObfuscate: true,
          minLoaderVersion: '1.0.0',
          contentType: 'text/plain',
          updatedByAdminId: null,
          updatedAt: new Date(),
        }
      );
    }
    const state = getFortressLocal();
    return {
      ...state.loaderSettings,
      autoObfuscate: state.loaderSettings.autoObfuscate ?? true,
      updatedAt: new Date(state.loaderSettings.updatedAt),
    };
  },

  async updateLoaderSettings(
    patch: Partial<Pick<LoaderSettingsRecord, 'publicEndpoint' | 'requireValidKey' | 'autoObfuscate' | 'minLoaderVersion' | 'contentType'>>,
    adminId: string
  ): Promise<LoaderSettingsRecord> {
    const now = new Date();
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Configure and verify DATABASE_URL before saving loader settings.');
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.loaderSettings)
        .set({ ...patch, updatedByAdminId: adminId, updatedAt: now })
        .where(eq(schema.loaderSettings.id, 'default'))
        .returning();
      return updated[0];
    }
    const state = getFortressLocal();
    Object.assign(state.loaderSettings, patch, {
      updatedByAdminId: adminId,
      updatedAt: now.toISOString(),
    });
    saveFortressLocal(state);
    return { ...state.loaderSettings, updatedAt: now };
  },

  async getPublishedLoader(): Promise<LoaderVersionRecord | null> {
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. The published loader cannot be read safely.');
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.loaderVersions)
        .where(eq(schema.loaderVersions.status, 'published'))
        .orderBy(desc(schema.loaderVersions.publishedAt))
        .limit(1);
      return rows[0] ?? null;
    }
    const state = getFortressLocal();
    const match = state.loaderVersions
      .filter((v) => v.status === 'published')
      .sort(
        (a, b) =>
          new Date(b.publishedAt || b.createdAt).getTime() -
          new Date(a.publishedAt || a.createdAt).getTime()
      )[0];
    return match
      ? {
          ...match,
          publishedAt: match.publishedAt ? new Date(match.publishedAt) : null,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async listLoaderVersions(): Promise<LoaderVersionRecord[]> {
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Loader drafts cannot be loaded safely.');
    if (db) {
      await ensureFortressSeeded();
      return await db
        .select()
        .from(schema.loaderVersions)
        .orderBy(desc(schema.loaderVersions.updatedAt))
        .limit(50);
    }
    const state = getFortressLocal();
    return [...state.loaderVersions]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((v) => ({
        ...v,
        publishedAt: v.publishedAt ? new Date(v.publishedAt) : null,
        createdAt: new Date(v.createdAt),
        updatedAt: new Date(v.updatedAt),
      }));
  },

  async saveLoaderDraft(input: {
    version: string;
    code: string;
    notes?: string;
    authorId: string;
    authorLabel: string;
  }): Promise<LoaderVersionRecord> {
    if (typeof input.code !== 'string' || !input.code.trim()) {
      throw new Error('Loader code cannot be empty.');
    }
    const now = new Date();
    const record: LoaderVersionRecord = {
      id: crypto.randomUUID(),
      version: input.version.trim() || '1.0.1',
      code: input.code,
      notes: input.notes?.trim() || null,
      status: 'draft',
      checksum: computeChecksum(input.code),
      authorId: input.authorId,
      authorLabel: input.authorLabel,
      publishedById: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Loader drafts cannot be saved. Configure and verify DATABASE_URL.');
    if (db) {
      await ensureFortressSeeded();
      const inserted = await db.insert(schema.loaderVersions).values(record).returning();
      return inserted[0];
    }
    const state = getFortressLocal();
    state.loaderVersions.unshift({
      ...record,
      publishedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    saveFortressLocal(state);
    return record;
  },

  async updateLoaderDraft(
    id: string,
    patch: { version?: string; code?: string; notes?: string },
    adminId: string
  ): Promise<LoaderVersionRecord> {
    const existingList = await this.listLoaderVersions();
    const existing = existingList.find((v) => v.id === id);
    if (!existing) {
      throw new Error('Loader version not found.');
    }
    if (existing.status !== 'draft') {
      throw new Error('Only draft loader versions can be edited directly. Create a new draft to modify live or archived code.');
    }
    const nextCode = typeof patch.code === 'string' ? patch.code : existing.code;
    if (!nextCode.trim()) {
      throw new Error('Loader code cannot be empty.');
    }
    const nextVersion = typeof patch.version === 'string' && patch.version.trim() ? patch.version.trim() : existing.version;
    const nextNotes = typeof patch.notes === 'string' ? patch.notes.trim() || null : existing.notes;
    const nextChecksum = computeChecksum(nextCode);
    const now = new Date();

    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Loader drafts cannot be updated. Configure and verify DATABASE_URL.');
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.loaderVersions)
        .set({
          version: nextVersion,
          code: nextCode,
          notes: nextNotes,
          checksum: nextChecksum,
          authorId: adminId,
          updatedAt: now,
        })
        .where(eq(schema.loaderVersions.id, id))
        .returning();
      return updated[0];
    }

    const state = getFortressLocal();
    const target = state.loaderVersions.find((v) => v.id === id)!;
    target.version = nextVersion;
    target.code = nextCode;
    target.notes = nextNotes;
    target.checksum = nextChecksum;
    target.authorId = adminId;
    target.updatedAt = now.toISOString();
    saveFortressLocal(state);
    return {
      ...target,
      publishedAt: target.publishedAt ? new Date(target.publishedAt) : null,
      createdAt: new Date(target.createdAt),
      updatedAt: now,
    };
  },

  async deleteLoaderVersion(id: string): Promise<{ deleted: boolean; reason?: string }> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.loaderVersions)
        .where(eq(schema.loaderVersions.id, id))
        .limit(1);
      if (!rows[0]) return { deleted: false, reason: 'Loader version not found.' };
      if (rows[0].status === 'published') {
        return { deleted: false, reason: 'Cannot delete the currently published loader version. Publish or rollback another version first.' };
      }
      await db.delete(schema.loaderVersions).where(eq(schema.loaderVersions.id, id));
      return { deleted: true };
    }

    const state = getFortressLocal();
    const target = state.loaderVersions.find((v) => v.id === id);
    if (!target) return { deleted: false, reason: 'Loader version not found.' };
    if (target.status === 'published') {
      return { deleted: false, reason: 'Cannot delete the currently published loader version. Publish or rollback another version first.' };
    }
    state.loaderVersions = state.loaderVersions.filter((v) => v.id !== id);
    saveFortressLocal(state);
    return { deleted: true };
  },

  async publishLoaderVersion(id: string, adminId: string): Promise<LoaderVersionRecord | null> {
    const now = new Date();
    const db = getDrizzleDb();
    if (!db) throw new Error('Shared PostgreSQL database is unavailable. Publishing is disabled until the database is healthy.');
    if (db) {
      await ensureFortressSeeded();
      return await db.transaction(async (tx) => {
        const targetRows = await tx
          .select()
          .from(schema.loaderVersions)
          .where(eq(schema.loaderVersions.id, id))
          .limit(1);
        if (!targetRows[0]) return null;
        if (!targetRows[0].code || !targetRows[0].code.trim()) {
          throw new Error('Cannot publish an empty loader script.');
        }
        await tx
          .update(schema.loaderVersions)
          .set({ status: 'archived', updatedAt: now })
          .where(eq(schema.loaderVersions.status, 'published'));
        const updated = await tx
          .update(schema.loaderVersions)
          .set({ status: 'published', publishedById: adminId, publishedAt: now, updatedAt: now })
          .where(eq(schema.loaderVersions.id, id))
          .returning();
        return updated[0] ?? null;
      });
    }
    const state = getFortressLocal();
    const target = state.loaderVersions.find((v) => v.id === id);
    if (!target) return null;
    if (!target.code || !target.code.trim()) {
      throw new Error('Cannot publish an empty loader script.');
    }
    for (const v of state.loaderVersions) {
      if (v.status === 'published') {
        v.status = 'archived';
        v.updatedAt = now.toISOString();
      }
    }
    target.status = 'published';
    target.publishedById = adminId;
    target.publishedAt = now.toISOString();
    target.updatedAt = now.toISOString();
    saveFortressLocal(state);
    return {
      ...target,
      publishedAt: now,
      createdAt: new Date(target.createdAt),
      updatedAt: now,
    };
  },

  // ---------------- USERS ADMIN ----------------
  async listUsersAdmin(search = ''): Promise<
    Array<{
      id: string;
      username: string;
      email: string;
      emailVerified: boolean;
      role: string;
      status: string;
      keyCount: number;
      verificationCount: number;
      lastActiveAt: Date | null;
      createdAt: Date;
    }>
  > {
    const q = search.trim().toLowerCase();
    const db = getDrizzleDb();
    let usersList: UserRecord[] = [];
    let keysList: AccessKeyRecord[] = [];
    let sessionsList: VerificationSessionRecord[] = [];

    if (db) {
      await ensureFortressSeeded();
      usersList = await db.select().from(schema.users).orderBy(desc(schema.users.createdAt)).limit(250);
      keysList = await db.select().from(schema.accessKeys);
      sessionsList = await db.select().from(schema.verificationSessions);
    } else {
      const root = readLocalStore();
      const state = getFortressLocal();
      usersList = root.users.map((u) => ({
        ...u,
        status: u.status || 'active',
        lastActiveAt: u.lastActiveAt ? new Date(u.lastActiveAt) : null,
        createdAt: new Date(u.createdAt),
        updatedAt: new Date(u.updatedAt),
      }));
      keysList = state.accessKeys.map((k) => ({
        ...k,
        redeemedAt: k.redeemedAt ? new Date(k.redeemedAt) : null,
        lastValidatedAt: k.lastValidatedAt ? new Date(k.lastValidatedAt) : null,
        expiresAt: new Date(k.expiresAt),
        createdAt: new Date(k.createdAt),
      }));
      sessionsList = state.verificationSessions.map((s) => ({
        ...s,
        startedAt: new Date(s.startedAt),
        completedAt: s.completedAt ? new Date(s.completedAt) : null,
        claimedAt: s.claimedAt ? new Date(s.claimedAt) : null,
        expiresAt: new Date(s.expiresAt),
      }));
    }

    return usersList
      .filter((u) => !q || u.displayUsername.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.id.toLowerCase().includes(q))
      .map((u) => ({
        id: u.id,
        username: u.displayUsername,
        email: u.email,
        emailVerified: u.emailVerified,
        role: u.role,
        status: u.status || 'active',
        keyCount: keysList.filter((k) => k.userId === u.id || k.boundUserId === u.id || k.redeemedByUserId === u.id).length,
        verificationCount: sessionsList.filter((s) => s.userId === u.id).length,
        lastActiveAt: u.lastActiveAt,
        createdAt: u.createdAt,
      }));
  },

  async setUserStatusAdmin(userId: string, status: 'active' | 'suspended'): Promise<boolean> {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.users)
        .set({ status, updatedAt: now })
        .where(eq(schema.users.id, userId))
        .returning({ id: schema.users.id });
      if (updated.length > 0 && status === 'suspended') {
        await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
      }
      return updated.length > 0;
    }
    const root = readLocalStore();
    const target = root.users.find((u) => u.id === userId);
    if (!target) return false;
    target.status = status;
    target.updatedAt = now.toISOString();
    if (status === 'suspended') {
      root.sessions = root.sessions.filter((s) => s.userId !== userId);
    }
    writeLocalStore(root);
    return true;
  },

  async revokeAllKeysForUserAdmin(userId: string): Promise<number> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.accessKeys)
        .set({ status: 'revoked' })
        .where(
          and(
            sql`(${schema.accessKeys.userId} = ${userId} OR ${schema.accessKeys.boundUserId} = ${userId} OR ${schema.accessKeys.redeemedByUserId} = ${userId})`,
            sql`${schema.accessKeys.status} != 'revoked'`
          )
        )
        .returning({ id: schema.accessKeys.id });
      return updated.length;
    }
    const state = getFortressLocal();
    let count = 0;
    for (const k of state.accessKeys) {
      if ((k.userId === userId || k.boundUserId === userId || k.redeemedByUserId === userId) && k.status !== 'revoked') {
        k.status = 'revoked';
        count += 1;
      }
    }
    if (count > 0) saveFortressLocal(state);
    return count;
  },

  // ---------------- VERIFICATION MONITOR & AUDIT LOGS ----------------
  async listVerificationSessionsAdmin(limit = 60): Promise<
    Array<VerificationSessionRecord & { checkpoints: VerificationCheckpointRecord[] }>
  > {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const sessions = await db
        .select()
        .from(schema.verificationSessions)
        .orderBy(desc(schema.verificationSessions.startedAt))
        .limit(limit);
      const cps = await db
        .select()
        .from(schema.verificationCheckpoints)
        .orderBy(schema.verificationCheckpoints.checkpointIndex);
      return sessions.map((s) => ({
        ...s,
        checkpoints: cps.filter((c) => c.sessionId === s.id),
      }));
    }
    const state = getFortressLocal();
    return state.verificationSessions.slice(0, limit).map((s) => ({
      ...s,
      startedAt: new Date(s.startedAt),
      completedAt: s.completedAt ? new Date(s.completedAt) : null,
      claimedAt: s.claimedAt ? new Date(s.claimedAt) : null,
      expiresAt: new Date(s.expiresAt),
      checkpoints: state.verificationCheckpoints
        .filter((c) => c.sessionId === s.id)
        .sort((a, b) => a.checkpointIndex - b.checkpointIndex)
        .map((c) => ({
          ...c,
          antiBypassNonceHash: c.antiBypassNonceHash ?? null,
          dynamicApiGenerated: Boolean(c.dynamicApiGenerated),
          antiBypassUsedAt: c.antiBypassUsedAt ? new Date(c.antiBypassUsedAt) : null,
          startedAt: c.startedAt ? new Date(c.startedAt) : null,
          completedAt: c.completedAt ? new Date(c.completedAt) : null,
          updatedAt: new Date(c.updatedAt),
        })),
    }));
  },

  async listVerificationSessionsForUser(
    userId: string,
    limit = 15
  ): Promise<Array<VerificationSessionRecord & { checkpoints: VerificationCheckpointRecord[] }>> {
    const safeLimit = Math.min(50, Math.max(1, limit));
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const sessions = await db
        .select()
        .from(schema.verificationSessions)
        .where(eq(schema.verificationSessions.userId, userId))
        .orderBy(desc(schema.verificationSessions.startedAt))
        .limit(safeLimit);
      if (sessions.length === 0) return [];
      const ids = new Set(sessions.map((s) => s.id));
      const cps = await db
        .select()
        .from(schema.verificationCheckpoints)
        .orderBy(schema.verificationCheckpoints.checkpointIndex);
      return sessions.map((s) => ({
        ...s,
        checkpoints: cps.filter((c) => c.sessionId === s.id && ids.has(c.sessionId)),
      }));
    }
    const state = getFortressLocal();
    return state.verificationSessions
      .filter((s) => s.userId === userId)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, safeLimit)
      .map((s) => ({
        ...s,
        startedAt: new Date(s.startedAt),
        completedAt: s.completedAt ? new Date(s.completedAt) : null,
        claimedAt: s.claimedAt ? new Date(s.claimedAt) : null,
        expiresAt: new Date(s.expiresAt),
        checkpoints: state.verificationCheckpoints
          .filter((c) => c.sessionId === s.id)
          .sort((a, b) => a.checkpointIndex - b.checkpointIndex)
          .map((c) => ({
            ...c,
            antiBypassNonceHash: c.antiBypassNonceHash ?? null,
            dynamicApiGenerated: Boolean(c.dynamicApiGenerated),
            antiBypassUsedAt: c.antiBypassUsedAt ? new Date(c.antiBypassUsedAt) : null,
            startedAt: c.startedAt ? new Date(c.startedAt) : null,
            completedAt: c.completedAt ? new Date(c.completedAt) : null,
            updatedAt: new Date(c.updatedAt),
          })),
      }));
  },

  async listHwidResetRequestsForUser(userId: string, limit = 15): Promise<DiscordRequestRecord[]> {
    const safeLimit = Math.min(50, Math.max(1, limit));
    const all = await this.listDiscordRequests({ category: 'key-help', limit: 500 });
    return all
      .filter(
        (r) =>
          r.extraMeta?.type === 'hwid_reset' &&
          r.extraMeta?.userId === userId
      )
      .slice(0, safeLimit);
  },

  async listCheckpointEventsAdmin(limit = 60): Promise<CheckpointEventRecord[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      return await db
        .select()
        .from(schema.checkpointEvents)
        .orderBy(desc(schema.checkpointEvents.createdAt))
        .limit(limit);
    }
    const state = getFortressLocal();
    return [...state.checkpointEvents]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit)
      .map((e) => ({ ...e, createdAt: new Date(e.createdAt) }));
  },

  async listAuditLogs(filters: { eventType?: string; search?: string; limit?: number }): Promise<AuditLogRecord[]> {
    const limit = Math.min(250, Math.max(1, filters.limit ?? 100));
    const q = filters.search?.trim().toLowerCase() || '';
    const typeFilter = filters.eventType?.trim() || 'all';
    const db = getDrizzleDb();
    let logs: AuditLogRecord[] = [];
    if (db) {
      await ensureFortressSeeded();
      logs = await db
        .select()
        .from(schema.auditLogs)
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(400);
    } else {
      const state = getFortressLocal();
      logs = state.auditLogs.map((l) => ({ ...l, createdAt: new Date(l.createdAt) }));
    }
    return logs
      .filter((l) => {
        const typeOk = typeFilter === 'all' || l.eventType === typeFilter;
        const textOk =
          !q ||
          l.eventType.toLowerCase().includes(q) ||
          l.actorLabel.toLowerCase().includes(q) ||
          (l.targetId || '').toLowerCase().includes(q) ||
          JSON.stringify(l.metadataJson).toLowerCase().includes(q);
        return typeOk && textOk;
      })
      .slice(0, limit);
  },

  // ---------------- REAL AGGREGATED ANALYTICS ----------------
  async getAnalytics(input: { from: Date; to: Date }) {
    const fromMs = input.from.getTime();
    const toMs = input.to.getTime();
    const db = getDrizzleDb();

    let keys: AccessKeyRecord[] = [];
    let usersList: UserRecord[] = [];
    let sessions: VerificationSessionRecord[] = [];
    let events: AnalyticsEventRecord[] = [];

    if (db) {
      await ensureFortressSeeded();
      keys = await db.select().from(schema.accessKeys);
      usersList = await db.select().from(schema.users);
      sessions = await db.select().from(schema.verificationSessions);
      events = await db
        .select()
        .from(schema.analyticsEvents)
        .where(and(gte(schema.analyticsEvents.createdAt, input.from), lte(schema.analyticsEvents.createdAt, input.to)));
    } else {
      const root = readLocalStore();
      const state = getFortressLocal();
      keys = state.accessKeys.map((k) => ({
        ...k,
        redeemedAt: k.redeemedAt ? new Date(k.redeemedAt) : null,
        lastValidatedAt: k.lastValidatedAt ? new Date(k.lastValidatedAt) : null,
        expiresAt: new Date(k.expiresAt),
        createdAt: new Date(k.createdAt),
      }));
      usersList = root.users.map((u) => ({
        ...u,
        status: u.status || 'active',
        lastActiveAt: u.lastActiveAt ? new Date(u.lastActiveAt) : null,
        createdAt: new Date(u.createdAt),
        updatedAt: new Date(u.updatedAt),
      }));
      sessions = state.verificationSessions.map((s) => ({
        ...s,
        startedAt: new Date(s.startedAt),
        completedAt: s.completedAt ? new Date(s.completedAt) : null,
        claimedAt: s.claimedAt ? new Date(s.claimedAt) : null,
        expiresAt: new Date(s.expiresAt),
      }));
      events = state.analyticsEvents
        .filter((e) => {
          const ts = new Date(e.createdAt).getTime();
          return ts >= fromMs && ts <= toMs;
        })
        .map((e) => ({ ...e, createdAt: new Date(e.createdAt) }));
    }

    const inRange = (d: Date) => {
      const t = d.getTime();
      return t >= fromMs && t <= toMs;
    };

    const keysWithStatus = keys.map((k) => ({
      ...k,
      effectiveStatus: resolveEffectiveKeyStatus(k),
    }));

    const rangeSessions = sessions.filter((s) => inRange(s.startedAt));
    const completedSessions = rangeSessions.filter((s) => s.status === 'completed' || s.status === 'claimed');
    const avgCompletionSeconds =
      completedSessions.length > 0
        ? Math.round(
            completedSessions.reduce((acc, s) => {
              const end = s.completedAt ? s.completedAt.getTime() : s.startedAt.getTime();
              return acc + Math.max(0, end - s.startedAt.getTime()) / 1000;
            }, 0) / completedSessions.length
          )
        : 0;

    // Checkpoint completion rates (1..5)
    const checkpointStats = [1, 2, 3, 4, 5].map((index) => {
      const startedCount = rangeSessions.filter((s) => s.requiredCheckpoints >= index).length;
      const completedCount = rangeSessions.filter((s) => s.completedCheckpoints >= index).length;
      return {
        index,
        label: `CP ${index}`,
        startedCount,
        completedCount,
        rate: startedCount > 0 ? Math.round((completedCount / startedCount) * 100) : 0,
      };
    });

    // Plan breakdown
    const plans = await this.listAccessPlans(false);
    const planBreakdown = plans.map((plan) => {
      const planSessions = rangeSessions.filter((s) => s.planId === plan.id);
      const planCompleted = planSessions.filter((s) => s.status === 'completed' || s.status === 'claimed');
      return {
        planId: plan.id,
        planName: plan.name,
        started: planSessions.length,
        completed: planCompleted.length,
        rate: planSessions.length > 0 ? Math.round((planCompleted.length / planSessions.length) * 100) : 0,
      };
    });

    // Time-series buckets across the requested window
    const spanHours = Math.max(1, (toMs - fromMs) / 3_600_000);
    const useHourly = spanHours <= 36;
    const bucketCount = useHourly ? Math.min(24, Math.ceil(spanHours)) : Math.min(30, Math.max(7, Math.ceil(spanHours / 24)));
    const bucketMs = Math.max(1, (toMs - fromMs) / bucketCount);

    const series = Array.from({ length: bucketCount }).map((_, idx) => {
      const bStart = fromMs + idx * bucketMs;
      const bEnd = idx === bucketCount - 1 ? toMs + 1 : bStart + bucketMs;
      const d = new Date(bStart);
      const label = useHourly
        ? `${String(d.getHours()).padStart(2, '0')}:00`
        : `${d.getMonth() + 1}/${d.getDate()}`;

      const inBucket = (ts: Date) => {
        const t = ts.getTime();
        return t >= bStart && t < bEnd;
      };

      return {
        label,
        keysGenerated: keys.filter((k) => inBucket(k.createdAt)).length,
        keysRedeemed: keys.filter((k) => k.redeemedAt && inBucket(k.redeemedAt)).length,
        loaderRequests: events.filter((e) => (e.eventType === 'loader_request_ok' || e.eventType === 'loader_request_fail') && inBucket(e.createdAt)).length,
        verificationsPassed: sessions.filter((s) => s.completedAt && inBucket(s.completedAt)).length,
      };
    });

    const loaderOk = events.filter((e) => e.eventType === 'loader_request_ok').length;
    const loaderFail = events.filter((e) => e.eventType === 'loader_request_fail').length;
    const validateOk = events.filter((e) => e.eventType === 'key_validate_ok').length;
    const validateFail = events.filter((e) => e.eventType === 'key_validate_fail').length;
    const apiErrors = events.filter((e) => e.eventType === 'api_error' || e.eventType === 'postback_rejected').length;

    return {
      overview: {
        totalKeys: keys.length,
        activeKeys: keysWithStatus.filter((k) => k.effectiveStatus === 'active' || k.effectiveStatus === 'unclaimed').length,
        redeemedKeys: keysWithStatus.filter((k) => k.effectiveStatus === 'redeemed' || k.redeemedAt !== null).length,
        revokedKeys: keysWithStatus.filter((k) => k.effectiveStatus === 'revoked').length,
        expiredKeys: keysWithStatus.filter((k) => k.effectiveStatus === 'expired').length,
        totalUsers: usersList.length,
        newUsersInRange: usersList.filter((u) => inRange(u.createdAt)).length,
        returningUsersInRange: usersList.filter((u) => u.lastActiveAt && inRange(u.lastActiveAt) && !inRange(u.createdAt)).length,
        totalSessions: rangeSessions.length,
        activeSessions: sessions.filter((s) => s.status === 'active' && s.expiresAt.getTime() > Date.now()).length,
        successfulVerifications: completedSessions.length,
        failedVerifications: rangeSessions.filter((s) => s.status === 'failed' || s.status === 'expired').length + events.filter((e) => e.eventType === 'postback_rejected').length,
        abandonedVerifications: rangeSessions.filter((s) => s.status === 'abandoned').length,
        checkpointCompletions: events.filter((e) => e.eventType === 'checkpoint_completed').length,
        avgCompletionSeconds,
        loaderRequests: loaderOk + loaderFail,
        loaderSuccess: loaderOk,
        loaderFailures: loaderFail,
        keyValidations: validateOk + validateFail,
        invalidKeyAttempts: validateFail,
        apiErrors,
      },
      checkpointStats,
      planBreakdown,
      series,
    };
  },

  async getLoaderMetrics(input: {
    from: Date;
    to: Date;
    bucketCount: number;
    mode: 'minute' | 'hour' | 'day';
  }) {
    const fromMs = input.from.getTime();
    const toMs = input.to.getTime();
    const db = getDrizzleDb();

    let events: AnalyticsEventRecord[] = [];
    if (db) {
      await ensureFortressSeeded();
      events = await db
        .select()
        .from(schema.analyticsEvents)
        .where(
          and(
            inArray(schema.analyticsEvents.eventType, ['loader_request_ok', 'loader_request_fail']),
            gte(schema.analyticsEvents.createdAt, input.from),
            lte(schema.analyticsEvents.createdAt, input.to)
          )
        );
    } else {
      const state = getFortressLocal();
      events = state.analyticsEvents
        .filter((e) => {
          if (e.eventType !== 'loader_request_ok' && e.eventType !== 'loader_request_fail') return false;
          const ts = new Date(e.createdAt).getTime();
          return ts >= fromMs && ts <= toMs;
        })
        .map((e) => ({ ...e, createdAt: new Date(e.createdAt) }));
    }

    const bucketCount = Math.max(1, input.bucketCount);
    const bucketMs = Math.max(1, (toMs - fromMs) / bucketCount);

    const formatLabel = (tsMs: number) => {
      const d = new Date(tsMs);
      if (input.mode === 'minute' || input.mode === 'hour') {
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
      return `${d.getMonth() + 1}/${d.getDate()}`;
    };

    const buckets = Array.from({ length: bucketCount }).map((_, idx) => {
      const startMs = fromMs + idx * bucketMs;
      const endMs = idx === bucketCount - 1 ? toMs + 1 : startMs + bucketMs;
      return {
        startMs,
        endMs,
        label: formatLabel(startMs),
        successExecutions: 0,
        failedExecutions: 0,
        totalExecutions: 0,
      };
    });

    let successExecutions = 0;
    let failedExecutions = 0;

    for (const ev of events) {
      const ts = ev.createdAt.getTime();
      if (ts < fromMs || ts > toMs) continue;
      const rawIdx = Math.floor((ts - fromMs) / bucketMs);
      const idx = Math.max(0, Math.min(bucketCount - 1, rawIdx));
      if (ev.eventType === 'loader_request_ok') {
        buckets[idx].successExecutions += 1;
        successExecutions += 1;
      } else {
        buckets[idx].failedExecutions += 1;
        failedExecutions += 1;
      }
      buckets[idx].totalExecutions += 1;
    }

    const totalExecutions = successExecutions + failedExecutions;
    const successRate =
      totalExecutions > 0 ? Math.round((successExecutions / totalExecutions) * 1000) / 10 : 0;

    return {
      totals: {
        successExecutions,
        failedExecutions,
        totalExecutions,
        successRate,
      },
      series: buckets,
    };
  },

  // ---------------- DISCORD BOT HOST SETTINGS ----------------
  async getBotHostSettings(): Promise<BotHostSettingsRecord> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.botHostSettings)
        .where(eq(schema.botHostSettings.id, 'default'))
        .limit(1);
      if (rows[0]) {
        return {
          ...rows[0],
          rebuilderConfig: mergeRebuilderConfig(createDefaultBotRebuilderConfig(), rows[0].rebuilderConfig),
        };
      }
      const initial: BotHostSettingsRecord = {
        id: 'default',
        envEncrypted: null,
        autoStart: true,
        rebuilderConfig: createDefaultBotRebuilderConfig(),
        updatedByAdminId: null,
        updatedAt: new Date(),
      };
      await db.insert(schema.botHostSettings).values(initial).onConflictDoNothing();
      return initial;
    }

    const state = getFortressLocal();
    const raw = state.botHostSettings;
    return {
      id: 'default',
      envEncrypted: raw?.envEncrypted ?? null,
      autoStart: raw ? Boolean(raw.autoStart) : true,
      rebuilderConfig: mergeRebuilderConfig(createDefaultBotRebuilderConfig(), raw?.rebuilderConfig),
      updatedByAdminId: raw?.updatedByAdminId ?? null,
      updatedAt: raw?.updatedAt ? new Date(raw.updatedAt) : new Date(),
    };
  },

  async updateBotHostSettings(
    patch: {
      rawEnvPlain?: string | null;
      autoStart?: boolean;
      rebuilderConfig?: Partial<BotHostRebuilderConfig>;
    },
    adminId: string
  ): Promise<BotHostSettingsRecord> {
    const current = await this.getBotHostSettings();
    const now = new Date();
    const nextEnvEncrypted =
      patch.rawEnvPlain === null
        ? null
        : typeof patch.rawEnvPlain === 'string'
          ? sealSecretText(patch.rawEnvPlain)
          : current.envEncrypted;
    const nextAutoStart =
      typeof patch.autoStart === 'boolean' ? patch.autoStart : current.autoStart;
    const nextRebuilderConfig: BotHostRebuilderConfig = mergeRebuilderConfig(
      current.rebuilderConfig,
      patch.rebuilderConfig
    );

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.botHostSettings)
        .values({
          id: 'default',
          envEncrypted: nextEnvEncrypted,
          autoStart: nextAutoStart,
          rebuilderConfig: nextRebuilderConfig,
          updatedByAdminId: adminId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.botHostSettings.id,
          set: {
            envEncrypted: nextEnvEncrypted,
            autoStart: nextAutoStart,
            rebuilderConfig: nextRebuilderConfig,
            updatedByAdminId: adminId,
            updatedAt: now,
          },
        });
      return this.getBotHostSettings();
    }

    const state = getFortressLocal();
    state.botHostSettings = {
      id: 'default',
      envEncrypted: nextEnvEncrypted,
      autoStart: nextAutoStart,
      rebuilderConfig: nextRebuilderConfig,
      updatedByAdminId: adminId,
      updatedAt: now.toISOString(),
    };
    saveFortressLocal(state);
    return {
      id: 'default',
      envEncrypted: nextEnvEncrypted,
      autoStart: nextAutoStart,
      rebuilderConfig: nextRebuilderConfig,
      updatedByAdminId: adminId,
      updatedAt: now,
    };
  },

  // ---------------- DISCORD SUPPORT / GAME REQUEST QUEUE ----------------
  async createDiscordRequest(input: {
    ticketCode?: string;
    category: DiscordRequestCategory;
    discordUserId: string;
    discordUsername: string;
    discordTag: string;
    discordAvatarUrl?: string | null;
    guildId: string;
    channelId: string;
    channelName?: string | null;
    subject: string;
    details: string;
    extraMeta?: Record<string, string>;
    createdAt?: Date;
  }): Promise<DiscordRequestRecord> {
    const now = input.createdAt && !Number.isNaN(input.createdAt.getTime()) ? input.createdAt : new Date();
    const id = crypto.randomUUID();
    const codeSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const ticketCode = input.ticketCode?.trim() || `NR-${codeSuffix}`;
    const initialMsg: DiscordRequestMessage = {
      id: crypto.randomUUID(),
      senderType: 'user',
      senderName: input.discordUsername || input.discordTag,
      senderId: input.discordUserId,
      content: input.details.trim(),
      deliveredVia: input.extraMeta?.source === 'discord_history_sync' ? 'discord_channel' : 'discord_modal',
      createdAt: now.toISOString(),
    };

    const record: DiscordRequestRecord = {
      id,
      ticketCode,
      category: input.category,
      status: 'open',
      discordUserId: input.discordUserId,
      discordUsername: input.discordUsername,
      discordTag: input.discordTag,
      discordAvatarUrl: input.discordAvatarUrl ?? null,
      guildId: input.guildId,
      channelId: input.channelId,
      channelName: input.channelName ?? null,
      subject: input.subject.trim().slice(0, 140),
      details: input.details.trim().slice(0, 2000),
      extraMeta: input.extraMeta ?? {},
      messages: [initialMsg],
      reviewedByAdminId: null,
      createdAt: now,
      updatedAt: now,
    };

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const inserted = await db
        .insert(schema.discordRequests)
        .values({
          id: record.id,
          ticketCode: record.ticketCode,
          category: record.category,
          status: record.status,
          discordUserId: record.discordUserId,
          discordUsername: record.discordUsername,
          discordTag: record.discordTag,
          discordAvatarUrl: record.discordAvatarUrl,
          guildId: record.guildId,
          channelId: record.channelId,
          channelName: record.channelName,
          subject: record.subject,
          details: record.details,
          extraMeta: record.extraMeta,
          messages: record.messages,
          reviewedByAdminId: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return {
        ...inserted[0],
        category: inserted[0].category as DiscordRequestCategory,
        status: inserted[0].status as DiscordRequestStatus,
      };
    }

    const state = getFortressLocal();
    if (!Array.isArray(state.discordRequests)) {
      state.discordRequests = [];
    }
    state.discordRequests.unshift({
      ...record,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    if (state.discordRequests.length > 500) {
      state.discordRequests = state.discordRequests.slice(0, 500);
    }
    saveFortressLocal(state);
    return record;
  },

  async listDiscordRequests(filters: {
    category?: string;
    status?: string;
    search?: string;
    limit?: number;
  } = {}): Promise<DiscordRequestRecord[]> {
    const limit = Math.min(500, Math.max(1, filters.limit ?? 200));
    const category = filters.category?.trim() || 'all';
    const status = filters.status?.trim() || 'all';
    const q = filters.search?.trim().toLowerCase() || '';

    const db = getDrizzleDb();
    let rows: DiscordRequestRecord[] = [];
    if (db) {
      await ensureFortressSeeded();
      const dbRows = await db
        .select()
        .from(schema.discordRequests)
        .orderBy(desc(schema.discordRequests.updatedAt))
        .limit(500);
      rows = dbRows.map((r) => ({
        ...r,
        category: r.category as DiscordRequestCategory,
        status: r.status as DiscordRequestStatus,
      }));
    } else {
      const state = getFortressLocal();
      rows = (state.discordRequests ?? [])
        .map((r) => ({
          ...r,
          category: r.category as DiscordRequestCategory,
          status: r.status as DiscordRequestStatus,
          createdAt: new Date(r.createdAt),
          updatedAt: new Date(r.updatedAt),
        }))
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    }

    return rows
      .filter((r) => {
        const catOk = category === 'all' || r.category === category;
        const stOk = status === 'all' || r.status === status;
        const qOk =
          !q ||
          r.ticketCode.toLowerCase().includes(q) ||
          r.discordUsername.toLowerCase().includes(q) ||
          r.discordTag.toLowerCase().includes(q) ||
          r.discordUserId.toLowerCase().includes(q) ||
          r.subject.toLowerCase().includes(q) ||
          r.details.toLowerCase().includes(q);
        return catOk && stOk && qOk;
      })
      .slice(0, limit);
  },

  async getDiscordRequestById(id: string): Promise<DiscordRequestRecord | null> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.discordRequests)
        .where(eq(schema.discordRequests.id, id))
        .limit(1);
      if (!rows[0]) return null;
      return {
        ...rows[0],
        category: rows[0].category as DiscordRequestCategory,
        status: rows[0].status as DiscordRequestStatus,
      };
    }
    const state = getFortressLocal();
    const match = (state.discordRequests ?? []).find((r) => r.id === id);
    return match
      ? {
          ...match,
          category: match.category as DiscordRequestCategory,
          status: match.status as DiscordRequestStatus,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async updateDiscordRequestStatus(
    id: string,
    status: DiscordRequestStatus,
    adminId: string
  ): Promise<DiscordRequestRecord | null> {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.discordRequests)
        .set({ status, reviewedByAdminId: adminId, updatedAt: now })
        .where(eq(schema.discordRequests.id, id))
        .returning();
      if (!updated[0]) return null;
      return {
        ...updated[0],
        category: updated[0].category as DiscordRequestCategory,
        status: updated[0].status as DiscordRequestStatus,
      };
    }
    const state = getFortressLocal();
    const match = (state.discordRequests ?? []).find((r) => r.id === id);
    if (!match) return null;
    match.status = status;
    match.reviewedByAdminId = adminId;
    match.updatedAt = now.toISOString();
    saveFortressLocal(state);
    return {
      ...match,
      category: match.category as DiscordRequestCategory,
      status: match.status as DiscordRequestStatus,
      createdAt: new Date(match.createdAt),
      updatedAt: now,
    };
  },

  async appendDiscordRequestMessage(
    id: string,
    message: Omit<DiscordRequestMessage, 'id' | 'createdAt'>,
    adminId: string,
    nextStatus?: DiscordRequestStatus
  ): Promise<DiscordRequestRecord | null> {
    const existing = await this.getDiscordRequestById(id);
    if (!existing) return null;

    const now = new Date();
    const entry: DiscordRequestMessage = {
      ...message,
      id: crypto.randomUUID(),
      createdAt: now.toISOString(),
    };
    const nextMessages = [...(existing.messages || []), entry];
    const resolvedStatus = nextStatus || existing.status;

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const updated = await db
        .update(schema.discordRequests)
        .set({
          messages: nextMessages,
          status: resolvedStatus,
          reviewedByAdminId: adminId,
          updatedAt: now,
        })
        .where(eq(schema.discordRequests.id, id))
        .returning();
      if (!updated[0]) return null;
      return {
        ...updated[0],
        category: updated[0].category as DiscordRequestCategory,
        status: updated[0].status as DiscordRequestStatus,
      };
    }

    const state = getFortressLocal();
    const match = (state.discordRequests ?? []).find((r) => r.id === id);
    if (!match) return null;
    match.messages = nextMessages;
    match.status = resolvedStatus;
    match.reviewedByAdminId = adminId;
    match.updatedAt = now.toISOString();
    saveFortressLocal(state);
    return {
      ...match,
      category: match.category as DiscordRequestCategory,
      status: match.status as DiscordRequestStatus,
      createdAt: new Date(match.createdAt),
      updatedAt: now,
    };
  },

  // ---------------- TELEGRAM BOT HOST SETTINGS ----------------
  async getTelegramBotSettings(): Promise<TelegramBotSettingsRecord> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.telegramBotSettings)
        .where(eq(schema.telegramBotSettings.id, 'default'))
        .limit(1);
      if (rows[0]) {
        return {
          ...rows[0],
          config: mergeTelegramConfig(createDefaultTelegramConfig(), rows[0].config),
        };
      }
      const initial: TelegramBotSettingsRecord = {
        id: 'default',
        envEncrypted: null,
        autoStart: true,
        config: createDefaultTelegramConfig(),
        updatedByAdminId: null,
        updatedAt: new Date(),
      };
      await db.insert(schema.telegramBotSettings).values(initial).onConflictDoNothing();
      return initial;
    }

    const state = getFortressLocal();
    const raw = state.telegramBotSettings;
    return {
      id: 'default',
      envEncrypted: raw?.envEncrypted ?? null,
      autoStart: raw ? Boolean(raw.autoStart) : true,
      config: mergeTelegramConfig(createDefaultTelegramConfig(), raw?.config),
      updatedByAdminId: raw?.updatedByAdminId ?? null,
      updatedAt: raw?.updatedAt ? new Date(raw.updatedAt) : new Date(),
    };
  },

  async updateTelegramBotSettings(
    patch: {
      rawEnvPlain?: string | null;
      autoStart?: boolean;
      config?: Partial<TelegramBotHostConfig>;
    },
    adminId: string
  ): Promise<TelegramBotSettingsRecord> {
    const current = await this.getTelegramBotSettings();
    const now = new Date();
    const nextEnvEncrypted =
      patch.rawEnvPlain === null
        ? null
        : typeof patch.rawEnvPlain === 'string'
          ? sealSecretText(patch.rawEnvPlain)
          : current.envEncrypted;
    const nextAutoStart =
      typeof patch.autoStart === 'boolean' ? patch.autoStart : current.autoStart;
    const nextConfig = mergeTelegramConfig(current.config, patch.config);

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.telegramBotSettings)
        .values({
          id: 'default',
          envEncrypted: nextEnvEncrypted,
          autoStart: nextAutoStart,
          config: nextConfig,
          updatedByAdminId: adminId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.telegramBotSettings.id,
          set: {
            envEncrypted: nextEnvEncrypted,
            autoStart: nextAutoStart,
            config: nextConfig,
            updatedByAdminId: adminId,
            updatedAt: now,
          },
        });
      return this.getTelegramBotSettings();
    }

    const state = getFortressLocal();
    state.telegramBotSettings = {
      id: 'default',
      envEncrypted: nextEnvEncrypted,
      autoStart: nextAutoStart,
      config: nextConfig,
      updatedByAdminId: adminId,
      updatedAt: now.toISOString(),
    };
    saveFortressLocal(state);
    return {
      id: 'default',
      envEncrypted: nextEnvEncrypted,
      autoStart: nextAutoStart,
      config: nextConfig,
      updatedByAdminId: adminId,
      updatedAt: now,
    };
  },

  // ---------------- TELEGRAM RUNTIME STATE SNAPSHOT (POSTGRES BACKUP) ----------------
  async getTelegramBotStateSnapshot(): Promise<Record<string, unknown>> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.telegramBotState)
        .where(eq(schema.telegramBotState.id, 'default'))
        .limit(1);
      return (rows[0]?.stateJson as Record<string, unknown>) || {};
    }
    const state = getFortressLocal();
    return (state.telegramBotState as Record<string, unknown>) || {};
  },

  async saveTelegramBotStateSnapshot(snapshot: Record<string, unknown>): Promise<void> {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.telegramBotState)
        .values({
          id: 'default',
          stateJson: snapshot,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.telegramBotState.id,
          set: {
            stateJson: snapshot,
            updatedAt: now,
          },
        });
      return;
    }
    const state = getFortressLocal();
    state.telegramBotState = snapshot;
    saveFortressLocal(state);
  },

  // ---------------- APPLICATION SETTINGS ----------------
  async getAppSettings(): Promise<AppSettingsRecord> {
    const defaults: AppSettingsRecord = {
      id: 'default',
      appName: 'Naero',
      websiteUrl: process.env['APP_URL']?.trim() || 'https://naero.cyou',
      maintenanceMode: false,
      maintenanceMessage: 'Naero is undergoing scheduled maintenance. Please check back shortly.',
      allowRegistrations: true,
      requireEmailVerification: true,
      sessionTtlHours: 720,
      apiRateLimitPerMin: 60,
      loaderDefaultEndpoint: 'https://naero.cyou/api/loader',
      updatedByAdminId: null,
      updatedAt: new Date(),
    };
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.appSettings)
        .where(eq(schema.appSettings.id, 'default'))
        .limit(1);
      if (rows[0]) {
        return { ...defaults, ...rows[0] };
      }
      return defaults;
    }
    const state = getFortressLocal();
    if (!state.appSettings) return defaults;
    return {
      ...defaults,
      ...state.appSettings,
      updatedAt: new Date(state.appSettings.updatedAt),
    };
  },

  async updateAppSettings(
    patch: Partial<{
      appName: string;
      websiteUrl: string;
      maintenanceMode: boolean;
      maintenanceMessage: string;
      allowRegistrations: boolean;
      requireEmailVerification: boolean;
      sessionTtlHours: number;
      apiRateLimitPerMin: number;
      loaderDefaultEndpoint: string;
    }>,
    adminId: string
  ): Promise<AppSettingsRecord> {
    const current = await this.getAppSettings();
    const now = new Date();
    const next: AppSettingsRecord = {
      ...current,
      appName:
        typeof patch.appName === 'string' && patch.appName.trim()
          ? patch.appName.trim().slice(0, 60)
          : current.appName,
      websiteUrl:
        typeof patch.websiteUrl === 'string' && patch.websiteUrl.trim()
          ? patch.websiteUrl.trim().replace(/\/+$/, '').slice(0, 240)
          : current.websiteUrl,
      maintenanceMode:
        typeof patch.maintenanceMode === 'boolean' ? patch.maintenanceMode : current.maintenanceMode,
      maintenanceMessage:
        typeof patch.maintenanceMessage === 'string' && patch.maintenanceMessage.trim()
          ? patch.maintenanceMessage.trim().slice(0, 500)
          : current.maintenanceMessage,
      allowRegistrations:
        typeof patch.allowRegistrations === 'boolean'
          ? patch.allowRegistrations
          : current.allowRegistrations,
      requireEmailVerification:
        typeof patch.requireEmailVerification === 'boolean'
          ? patch.requireEmailVerification
          : current.requireEmailVerification,
      sessionTtlHours:
        typeof patch.sessionTtlHours === 'number' && Number.isFinite(patch.sessionTtlHours)
          ? Math.min(24 * 365, Math.max(1, Math.round(patch.sessionTtlHours)))
          : current.sessionTtlHours,
      apiRateLimitPerMin:
        typeof patch.apiRateLimitPerMin === 'number' && Number.isFinite(patch.apiRateLimitPerMin)
          ? Math.min(5000, Math.max(10, Math.round(patch.apiRateLimitPerMin)))
          : current.apiRateLimitPerMin,
      loaderDefaultEndpoint:
        typeof patch.loaderDefaultEndpoint === 'string' && patch.loaderDefaultEndpoint.trim()
          ? patch.loaderDefaultEndpoint.trim().slice(0, 240)
          : current.loaderDefaultEndpoint,
      updatedByAdminId: adminId,
      updatedAt: now,
    };

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.appSettings)
        .values({
          ...next,
        })
        .onConflictDoUpdate({
          target: schema.appSettings.id,
          set: {
            appName: next.appName,
            websiteUrl: next.websiteUrl,
            maintenanceMode: next.maintenanceMode,
            maintenanceMessage: next.maintenanceMessage,
            allowRegistrations: next.allowRegistrations,
            requireEmailVerification: next.requireEmailVerification,
            sessionTtlHours: next.sessionTtlHours,
            apiRateLimitPerMin: next.apiRateLimitPerMin,
            loaderDefaultEndpoint: next.loaderDefaultEndpoint,
            updatedByAdminId: adminId,
            updatedAt: now,
          },
        });
      return this.getAppSettings();
    }

    const state = getFortressLocal();
    state.appSettings = { ...next, updatedAt: now.toISOString() };
    saveFortressLocal(state);
    return next;
  },

  // ---------------- CENTRALIZED INTEGRATION SECRETS VAULT ----------------
  async listIntegrationSecrets(integrationFilter?: string): Promise<IntegrationSecretSummary[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = integrationFilter
        ? await db
            .select()
            .from(schema.integrationSecrets)
            .where(eq(schema.integrationSecrets.integration, integrationFilter.trim().toLowerCase()))
            .orderBy(schema.integrationSecrets.integration, schema.integrationSecrets.keyName)
        : await db
            .select()
            .from(schema.integrationSecrets)
            .orderBy(schema.integrationSecrets.integration, schema.integrationSecrets.keyName);
      return rows.map((r) => ({
        id: r.id,
        integration: r.integration,
        keyName: r.keyName,
        label: r.label,
        category: r.category,
        maskedPreview: r.isSecret ? r.maskedPreview : unsealSecretText(r.encryptedValue) || r.maskedPreview,
        isSecret: r.isSecret,
        configured: Boolean(r.encryptedValue),
        metadata: r.metadataJson || {},
        updatedByAdminId: r.updatedByAdminId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
    }

    const state = getFortressLocal();
    const list = state.integrationSecrets ?? [];
    const normalizedFilter = integrationFilter?.trim().toLowerCase();
    return list
      .filter((r) => !normalizedFilter || r.integration === normalizedFilter)
      .map((r) => ({
        id: r.id,
        integration: r.integration,
        keyName: r.keyName,
        label: r.label,
        category: r.category,
        maskedPreview: r.isSecret ? r.maskedPreview : unsealSecretText(r.encryptedValue) || r.maskedPreview,
        isSecret: r.isSecret,
        configured: Boolean(r.encryptedValue),
        metadata: r.metadataJson || {},
        updatedByAdminId: r.updatedByAdminId,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      }))
      .sort((a, b) =>
        a.integration === b.integration
          ? a.keyName.localeCompare(b.keyName)
          : a.integration.localeCompare(b.integration)
      );
  },

  async getUnsealedIntegrationSecret(integration: string, keyName: string): Promise<string | null> {
    const cleanIntegration = integration.trim().toLowerCase();
    const cleanKey = keyName.trim().toUpperCase();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.integrationSecrets)
        .where(
          and(
            eq(schema.integrationSecrets.integration, cleanIntegration),
            eq(schema.integrationSecrets.keyName, cleanKey)
          )
        )
        .limit(1);
      if (!rows[0]) return null;
      return unsealSecretText(rows[0].encryptedValue);
    }

    const state = getFortressLocal();
    const match = (state.integrationSecrets ?? []).find(
      (r) => r.integration === cleanIntegration && r.keyName === cleanKey
    );
    return match ? unsealSecretText(match.encryptedValue) : null;
  },

  async upsertIntegrationSecret(input: {
    integration: string;
    keyName: string;
    label?: string;
    category?: string;
    valuePlain: string;
    isSecret?: boolean;
    metadata?: Record<string, unknown>;
    updatedByAdminId?: string | null;
  }): Promise<IntegrationSecretSummary | null> {
    const cleanIntegration = input.integration.trim().toLowerCase();
    const cleanKey = input.keyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const trimmedVal = input.valuePlain.trim();
    if (!cleanIntegration || !cleanKey || isMaskedOrPlaceholderSecret(trimmedVal)) {
      return null;
    }

    const isSecret = input.isSecret ?? true;
    const encryptedValue = sealSecretText(trimmedVal);
    const maskedPreview = isSecret ? maskSecretPreview(trimmedVal) : trimmedVal;
    const label = input.label?.trim() || cleanKey;
    const category = input.category?.trim() || 'credential';
    const metadataJson = input.metadata ?? {};
    const now = new Date();
    const id = crypto.randomUUID();

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .insert(schema.integrationSecrets)
        .values({
          id,
          integration: cleanIntegration,
          keyName: cleanKey,
          label,
          category,
          encryptedValue,
          maskedPreview,
          isSecret,
          metadataJson,
          updatedByAdminId: input.updatedByAdminId ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.integrationSecrets.integration, schema.integrationSecrets.keyName],
          set: {
            label,
            category,
            encryptedValue,
            maskedPreview,
            isSecret,
            metadataJson,
            updatedByAdminId: input.updatedByAdminId ?? null,
            updatedAt: now,
          },
        })
        .returning();
      const saved = rows[0];
      return {
        id: saved.id,
        integration: saved.integration,
        keyName: saved.keyName,
        label: saved.label,
        category: saved.category,
        maskedPreview: saved.isSecret ? saved.maskedPreview : trimmedVal,
        isSecret: saved.isSecret,
        configured: true,
        metadata: saved.metadataJson || {},
        updatedByAdminId: saved.updatedByAdminId,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
      };
    }

    const state = getFortressLocal();
    if (!Array.isArray(state.integrationSecrets)) {
      state.integrationSecrets = [];
    }
    const existing = state.integrationSecrets.find(
      (r) => r.integration === cleanIntegration && r.keyName === cleanKey
    );
    if (existing) {
      existing.label = label;
      existing.category = category;
      existing.encryptedValue = encryptedValue;
      existing.maskedPreview = maskedPreview;
      existing.isSecret = isSecret;
      existing.metadataJson = metadataJson;
      existing.updatedByAdminId = input.updatedByAdminId ?? null;
      existing.updatedAt = now.toISOString();
      saveFortressLocal(state);
      return {
        id: existing.id,
        integration: existing.integration,
        keyName: existing.keyName,
        label: existing.label,
        category: existing.category,
        maskedPreview: isSecret ? maskedPreview : trimmedVal,
        isSecret: existing.isSecret,
        configured: true,
        metadata: existing.metadataJson,
        updatedByAdminId: existing.updatedByAdminId,
        createdAt: new Date(existing.createdAt),
        updatedAt: now,
      };
    }

    const row = {
      id,
      integration: cleanIntegration,
      keyName: cleanKey,
      label,
      category,
      encryptedValue,
      maskedPreview,
      isSecret,
      metadataJson,
      updatedByAdminId: input.updatedByAdminId ?? null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    state.integrationSecrets.push(row);
    saveFortressLocal(state);
    return {
      id,
      integration: cleanIntegration,
      keyName: cleanKey,
      label,
      category,
      maskedPreview: isSecret ? maskedPreview : trimmedVal,
      isSecret,
      configured: true,
      metadata: metadataJson,
      updatedByAdminId: input.updatedByAdminId ?? null,
      createdAt: now,
      updatedAt: now,
    };
  },

  async deleteIntegrationSecretById(id: string): Promise<boolean> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const deleted = await db
        .delete(schema.integrationSecrets)
        .where(eq(schema.integrationSecrets.id, id))
        .returning({ id: schema.integrationSecrets.id });
      return deleted.length > 0;
    }
    const state = getFortressLocal();
    const list = state.integrationSecrets ?? [];
    const before = list.length;
    state.integrationSecrets = list.filter((r) => r.id !== id);
    if (state.integrationSecrets.length !== before) {
      saveFortressLocal(state);
      return true;
    }
    return false;
  },

  async deleteIntegrationSecretByKey(integration: string, keyName: string): Promise<boolean> {
    const cleanIntegration = integration.trim().toLowerCase();
    const cleanKey = keyName.trim().toUpperCase();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const deleted = await db
        .delete(schema.integrationSecrets)
        .where(
          and(
            eq(schema.integrationSecrets.integration, cleanIntegration),
            eq(schema.integrationSecrets.keyName, cleanKey)
          )
        )
        .returning({ id: schema.integrationSecrets.id });
      return deleted.length > 0;
    }
    const state = getFortressLocal();
    const list = state.integrationSecrets ?? [];
    const before = list.length;
    state.integrationSecrets = list.filter(
      (r) => !(r.integration === cleanIntegration && r.keyName === cleanKey)
    );
    if (state.integrationSecrets.length !== before) {
      saveFortressLocal(state);
      return true;
    }
    return false;
  },

  // ---------------- INTEGRATION CONNECTION STATUS ----------------
  async listIntegrationStatuses(): Promise<IntegrationStatusRecord[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db.select().from(schema.integrationStatuses);
      return rows.map((r) => ({
        provider: r.provider,
        configured: r.configured,
        connected: r.connected,
        statusMessage: r.statusMessage,
        latencyMs: r.latencyMs,
        lastCheckedAt: r.lastCheckedAt,
        details: r.detailsJson || {},
        updatedAt: r.updatedAt,
      }));
    }
    const state = getFortressLocal();
    return (state.integrationStatuses ?? []).map((r) => ({
      provider: r.provider,
      configured: r.configured,
      connected: r.connected,
      statusMessage: r.statusMessage,
      latencyMs: r.latencyMs,
      lastCheckedAt: r.lastCheckedAt ? new Date(r.lastCheckedAt) : null,
      details: r.detailsJson || {},
      updatedAt: new Date(r.updatedAt),
    }));
  },

  async recordIntegrationStatus(
    provider: string,
    patch: {
      configured: boolean;
      connected: boolean;
      statusMessage: string;
      latencyMs?: number | null;
      details?: Record<string, unknown>;
    }
  ): Promise<IntegrationStatusRecord> {
    const cleanProvider = provider.trim().toLowerCase();
    const now = new Date();
    const record = {
      provider: cleanProvider,
      configured: patch.configured,
      connected: patch.connected,
      statusMessage: patch.statusMessage.slice(0, 300),
      latencyMs: typeof patch.latencyMs === 'number' ? patch.latencyMs : null,
      lastCheckedAt: now,
      detailsJson: patch.details ?? {},
      updatedAt: now,
    };
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.integrationStatuses)
        .values(record)
        .onConflictDoUpdate({
          target: schema.integrationStatuses.provider,
          set: {
            configured: record.configured,
            connected: record.connected,
            statusMessage: record.statusMessage,
            latencyMs: record.latencyMs,
            lastCheckedAt: record.lastCheckedAt,
            detailsJson: record.detailsJson,
            updatedAt: now,
          },
        });
    } else {
      const state = getFortressLocal();
      if (!Array.isArray(state.integrationStatuses)) {
        state.integrationStatuses = [];
      }
      const existing = state.integrationStatuses.find((r) => r.provider === cleanProvider);
      if (existing) {
        Object.assign(existing, {
          ...record,
          lastCheckedAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      } else {
        state.integrationStatuses.push({
          ...record,
          lastCheckedAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
      saveFortressLocal(state);
    }
    return {
      provider: cleanProvider,
      configured: record.configured,
      connected: record.connected,
      statusMessage: record.statusMessage,
      latencyMs: record.latencyMs,
      lastCheckedAt: now,
      details: record.detailsJson,
      updatedAt: now,
    };
  },

  // ---------------- BACKUP & RESTORE (SANITIZED SNAPSHOT) ----------------
  async exportConfigurationBackup(): Promise<{
    schemaVersion: number;
    exportedAt: string;
    appSettings: AppSettingsRecord;
    accessPlans: AccessPlanRecord[];
    loaderSettings: LoaderSettingsRecord;
    loaderVersions: Array<{
      id: string;
      version: string;
      code: string;
      notes: string | null;
      status: string;
      checksum: string;
      authorLabel: string;
      publishedAt: string | null;
      createdAt: string;
    }>;
    lootlabsConfig: {
      enabled: boolean;
      antiBypassEnabled: boolean;
      dynamicLinkEnabled: boolean;
      dynamicTierId: number;
      dynamicTaskCount: number;
      dynamicTheme: number;
      dynamicThumbnail: string | null;
      publicVerificationUrl: string;
      returnUrl: string;
      postbackUrl: string;
      claimUrl: string;
      loaderUrl: string;
      sessionTtlMinutes: number;
      allowedRedirectDomains: string[];
      checkpointLinks: CheckpointLinkConfig[];
    };
    discordConfig: {
      autoStart: boolean;
      rebuilderConfig: BotHostRebuilderConfig;
    };
    telegramConfig: {
      autoStart: boolean;
      config: TelegramBotHostConfig;
    };
    vaultMetadata: IntegrationSecretSummary[];
  }> {
    const [appCfg, plans, loaderCfg, loaders, ll, botHost, tgHost, secrets] = await Promise.all([
      this.getAppSettings(),
      this.listAccessPlans(),
      this.getLoaderSettings(),
      this.listLoaderVersions(),
      this.getLootlabsSettings(),
      this.getBotHostSettings(),
      this.getTelegramBotSettings(),
      this.listIntegrationSecrets(),
    ]);

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appSettings: appCfg,
      accessPlans: plans,
      loaderSettings: loaderCfg,
      loaderVersions: loaders.map((v) => ({
        id: v.id,
        version: v.version,
        code: v.code,
        notes: v.notes,
        status: v.status,
        checksum: v.checksum,
        authorLabel: v.authorLabel,
        publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
        createdAt: v.createdAt.toISOString(),
      })),
      lootlabsConfig: {
        enabled: ll.enabled,
        antiBypassEnabled: ll.antiBypassEnabled,
        dynamicLinkEnabled: ll.dynamicLinkEnabled,
        dynamicTierId: ll.dynamicTierId,
        dynamicTaskCount: ll.dynamicTaskCount,
        dynamicTheme: ll.dynamicTheme,
        dynamicThumbnail: ll.dynamicThumbnail,
        publicVerificationUrl: ll.publicVerificationUrl,
        returnUrl: ll.returnUrl,
        postbackUrl: ll.postbackUrl,
        claimUrl: ll.claimUrl,
        loaderUrl: ll.loaderUrl,
        sessionTtlMinutes: ll.sessionTtlMinutes,
        allowedRedirectDomains: ll.allowedRedirectDomains,
        checkpointLinks: ll.checkpointLinks,
      },
      discordConfig: {
        autoStart: botHost.autoStart,
        rebuilderConfig: botHost.rebuilderConfig,
      },
      telegramConfig: {
        autoStart: tgHost.autoStart,
        config: tgHost.config,
      },
      vaultMetadata: secrets,
    };
  },

  async restoreConfigurationBackup(
    bundle: Record<string, unknown>,
    adminId: string
  ): Promise<{ restoredSections: string[] }> {
    const restoredSections: string[] = [];

    if (bundle.appSettings && typeof bundle.appSettings === 'object') {
      const s = bundle.appSettings as Record<string, unknown>;
      await this.updateAppSettings(
        {
          ...(typeof s.appName === 'string' ? { appName: s.appName } : {}),
          ...(typeof s.websiteUrl === 'string' ? { websiteUrl: s.websiteUrl } : {}),
          ...(typeof s.maintenanceMode === 'boolean' ? { maintenanceMode: s.maintenanceMode } : {}),
          ...(typeof s.maintenanceMessage === 'string'
            ? { maintenanceMessage: s.maintenanceMessage }
            : {}),
          ...(typeof s.allowRegistrations === 'boolean'
            ? { allowRegistrations: s.allowRegistrations }
            : {}),
          ...(typeof s.requireEmailVerification === 'boolean'
            ? { requireEmailVerification: s.requireEmailVerification }
            : {}),
          ...(typeof s.sessionTtlHours === 'number' ? { sessionTtlHours: s.sessionTtlHours } : {}),
          ...(typeof s.apiRateLimitPerMin === 'number'
            ? { apiRateLimitPerMin: s.apiRateLimitPerMin }
            : {}),
          ...(typeof s.loaderDefaultEndpoint === 'string'
            ? { loaderDefaultEndpoint: s.loaderDefaultEndpoint }
            : {}),
        },
        adminId
      );
      restoredSections.push('appSettings');
    }

    if (bundle.loaderSettings && typeof bundle.loaderSettings === 'object') {
      const ls = bundle.loaderSettings as Record<string, unknown>;
      await this.updateLoaderSettings(
        {
          ...(typeof ls.publicEndpoint === 'string' && ls.publicEndpoint.trim()
            ? { publicEndpoint: ls.publicEndpoint.trim() }
            : {}),
          ...(typeof ls.requireValidKey === 'boolean' ? { requireValidKey: ls.requireValidKey } : {}),
          ...(typeof ls.autoObfuscate === 'boolean' ? { autoObfuscate: ls.autoObfuscate } : {}),
          ...(typeof ls.minLoaderVersion === 'string' && ls.minLoaderVersion.trim()
            ? { minLoaderVersion: ls.minLoaderVersion.trim() }
            : {}),
          ...(typeof ls.contentType === 'string' && ls.contentType.trim()
            ? { contentType: ls.contentType.trim() }
            : {}),
        },
        adminId
      );
      restoredSections.push('loaderSettings');
    }

    if (bundle.lootlabsConfig && typeof bundle.lootlabsConfig === 'object') {
      const ll = bundle.lootlabsConfig as Record<string, unknown>;
      await this.updateLootlabsSettings({
        ...(typeof ll.enabled === 'boolean' ? { enabled: ll.enabled } : {}),
        ...(typeof ll.antiBypassEnabled === 'boolean'
          ? { antiBypassEnabled: ll.antiBypassEnabled }
          : {}),
        ...(typeof ll.dynamicLinkEnabled === 'boolean'
          ? { dynamicLinkEnabled: ll.dynamicLinkEnabled }
          : {}),
        ...(typeof ll.dynamicTierId === 'number' ? { dynamicTierId: ll.dynamicTierId } : {}),
        ...(typeof ll.dynamicTaskCount === 'number' ? { dynamicTaskCount: ll.dynamicTaskCount } : {}),
        ...(typeof ll.dynamicTheme === 'number' ? { dynamicTheme: ll.dynamicTheme } : {}),
        ...(typeof ll.dynamicThumbnail === 'string' || ll.dynamicThumbnail === null
          ? { dynamicThumbnail: ll.dynamicThumbnail }
          : {}),
        ...(typeof ll.publicVerificationUrl === 'string'
          ? { publicVerificationUrl: ll.publicVerificationUrl }
          : {}),
        ...(typeof ll.returnUrl === 'string' ? { returnUrl: ll.returnUrl } : {}),
        ...(typeof ll.postbackUrl === 'string' ? { postbackUrl: ll.postbackUrl } : {}),
        ...(typeof ll.claimUrl === 'string' ? { claimUrl: ll.claimUrl } : {}),
        ...(typeof ll.loaderUrl === 'string' ? { loaderUrl: ll.loaderUrl } : {}),
        ...(typeof ll.sessionTtlMinutes === 'number'
          ? { sessionTtlMinutes: ll.sessionTtlMinutes }
          : {}),
        ...(Array.isArray(ll.allowedRedirectDomains)
          ? { allowedRedirectDomains: ll.allowedRedirectDomains.map(String) }
          : {}),
        ...(Array.isArray(ll.checkpointLinks)
          ? { checkpointLinks: ll.checkpointLinks as CheckpointLinkConfig[] }
          : {}),
        updatedByAdminId: adminId,
      });
      restoredSections.push('lootlabsConfig');
    }

    if (bundle.discordConfig && typeof bundle.discordConfig === 'object') {
      const dc = bundle.discordConfig as Record<string, unknown>;
      await this.updateBotHostSettings(
        {
          ...(typeof dc.autoStart === 'boolean' ? { autoStart: dc.autoStart } : {}),
          ...(dc.rebuilderConfig && typeof dc.rebuilderConfig === 'object'
            ? { rebuilderConfig: dc.rebuilderConfig as Partial<BotHostRebuilderConfig> }
            : {}),
        },
        adminId
      );
      restoredSections.push('discordConfig');
    }

    if (bundle.telegramConfig && typeof bundle.telegramConfig === 'object') {
      const tc = bundle.telegramConfig as Record<string, unknown>;
      await this.updateTelegramBotSettings(
        {
          ...(typeof tc.autoStart === 'boolean' ? { autoStart: tc.autoStart } : {}),
          ...(tc.config && typeof tc.config === 'object'
            ? { config: tc.config as Partial<TelegramBotHostConfig> }
            : {}),
        },
        adminId
      );
      restoredSections.push('telegramConfig');
    }

    if (Array.isArray(bundle.loaderVersions) && bundle.loaderVersions.length > 0) {
      const existing = await this.listLoaderVersions();
      const existingChecksums = new Set(existing.map((v) => `${v.version}:${v.checksum}`));
      let importedCount = 0;
      for (const item of bundle.loaderVersions) {
        if (!item || typeof item !== 'object') continue;
        const lv = item as Record<string, unknown>;
        const code = typeof lv.code === 'string' ? lv.code : '';
        const version = typeof lv.version === 'string' ? lv.version : 'restored';
        if (!code.trim()) continue;
        const checksum = computeChecksum(code);
        if (existingChecksums.has(`${version}:${checksum}`)) continue;
        const draft = await this.saveLoaderDraft({
          version: `${version}-restored`,
          code,
          notes:
            typeof lv.notes === 'string' && lv.notes.trim()
              ? lv.notes.trim()
              : 'Restored from backup snapshot',
          authorId: adminId,
          authorLabel: 'Backup Restore',
        });
        importedCount += 1;
        if (lv.status === 'published' && importedCount === 1) {
          await this.publishLoaderVersion(draft.id, adminId);
        }
      }
      if (importedCount > 0) {
        restoredSections.push('loaderVersions');
      }
    }

    return { restoredSections };
  },

  // ---------------- SUPPORT EMAILS & RESEND INBOX ----------------
  async getSupportEmailConfig(): Promise<{
    hasDedicatedApiKey: boolean;
    hasEnvFallbackKey: boolean;
    configured: boolean;
    apiKeyPreview: string | null;
    fromEmail: string;
    fromName: string;
    replyTo: string;
  }> {
    const [dedicatedKey, fromEmail, fromName, replyTo, secrets] = await Promise.all([
      this.getUnsealedIntegrationSecret('resend', 'SUPPORT_RESEND_API_KEY'),
      this.getUnsealedIntegrationSecret('resend', 'SUPPORT_FROM_EMAIL'),
      this.getUnsealedIntegrationSecret('resend', 'SUPPORT_FROM_NAME'),
      this.getUnsealedIntegrationSecret('resend', 'SUPPORT_REPLY_TO'),
      this.listIntegrationSecrets('resend'),
    ]);
    const keyMeta = secrets.find((s) => s.keyName === 'SUPPORT_RESEND_API_KEY');
    const envFallback = Boolean(process.env['RESEND_API_KEY']?.trim());
    const envFromRaw = process.env['EMAIL_FROM']?.trim() || '';
    const envEmailMatch = envFromRaw.match(/<([^>]+)>/);
    const defaultFromEmail = envEmailMatch ? envEmailMatch[1].trim() : envFromRaw || 'support@naero.cyou';

    return {
      hasDedicatedApiKey: Boolean(dedicatedKey),
      hasEnvFallbackKey: envFallback,
      configured: Boolean(dedicatedKey || envFallback),
      apiKeyPreview: keyMeta?.maskedPreview || null,
      fromEmail: fromEmail?.trim() || defaultFromEmail,
      fromName: fromName?.trim() || 'Naero Support',
      replyTo: replyTo?.trim() || '',
    };
  },

  async saveSupportEmailConfig(
    input: {
      apiKey?: string;
      fromEmail?: string;
      fromName?: string;
      replyTo?: string;
    },
    adminId: string
  ) {
    if (typeof input.apiKey === 'string' && input.apiKey.trim() && !isMaskedOrPlaceholderSecret(input.apiKey)) {
      await this.upsertIntegrationSecret({
        integration: 'resend',
        keyName: 'SUPPORT_RESEND_API_KEY',
        label: 'Support Inbox Resend API Key',
        category: 'token',
        valuePlain: input.apiKey.trim(),
        isSecret: true,
        updatedByAdminId: adminId,
      });
    }
    if (typeof input.fromEmail === 'string' && input.fromEmail.trim()) {
      await this.upsertIntegrationSecret({
        integration: 'resend',
        keyName: 'SUPPORT_FROM_EMAIL',
        label: 'Support From Email',
        category: 'config',
        valuePlain: input.fromEmail.trim().toLowerCase(),
        isSecret: false,
        updatedByAdminId: adminId,
      });
    }
    if (typeof input.fromName === 'string' && input.fromName.trim()) {
      await this.upsertIntegrationSecret({
        integration: 'resend',
        keyName: 'SUPPORT_FROM_NAME',
        label: 'Support Sender Name',
        category: 'config',
        valuePlain: input.fromName.trim().slice(0, 80),
        isSecret: false,
        updatedByAdminId: adminId,
      });
    }
    if (typeof input.replyTo === 'string') {
      const cleanReply = input.replyTo.trim().toLowerCase();
      if (cleanReply) {
        await this.upsertIntegrationSecret({
          integration: 'resend',
          keyName: 'SUPPORT_REPLY_TO',
          label: 'Support Reply-To Email',
          category: 'config',
          valuePlain: cleanReply,
          isSecret: false,
          updatedByAdminId: adminId,
        });
      } else {
        const secrets = await this.listIntegrationSecrets('resend');
        const existing = secrets.find((s) => s.keyName === 'SUPPORT_REPLY_TO');
        if (existing) {
          await this.deleteIntegrationSecretById(existing.id);
        }
      }
    }
    return this.getSupportEmailConfig();
  },

  async recordSupportEmail(input: {
    recipientUserId: string | null;
    recipientEmail: string;
    recipientUsername: string | null;
    fromEmail: string;
    replyToEmail: string | null;
    category: string;
    subject: string;
    summary: string;
    messageLabel: string;
    messageBody: string;
    noteLabel: string | null;
    noteBody: string | null;
    provider: 'resend' | 'preview';
    status: 'sent' | 'failed' | 'preview';
    providerMessageId: string | null;
    errorMessage: string | null;
    sentByAdminId: string | null;
    sentByLabel: string;
  }) {
    const id = crypto.randomUUID();
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const inserted = await db
        .insert(schema.supportEmails)
        .values({
          id,
          recipientUserId: input.recipientUserId,
          recipientEmail: input.recipientEmail.trim().toLowerCase(),
          recipientUsername: input.recipientUsername,
          fromEmail: input.fromEmail,
          replyToEmail: input.replyToEmail,
          category: input.category,
          subject: input.subject,
          summary: input.summary,
          messageLabel: input.messageLabel,
          messageBody: input.messageBody,
          noteLabel: input.noteLabel,
          noteBody: input.noteBody,
          provider: input.provider,
          status: input.status,
          providerMessageId: input.providerMessageId,
          errorMessage: input.errorMessage,
          sentByAdminId: input.sentByAdminId,
          sentByLabel: input.sentByLabel,
          createdAt: now,
        })
        .returning();
      return inserted[0];
    }

    const state = getFortressLocal();
    if (!Array.isArray(state.supportEmails)) {
      state.supportEmails = [];
    }
    const row = {
      id,
      ...input,
      recipientEmail: input.recipientEmail.trim().toLowerCase(),
      createdAt: now.toISOString(),
    };
    state.supportEmails.unshift(row);
    state.supportEmails = state.supportEmails.slice(0, 250);
    saveFortressLocal(state);
    return { ...row, createdAt: now };
  },

  async listSupportEmails(limit = 50) {
    const capped = Math.min(200, Math.max(1, limit));
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      return await db
        .select()
        .from(schema.supportEmails)
        .orderBy(desc(schema.supportEmails.createdAt))
        .limit(capped);
    }
    const state = getFortressLocal();
    return (state.supportEmails ?? []).slice(0, capped).map((r) => ({
      ...r,
      createdAt: new Date(r.createdAt),
    }));
  },

  // ---------------- BOT KEY LINKS (DISCORD & TELEGRAM) ----------------
  async getBotKeyLinkByOwner(ownerKey: string): Promise<BotKeyLinkRecord | null> {
    const clean = ownerKey.trim();
    if (!clean) return null;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.botKeyLinks)
        .where(eq(schema.botKeyLinks.ownerKey, clean))
        .limit(1);
      const r = rows[0];
      if (!r) return null;
      return {
        ...r,
        platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      };
    }
    const state = getFortressLocal();
    const r = (state.botKeyLinks ?? []).find((item) => item.ownerKey === clean);
    if (!r) return null;
    return {
      ...r,
      platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      expiresAt: new Date(r.expiresAt),
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  },

  async getBotKeyLinkBySessionId(sessionId: string): Promise<BotKeyLinkRecord | null> {
    const clean = sessionId.trim();
    if (!clean) return null;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.botKeyLinks)
        .where(eq(schema.botKeyLinks.sessionId, clean))
        .limit(1);
      const r = rows[0];
      if (!r) return null;
      return {
        ...r,
        platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      };
    }
    const state = getFortressLocal();
    const r = (state.botKeyLinks ?? []).find((item) => item.sessionId === clean);
    if (!r) return null;
    return {
      ...r,
      platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      expiresAt: new Date(r.expiresAt),
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  },

  async getBotKeyLinkByHandoffToken(rawHandoffToken: string): Promise<BotKeyLinkRecord | null> {
    const clean = rawHandoffToken.trim();
    if (!clean) return null;
    const hash = hmacTokenHash(clean);
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.botKeyLinks)
        .where(eq(schema.botKeyLinks.handoffTokenHash, hash))
        .limit(1);
      const r = rows[0];
      if (!r) return null;
      return {
        ...r,
        platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      };
    }
    const state = getFortressLocal();
    const r = (state.botKeyLinks ?? []).find((item) => item.handoffTokenHash === hash);
    if (!r) return null;
    return {
      ...r,
      platform: r.platform === 'telegram' ? 'telegram' : 'discord',
      expiresAt: new Date(r.expiresAt),
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  },

  async upsertBotKeyLink(input: {
    ownerKey: string;
    platform: 'discord' | 'telegram';
    platformUserId: string;
    userTag: string | null;
    sessionId: string;
    sealedSessionToken: string;
    handoffTokenHash: string;
    planId: string;
    planName: string;
    durationHours: number;
    activeUrl: string;
    isDynamicLootlabs: boolean;
    expiresAt: Date;
  }): Promise<BotKeyLinkRecord> {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.botKeyLinks)
        .values({
          ...input,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.botKeyLinks.ownerKey,
          set: {
            platform: input.platform,
            platformUserId: input.platformUserId,
            userTag: input.userTag,
            sessionId: input.sessionId,
            sealedSessionToken: input.sealedSessionToken,
            handoffTokenHash: input.handoffTokenHash,
            planId: input.planId,
            planName: input.planName,
            durationHours: input.durationHours,
            activeUrl: input.activeUrl,
            isDynamicLootlabs: input.isDynamicLootlabs,
            expiresAt: input.expiresAt,
            updatedAt: now,
          },
        });
      return { ...input, createdAt: now, updatedAt: now };
    }
    const state = getFortressLocal();
    if (!Array.isArray(state.botKeyLinks)) {
      state.botKeyLinks = [];
    }
    const idx = state.botKeyLinks.findIndex((item) => item.ownerKey === input.ownerKey);
    const createdAtIso = idx >= 0 ? state.botKeyLinks[idx].createdAt : now.toISOString();
    const serialized = {
      ...input,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: createdAtIso,
      updatedAt: now.toISOString(),
    };
    if (idx >= 0) {
      state.botKeyLinks[idx] = serialized;
    } else {
      state.botKeyLinks.push(serialized);
    }
    saveFortressLocal(state);
    return {
      ...input,
      createdAt: new Date(createdAtIso),
      updatedAt: now,
    };
  },

  async deleteBotKeyLink(ownerKey: string): Promise<void> {
    const clean = ownerKey.trim();
    if (!clean) return;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db.delete(schema.botKeyLinks).where(eq(schema.botKeyLinks.ownerKey, clean));
      return;
    }
    const state = getFortressLocal();
    if (!Array.isArray(state.botKeyLinks)) return;
    state.botKeyLinks = state.botKeyLinks.filter((item) => item.ownerKey !== clean);
    saveFortressLocal(state);
  },

  async findLatestActiveKeyForBotOwner(ownerKey: string): Promise<{
    key: string;
    keyPreview: string;
    tier: string;
    status: string;
    expiresAt: Date;
    createdAt: Date;
  } | null> {
    const clean = ownerKey.trim();
    if (!clean) return null;
    const now = Date.now();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select({
          keyId: schema.accessKeys.id,
          keyPreview: schema.accessKeys.keyPreview,
          tier: schema.accessKeys.tier,
          status: schema.accessKeys.status,
          expiresAt: schema.accessKeys.expiresAt,
          createdAt: schema.accessKeys.createdAt,
          maxUses: schema.accessKeys.maxUses,
          usageCount: schema.accessKeys.usageCount,
          sealedKey: schema.keyClaims.sealedKey,
        })
        .from(schema.accessKeys)
        .leftJoin(schema.keyClaims, eq(schema.keyClaims.keyId, schema.accessKeys.id))
        .where(eq(schema.accessKeys.guestId, clean))
        .orderBy(desc(schema.accessKeys.createdAt))
        .limit(10);

      for (const r of rows) {
        const eff = resolveEffectiveKeyStatus({
          status: r.status,
          expiresAt: r.expiresAt,
          maxUses: r.maxUses,
          usageCount: r.usageCount,
        });
        if (eff === 'active' || eff === 'redeemed') {
          const rawKey = r.sealedKey ? unsealSecretText(r.sealedKey) : null;
          return {
            key: rawKey ?? r.keyPreview,
            keyPreview: r.keyPreview,
            tier: r.tier,
            status: eff,
            expiresAt: r.expiresAt,
            createdAt: r.createdAt,
          };
        }
      }
      return null;
    }
    const state = getFortressLocal();
    const matches = state.accessKeys
      .filter((k) => k.guestId === clean)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    for (const k of matches) {
      const expiresAt = new Date(k.expiresAt);
      if (expiresAt.getTime() <= now) continue;
      if (k.status === 'revoked' || k.status === 'suspended') continue;
      const claim = state.keyClaims.find((c) => c.keyId === k.id);
      const rawKey = claim?.sealedKey ? unsealSecretText(claim.sealedKey) : null;
      return {
        key: rawKey ?? k.keyPreview,
        keyPreview: k.keyPreview,
        tier: k.tier,
        status: k.status,
        expiresAt,
        createdAt: new Date(k.createdAt),
      };
    }
    return null;
  },

  async listAllKeysForBotOwner(ownerKey: string): Promise<
    Array<{
      key: string;
      keyPreview: string;
      tier: string;
      status: string;
      expiresAt: Date;
      createdAt: Date;
    }>
  > {
    const clean = ownerKey.trim();
    if (!clean) return [];
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select({
          keyPreview: schema.accessKeys.keyPreview,
          tier: schema.accessKeys.tier,
          status: schema.accessKeys.status,
          expiresAt: schema.accessKeys.expiresAt,
          createdAt: schema.accessKeys.createdAt,
          maxUses: schema.accessKeys.maxUses,
          usageCount: schema.accessKeys.usageCount,
          sealedKey: schema.keyClaims.sealedKey,
        })
        .from(schema.accessKeys)
        .leftJoin(schema.keyClaims, eq(schema.keyClaims.keyId, schema.accessKeys.id))
        .where(eq(schema.accessKeys.guestId, clean))
        .orderBy(desc(schema.accessKeys.createdAt))
        .limit(30);

      return rows.map((r) => {
        const eff = resolveEffectiveKeyStatus({
          status: r.status,
          expiresAt: r.expiresAt,
          maxUses: r.maxUses,
          usageCount: r.usageCount,
        });
        const rawKey = r.sealedKey ? unsealSecretText(r.sealedKey) : null;
        return {
          key: rawKey ?? r.keyPreview,
          keyPreview: r.keyPreview,
          tier: r.tier,
          status: eff,
          expiresAt: r.expiresAt,
          createdAt: r.createdAt,
        };
      });
    }
    const state = getFortressLocal();
    const now = Date.now();
    return state.accessKeys
      .filter((k) => k.guestId === clean)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 30)
      .map((k) => {
        const expiresAt = new Date(k.expiresAt);
        const claim = state.keyClaims.find((c) => c.keyId === k.id);
        const rawKey = claim?.sealedKey ? unsealSecretText(claim.sealedKey) : null;
        const status =
          k.status === 'revoked' || k.status === 'suspended'
            ? k.status
            : expiresAt.getTime() <= now
              ? 'expired'
              : k.status;
        return {
          key: rawKey ?? k.keyPreview,
          keyPreview: k.keyPreview,
          tier: k.tier,
          status,
          expiresAt,
          createdAt: new Date(k.createdAt),
        };
      });
  },

  // ---------------- HOSTED RAW LUA / TEXT SCRIPTS ----------------
  async listHostedScripts(): Promise<HostedScriptSummary[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select({
          id: schema.hostedScripts.id,
          slug: schema.hostedScripts.slug,
          title: schema.hostedScripts.title,
          description: schema.hostedScripts.description,
          contentType: schema.hostedScripts.contentType,
          enabled: schema.hostedScripts.enabled,
          isProtected: schema.hostedScripts.isProtected,
          isObfuscated: schema.hostedScripts.isObfuscated,
          sizeBytes: schema.hostedScripts.sizeBytes,
          checksum: schema.hostedScripts.checksum,
          hitCount: schema.hostedScripts.hitCount,
          lastAccessedAt: schema.hostedScripts.lastAccessedAt,
          authorId: schema.hostedScripts.authorId,
          authorLabel: schema.hostedScripts.authorLabel,
          createdAt: schema.hostedScripts.createdAt,
          updatedAt: schema.hostedScripts.updatedAt,
        })
        .from(schema.hostedScripts)
        .orderBy(desc(schema.hostedScripts.updatedAt));
      return rows;
    }
    const state = getFortressLocal();
    const list = state.hostedScripts ?? [];
    return [...list]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(({ content: _omit, ...item }) => ({
        ...item,
        isProtected: Boolean(item.isProtected),
        isObfuscated: Boolean(item.isObfuscated),
        lastAccessedAt: item.lastAccessedAt ? new Date(item.lastAccessedAt) : null,
        createdAt: new Date(item.createdAt),
        updatedAt: new Date(item.updatedAt),
      }));
  },

  async getHostedScriptById(id: string): Promise<HostedScriptRecord | null> {
    const clean = id.trim();
    if (!clean) return null;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.hostedScripts)
        .where(eq(schema.hostedScripts.id, clean))
        .limit(1);
      return rows[0] ?? null;
    }
    const state = getFortressLocal();
    const item = (state.hostedScripts ?? []).find((s) => s.id === clean);
    if (!item) return null;
    return {
      ...item,
      isProtected: Boolean(item.isProtected),
      isObfuscated: Boolean(item.isObfuscated),
      lastAccessedAt: item.lastAccessedAt ? new Date(item.lastAccessedAt) : null,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.updatedAt),
    };
  },

  async getHostedScriptBySlug(slug: string): Promise<HostedScriptRecord | null> {
    const clean = slug.trim().toLowerCase();
    if (!clean) return null;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.hostedScripts)
        .where(eq(schema.hostedScripts.slug, clean))
        .limit(1);
      return rows[0] ?? null;
    }
    const state = getFortressLocal();
    const item = (state.hostedScripts ?? []).find((s) => s.slug.toLowerCase() === clean);
    if (!item) return null;
    return {
      ...item,
      isProtected: Boolean(item.isProtected),
      isObfuscated: Boolean(item.isObfuscated),
      lastAccessedAt: item.lastAccessedAt ? new Date(item.lastAccessedAt) : null,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.updatedAt),
    };
  },

  async createHostedScript(input: {
    slug: string;
    title: string;
    description?: string | null;
    content: string;
    contentType?: string;
    enabled?: boolean;
    isProtected?: boolean;
    isObfuscated?: boolean;
    authorId?: string | null;
    authorLabel?: string;
  }): Promise<HostedScriptRecord> {
    const now = new Date();
    const id = `hs-${crypto.randomUUID()}`;
    const slug = input.slug.trim().toLowerCase();
    const title = input.title.trim();
    const description = input.description?.trim() ? input.description.trim() : null;
    const content = input.content;
    const contentType = input.contentType?.trim() || 'text/plain; charset=utf-8';
    const enabled = input.enabled !== false;
    const isProtected = Boolean(input.isProtected);
    const isObfuscated = Boolean(input.isObfuscated);
    const sizeBytes = Buffer.byteLength(content, 'utf8');
    const checksum = computeChecksum(content);
    const authorId = input.authorId ?? null;
    const authorLabel = input.authorLabel?.trim() || 'Admin';

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const inserted = await db
        .insert(schema.hostedScripts)
        .values({
          id,
          slug,
          title,
          description,
          content,
          contentType,
          enabled,
          isProtected,
          isObfuscated,
          sizeBytes,
          checksum,
          hitCount: 0,
          lastAccessedAt: null,
          authorId,
          authorLabel,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted[0];
    }

    const state = getFortressLocal();
    if (!Array.isArray(state.hostedScripts)) {
      state.hostedScripts = [];
    }
    const record: HostedScriptRecord = {
      id,
      slug,
      title,
      description,
      content,
      contentType,
      enabled,
      isProtected,
      isObfuscated,
      sizeBytes,
      checksum,
      hitCount: 0,
      lastAccessedAt: null,
      authorId,
      authorLabel,
      createdAt: now,
      updatedAt: now,
    };
    state.hostedScripts.push({
      ...record,
      lastAccessedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    saveFortressLocal(state);
    return record;
  },

  async updateHostedScript(
    id: string,
    patch: {
      slug?: string;
      title?: string;
      description?: string | null;
      content?: string;
      contentType?: string;
      enabled?: boolean;
      isProtected?: boolean;
      isObfuscated?: boolean;
    }
  ): Promise<HostedScriptRecord | null> {
    const clean = id.trim();
    if (!clean) return null;
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const existing = await this.getHostedScriptById(clean);
      if (!existing) return null;
      const nextContent = typeof patch.content === 'string' ? patch.content : existing.content;
      const updated = await db
        .update(schema.hostedScripts)
        .set({
          slug: typeof patch.slug === 'string' ? patch.slug.trim().toLowerCase() : existing.slug,
          title: typeof patch.title === 'string' ? patch.title.trim() : existing.title,
          description:
            patch.description === undefined
              ? existing.description
              : patch.description?.trim()
                ? patch.description.trim()
                : null,
          content: nextContent,
          contentType: patch.contentType?.trim() || existing.contentType,
          enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
          isProtected: typeof patch.isProtected === 'boolean' ? patch.isProtected : existing.isProtected,
          isObfuscated: typeof patch.isObfuscated === 'boolean' ? patch.isObfuscated : existing.isObfuscated,
          sizeBytes: Buffer.byteLength(nextContent, 'utf8'),
          checksum: computeChecksum(nextContent),
          updatedAt: now,
        })
        .where(eq(schema.hostedScripts.id, clean))
        .returning();
      return updated[0] ?? null;
    }

    const state = getFortressLocal();
    if (!Array.isArray(state.hostedScripts)) return null;
    const idx = state.hostedScripts.findIndex((s) => s.id === clean);
    if (idx < 0) return null;
    const existing = state.hostedScripts[idx];
    const nextContent = typeof patch.content === 'string' ? patch.content : existing.content;
    const updatedItem = {
      ...existing,
      slug: typeof patch.slug === 'string' ? patch.slug.trim().toLowerCase() : existing.slug,
      title: typeof patch.title === 'string' ? patch.title.trim() : existing.title,
      description:
        patch.description === undefined
          ? existing.description
          : patch.description?.trim()
            ? patch.description.trim()
            : null,
      content: nextContent,
      contentType: patch.contentType?.trim() || existing.contentType,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
      isProtected:
        typeof patch.isProtected === 'boolean' ? patch.isProtected : Boolean(existing.isProtected),
      isObfuscated:
        typeof patch.isObfuscated === 'boolean' ? patch.isObfuscated : Boolean(existing.isObfuscated),
      sizeBytes: Buffer.byteLength(nextContent, 'utf8'),
      checksum: computeChecksum(nextContent),
      updatedAt: now.toISOString(),
    };
    state.hostedScripts[idx] = updatedItem;
    saveFortressLocal(state);
    return {
      ...updatedItem,
      lastAccessedAt: updatedItem.lastAccessedAt ? new Date(updatedItem.lastAccessedAt) : null,
      createdAt: new Date(updatedItem.createdAt),
      updatedAt: now,
    };
  },

  async deleteHostedScript(id: string): Promise<boolean> {
    const clean = id.trim();
    if (!clean) return false;
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const deleted = await db
        .delete(schema.hostedScripts)
        .where(eq(schema.hostedScripts.id, clean))
        .returning({ id: schema.hostedScripts.id });
      return deleted.length > 0;
    }
    const state = getFortressLocal();
    if (!Array.isArray(state.hostedScripts)) return false;
    const before = state.hostedScripts.length;
    state.hostedScripts = state.hostedScripts.filter((s) => s.id !== clean);
    if (state.hostedScripts.length === before) return false;
    saveFortressLocal(state);
    return true;
  },

  async incrementHostedScriptHit(id: string): Promise<void> {
    const clean = id.trim();
    if (!clean) return;
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .update(schema.hostedScripts)
        .set({
          hitCount: sql`${schema.hostedScripts.hitCount} + 1`,
          lastAccessedAt: now,
        })
        .where(eq(schema.hostedScripts.id, clean));
      return;
    }
    const state = getFortressLocal();
    if (!Array.isArray(state.hostedScripts)) return;
    const idx = state.hostedScripts.findIndex((s) => s.id === clean);
    if (idx < 0) return;
    state.hostedScripts[idx] = {
      ...state.hostedScripts[idx],
      hitCount: (state.hostedScripts[idx].hitCount || 0) + 1,
      lastAccessedAt: now.toISOString(),
    };
    saveFortressLocal(state);
  },

  async getMonetizationProviderSettings(provider: 'linkvertise' | 'workink'): Promise<{
    provider: 'linkvertise' | 'workink';
    enabled: boolean;
    apiKeyEncrypted: string | null;
    apiKeyPreview: string | null;
    fullScriptApiEncrypted: string | null;
    fullScriptApiPreview: string | null;
    publisherId: string | null;
    linkUrl: string;
    antiBypassTokenEncrypted: string | null;
    antiBypassTokenPreview: string | null;
    antiBypassEnabled: boolean;
    allowedRedirectDomains: string[];
    checkpointLinks: CheckpointLinkConfig[];
    updatedByAdminId: string | null;
    updatedAt: Date;
  }> {
    const defaultDomains =
      provider === 'workink' ? [...WORKINK_ALLOWED_DOMAINS] : [...LINKVERTISE_ALLOWED_DOMAINS];
    const defaultLinks: CheckpointLinkConfig[] = [
      { index: 1, label: 'Checkpoint 1', url: '', enabled: true },
      { index: 2, label: 'Checkpoint 2', url: '', enabled: true },
      { index: 3, label: 'Checkpoint 3', url: '', enabled: true },
    ];
    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      const rows = await db
        .select()
        .from(schema.monetizationProviderSettings)
        .where(eq(schema.monetizationProviderSettings.provider, provider))
        .limit(1);
      if (rows[0]) {
        const r = rows[0];
        return {
          provider,
          enabled: r.enabled,
          apiKeyEncrypted: r.apiKeyEncrypted,
          apiKeyPreview: r.apiKeyPreview,
          fullScriptApiEncrypted: r.fullScriptApiEncrypted,
          fullScriptApiPreview: r.fullScriptApiPreview,
          publisherId: r.publisherId,
          linkUrl: r.linkUrl || '',
          antiBypassTokenEncrypted: r.antiBypassTokenEncrypted,
          antiBypassTokenPreview: r.antiBypassTokenPreview,
          antiBypassEnabled: r.antiBypassEnabled ?? true,
          allowedRedirectDomains: Array.isArray(r.allowedRedirectDomains) && r.allowedRedirectDomains.length > 0
            ? r.allowedRedirectDomains
            : defaultDomains,
          checkpointLinks: Array.isArray(r.checkpointLinks) && r.checkpointLinks.length > 0
            ? r.checkpointLinks
            : defaultLinks,
          updatedByAdminId: r.updatedByAdminId,
          updatedAt: r.updatedAt,
        };
      }
      return {
        provider,
        enabled: false,
        apiKeyEncrypted: null,
        apiKeyPreview: null,
        fullScriptApiEncrypted: null,
        fullScriptApiPreview: null,
        publisherId: null,
        linkUrl: '',
        antiBypassTokenEncrypted: null,
        antiBypassTokenPreview: null,
        antiBypassEnabled: true,
        allowedRedirectDomains: defaultDomains,
        checkpointLinks: defaultLinks,
        updatedByAdminId: null,
        updatedAt: new Date(),
      };
    }

    const state = getFortressLocal();
    const existing = state.monetizationProviderSettings?.[provider];
    if (existing) {
      return {
        ...existing,
        provider,
        updatedAt: new Date(existing.updatedAt),
      };
    }
    return {
      provider,
      enabled: false,
      apiKeyEncrypted: null,
      apiKeyPreview: null,
      fullScriptApiEncrypted: null,
      fullScriptApiPreview: null,
      publisherId: null,
      linkUrl: '',
      antiBypassTokenEncrypted: null,
      antiBypassTokenPreview: null,
      antiBypassEnabled: true,
      allowedRedirectDomains: defaultDomains,
      checkpointLinks: defaultLinks,
      updatedByAdminId: null,
      updatedAt: new Date(),
    };
  },

  async updateMonetizationProviderSettings(
    provider: 'linkvertise' | 'workink',
    patch: {
      enabled?: boolean;
      apiKey?: string;
      clearApiKey?: boolean;
      fullScriptApi?: string;
      clearFullScriptApi?: boolean;
      linkUrl?: string;
      antiBypassToken?: string;
      rotateAntiBypassToken?: boolean;
      clearAntiBypassToken?: boolean;
      antiBypassEnabled?: boolean;
      allowedRedirectDomains?: string[];
      checkpointLinks?: CheckpointLinkConfig[];
    },
    adminId: string
  ): Promise<{
    settings: {
      provider: 'linkvertise' | 'workink';
      enabled: boolean;
      apiKeyEncrypted: string | null;
      apiKeyPreview: string | null;
      fullScriptApiEncrypted: string | null;
      fullScriptApiPreview: string | null;
      publisherId: string | null;
      linkUrl: string;
      antiBypassTokenEncrypted: string | null;
      antiBypassTokenPreview: string | null;
      antiBypassEnabled: boolean;
      allowedRedirectDomains: string[];
      checkpointLinks: CheckpointLinkConfig[];
      updatedByAdminId: string | null;
      updatedAt: Date;
    };
    newAntiBypassToken?: string;
  }> {
    const current = await this.getMonetizationProviderSettings(provider);
    const now = new Date();
    let newAntiBypassToken: string | undefined;

    let apiKeyEncrypted = current.apiKeyEncrypted;
    let apiKeyPreview = current.apiKeyPreview;
    if (patch.clearApiKey) {
      apiKeyEncrypted = null;
      apiKeyPreview = null;
    } else if (
      typeof patch.apiKey === 'string' &&
      patch.apiKey.trim() &&
      !isMaskedOrPlaceholderSecret(patch.apiKey)
    ) {
      const clean = patch.apiKey.trim();
      apiKeyEncrypted = sealSecretText(clean);
      apiKeyPreview = maskSecretPreview(clean);
    }

    let fullScriptApiEncrypted = current.fullScriptApiEncrypted;
    let fullScriptApiPreview = current.fullScriptApiPreview;
    let publisherId = current.publisherId;
    if (patch.clearFullScriptApi) {
      fullScriptApiEncrypted = null;
      fullScriptApiPreview = null;
      publisherId = null;
    } else if (
      typeof patch.fullScriptApi === 'string' &&
      patch.fullScriptApi.trim() &&
      !isMaskedOrPlaceholderSecret(patch.fullScriptApi)
    ) {
      const clean = patch.fullScriptApi.trim();
      const parsed = parseLinkvertiseFullScript(clean);
      fullScriptApiEncrypted = sealSecretText(clean);
      publisherId = parsed.publisherId;
      fullScriptApiPreview = parsed.publisherId
        ? `Publisher ID ${parsed.publisherId}`
        : `${clean.slice(0, 18)}…`;
    }

    let antiBypassTokenEncrypted = current.antiBypassTokenEncrypted;
    let antiBypassTokenPreview = current.antiBypassTokenPreview;
    if (patch.clearAntiBypassToken) {
      antiBypassTokenEncrypted = null;
      antiBypassTokenPreview = null;
    } else if (patch.rotateAntiBypassToken) {
      newAntiBypassToken = generateOpaqueToken(24);
      antiBypassTokenEncrypted = sealSecretText(newAntiBypassToken);
      antiBypassTokenPreview = maskSecretPreview(newAntiBypassToken);
    } else if (
      typeof patch.antiBypassToken === 'string' &&
      patch.antiBypassToken.trim() &&
      !isMaskedOrPlaceholderSecret(patch.antiBypassToken)
    ) {
      const clean = patch.antiBypassToken.trim();
      antiBypassTokenEncrypted = sealSecretText(clean);
      antiBypassTokenPreview = maskSecretPreview(clean);
    }

    const next = {
      provider,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      apiKeyEncrypted,
      apiKeyPreview,
      fullScriptApiEncrypted,
      fullScriptApiPreview,
      publisherId,
      linkUrl: typeof patch.linkUrl === 'string' ? patch.linkUrl.trim() : current.linkUrl,
      antiBypassTokenEncrypted,
      antiBypassTokenPreview,
      antiBypassEnabled:
        typeof patch.antiBypassEnabled === 'boolean'
          ? patch.antiBypassEnabled
          : current.antiBypassEnabled,
      allowedRedirectDomains: Array.isArray(patch.allowedRedirectDomains)
        ? patch.allowedRedirectDomains
        : current.allowedRedirectDomains,
      checkpointLinks: Array.isArray(patch.checkpointLinks)
        ? patch.checkpointLinks
        : current.checkpointLinks,
      updatedByAdminId: adminId,
      updatedAt: now,
    };

    const db = getDrizzleDb();
    if (db) {
      await ensureFortressSeeded();
      await db
        .insert(schema.monetizationProviderSettings)
        .values(next)
        .onConflictDoUpdate({
          target: schema.monetizationProviderSettings.provider,
          set: {
            enabled: next.enabled,
            apiKeyEncrypted: next.apiKeyEncrypted,
            apiKeyPreview: next.apiKeyPreview,
            fullScriptApiEncrypted: next.fullScriptApiEncrypted,
            fullScriptApiPreview: next.fullScriptApiPreview,
            publisherId: next.publisherId,
            linkUrl: next.linkUrl,
            antiBypassTokenEncrypted: next.antiBypassTokenEncrypted,
            antiBypassTokenPreview: next.antiBypassTokenPreview,
            antiBypassEnabled: next.antiBypassEnabled,
            allowedRedirectDomains: next.allowedRedirectDomains,
            checkpointLinks: next.checkpointLinks,
            updatedByAdminId: next.updatedByAdminId,
            updatedAt: now,
          },
        });
    } else {
      const state = getFortressLocal();
      state.monetizationProviderSettings = {
        ...(state.monetizationProviderSettings ?? {}),
        [provider]: {
          ...next,
          updatedAt: now.toISOString(),
        },
      };
      saveFortressLocal(state);
    }

    return { settings: next, newAntiBypassToken };
  },

  async getVerificationProvidersSummary(): Promise<VerificationProviderSummary[]> {
    const [ll, lv, wi] = await Promise.all([
      this.getLootlabsSettings(),
      this.getMonetizationProviderSettings('linkvertise'),
      this.getMonetizationProviderSettings('workink'),
    ]);
    const llConfigured = Boolean(
      ll.apiTokenEncrypted ||
        process.env['LOOTLABS_API_TOKEN']?.trim() ||
        ll.checkpointLinks.some((c) => Boolean(c.url?.trim()))
    );
    const lvConfigured = Boolean(
      lv.publisherId ||
        lv.linkUrl.trim() ||
        lv.checkpointLinks.some((c) => Boolean(c.url?.trim()))
    );
    const wiConfigured = Boolean(
      wi.linkUrl.trim() ||
        wi.apiKeyEncrypted ||
        wi.checkpointLinks.some((c) => Boolean(c.url?.trim()))
    );
    return [
      buildProviderSummary('lootlabs', ll.enabled, llConfigured),
      buildProviderSummary('linkvertise', lv.enabled, lvConfigured),
      buildProviderSummary('workink', wi.enabled, wiConfigured),
    ];
  },
};

function gtOrEqStatus(now: Date) {
  return and(
    sql`${schema.verificationSessions.status} IN ('active', 'completed')`,
    sql`${schema.verificationSessions.expiresAt} > ${now}`
  );
}
