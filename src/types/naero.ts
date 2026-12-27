export type AppTab =
  | 'home'
  | 'games'
  | 'keys'
  | 'dashboard'
  | 'loader'
  | 'discord'
  | 'status'
  | 'updates'
  | 'faq'
  | 'terms'
  | 'privacy'
  | 'auth'
  | 'get-access'
  | 'verify'
  | 'claim'
  | 'pastebin'
  | 'fortress'
  | 'not-found';

export type FortressSection =
  | 'overview'
  | 'analytics'
  | 'keys'
  | 'key-generator'
  | 'key-validator'
  | 'get-key'
  | 'users'
  | 'verification'
  | 'checkpoints'
  | 'lootlabs'
  | 'linkvertise'
  | 'workink'
  | 'loader'
  | 'loader-editor'
  | 'game-loaders'
  | 'hosting'
  | 'pastebin'
  | 'obfuscator'
  | 'media-host'
  | 'image-editor'
  | 'support'
  | 'dc-support'
  | 'settings'
  | 'logs'
  | 'discord-bot'
  | 'invite'
  | 'telegram-bot'
  | 'notifications'
  | 'component-lab'
  | 'number-lab'
  | 'rbx-bridge'
  | 'mcp-studio'
  | 'rbx-bridge-editor'
  | 'rbx-bridge-sessions'
  | 'rbx-bridge-logs'
  | 'rbx-bridge-config';

export type AuthViewMode =
  | 'login'
  | 'register'
  | 'verify-otp'
  | 'forgot-password'
  | 'reset-password'
  | 'admin-setup';

export type AuthProvider = 'discord' | 'email';

export interface DiscordRoleBadge {
  id: string;
  name: string;
  colorHex: string;
  position: number;
}

export interface DiscordClaimedKey {
  keyValue: string;
  keyPreview: string;
  tier: string;
  status: string;
  source: 'discord_bot' | 'fortress_bridge';
  claimedAt: string | null;
  expiresAt: string | null;
}

export interface DiscordProfileSummary {
  discordId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  inServer: boolean;
  serverName: string | null;
  highestRole: DiscordRoleBadge | null;
  roles: DiscordRoleBadge[];
  verifiedByBot: boolean;
  isOwner?: boolean;
  joinedAt?: string | null;
  syncedAt: string;
}

export interface NaeroUser {
  id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  role: string;
  status?: string;
  isAdmin?: boolean;
  createdAt: string;
  discord?: DiscordProfileSummary | null;
  lastAuthProvider?: AuthProvider;
  profileCustomization?: import('../lib/profileCustomization').ProfileCustomization;
}

export interface NaeroGame {
  id: string;
  name: string;
  placeId: number;
  universeId: number;
  category: 'FPS & Combat' | 'RPG & Grind' | 'Obby & Movement' | 'Roleplay' | 'Strategy' | 'Tools';
  iconUrl: string | null;
  playing: number;
  visits: number;
  features: string[];
  executors: string[];
  accentTag: string;
  loaderPath?: string;
}

export interface NaeroLicenseKey {
  id: string;
  keyValue: string;
  tier: string;
  status: string;
  hwidBound: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface DashboardVerificationItem {
  id: string;
  planName: string;
  durationHours: number;
  status: string;
  completedCheckpoints: number;
  requiredCheckpoints: number;
  startedAt: string;
  completedAt: string | null;
  claimedAt: string | null;
  expiresAt: string;
}

export interface DashboardHwidRequest {
  id: string;
  ticketCode: string;
  status: 'open' | 'reviewing' | 'resolved' | 'closed';
  keyId: string | null;
  keyPrefix: string | null;
  reason: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountDashboardResponse {
  user: NaeroUser;
  keys: NaeroLicenseKey[];
  discordKeys: DiscordClaimedKey[];
  discordProfile: DiscordProfileSummary | null;
  verificationHistory: DashboardVerificationItem[];
  hwidRequests: DashboardHwidRequest[];
  profileCustomization?: import('../lib/profileCustomization').ProfileCustomization;
}

export interface AccessPlanDto {
  id: string;
  slug: string;
  name: string;
  durationHours: number;
  checkpointCount: number;
  description: string;
  enabled: boolean;
  sortOrder: number;
}

export interface VerificationCheckpointDto {
  index: number;
  title: string;
  status: 'locked' | 'available' | 'in_progress' | 'completed' | 'failed';
  configured: boolean;
  dynamicGenerated?: boolean;
  startedAt: string | null;
  completedAt: string | null;
}

export type VerificationProvider = 'lootlabs' | 'linkvertise' | 'workink';

export interface VerificationProviderSummary {
  id: VerificationProvider;
  label: string;
  iconUrl: string;
  description: string;
  enabled: boolean;
  configured: boolean;
}

export interface VerificationSessionDto {
  id: string;
  planId: string;
  planName: string;
  provider?: VerificationProvider;
  durationHours: number;
  requiredCheckpoints: number;
  completedCheckpoints: number;
  status: 'active' | 'completed' | 'claimed' | 'expired' | 'abandoned' | 'failed';
  startedAt: string;
  completedAt?: string | null;
  claimedAt?: string | null;
  expiresAt: string;
  canClaim?: boolean;
}

export interface FortressAnalyticsResponse {
  range: string;
  from: string;
  to: string;
  overview: {
    totalKeys: number;
    activeKeys: number;
    redeemedKeys: number;
    revokedKeys: number;
    expiredKeys: number;
    totalUsers: number;
    newUsersInRange: number;
    returningUsersInRange: number;
    totalSessions: number;
    activeSessions: number;
    successfulVerifications: number;
    failedVerifications: number;
    abandonedVerifications: number;
    checkpointCompletions: number;
    avgCompletionSeconds: number;
    loaderRequests: number;
    loaderSuccess: number;
    loaderFailures: number;
    keyValidations: number;
    invalidKeyAttempts: number;
    apiErrors: number;
  };
  checkpointStats: Array<{
    index: number;
    label: string;
    startedCount: number;
    completedCount: number;
    rate: number;
  }>;
  planBreakdown: Array<{
    planId: string;
    planName: string;
    started: number;
    completed: number;
    rate: number;
  }>;
  series: Array<{
    label: string;
    keysGenerated: number;
    keysRedeemed: number;
    loaderRequests: number;
    verificationsPassed: number;
  }>;
}

export interface AdminKeyDto {
  id: string;
  keyPreview: string;
  keyPrefix: string;
  planId: string | null;
  tier: string;
  status: string;
  rawStatus: string;
  maxUses: number;
  usageCount: number;
  boundUserId: string | null;
  username: string | null;
  redeemedUsername: string | null;
  allowedLoaderVersion: string | null;
  notes: string | null;
  redeemedAt: string | null;
  lastValidatedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AdminUserDto {
  id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  role: string;
  status: string;
  keyCount: number;
  verificationCount: number;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface CheckpointLinkDto {
  index: number;
  label: string;
  url: string;
  enabled: boolean;
}

export interface LootlabsSettingsDto {
  enabled: boolean;
  hasApiToken: boolean;
  hasPostbackSecret: boolean;
  postbackSecretPreview: string | null;
  hasAntiBypassToken: boolean;
  antiBypassTokenPreview: string | null;
  antiBypassEnabled: boolean;
  dynamicLinkEnabled: boolean;
  dynamicTierId: number;
  dynamicTaskCount: number;
  dynamicTheme: number;
  dynamicThumbnail?: string | null;
  antiBypassRedirectEndpoint?: string;
  publicVerificationUrl: string;
  returnUrl: string;
  postbackUrl: string;
  claimUrl: string;
  loaderUrl: string;
  sessionTtlMinutes: number;
  allowedRedirectDomains: string[];
  checkpointLinks: CheckpointLinkDto[];
  updatedAt: string;
}

export interface MonetizationProviderSettingsDto {
  provider: 'linkvertise' | 'workink';
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  hasFullScriptApi: boolean;
  fullScriptApiPreview: string | null;
  publisherId: string | null;
  linkUrl: string;
  antiBypassEnabled: boolean;
  hasAntiBypassToken: boolean;
  antiBypassTokenPreview: string | null;
  antiBypassRedirectEndpoint: string;
  defaultLaunchRedirectEndpoint: string;
  autoGeneratedLinkUrl?: string | null;
  allowedRedirectDomains: string[];
  checkpointLinks: CheckpointLinkDto[];
  updatedAt: string;
}

export interface LoaderVersionDto {
  id: string;
  version: string;
  code: string;
  notes: string | null;
  status: 'draft' | 'published' | 'archived';
  checksum: string;
  authorId: string | null;
  authorLabel: string;
  publishedById: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoaderSettingsDto {
  publicEndpoint: string;
  requireValidKey: boolean;
  autoObfuscate?: boolean;
  minLoaderVersion: string;
  contentType: string;
  updatedAt: string;
}

export interface AuditLogDto {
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
  createdAt: string;
}

export interface SupportEmailConfigDto {
  hasDedicatedApiKey: boolean;
  hasEnvFallbackKey: boolean;
  configured: boolean;
  apiKeyPreview: string | null;
  fromEmail: string;
  fromName: string;
  replyTo: string;
}

export interface SupportRecipientDto {
  id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  role: string;
  status: string;
  activeSessionCount: number;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface SupportEmailRecordDto {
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
}

