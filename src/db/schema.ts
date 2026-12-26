import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    displayUsername: text('display_username').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('member'),
    status: text('status').notNull().default('active'), // 'active' | 'suspended'
    discordId: text('discord_id'),
    discordProfile: jsonb('discord_profile').$type<Record<string, unknown> | null>(),
    profileCustomization: jsonb('profile_customization').$type<Record<string, unknown> | null>(),
    lastActiveAt: timestamp('last_active_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_username_lower_idx').on(sql`lower(${table.username})`),
    index('users_email_lower_idx').on(sql`lower(${table.email})`),
    index('users_status_idx').on(table.status),
    index('users_discord_id_idx').on(table.discordId),
  ]
);

export const adminRoles = pgTable(
  'admin_roles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('admin'), // 'super_admin' | 'admin' | 'moderator'
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    grantedBy: text('granted_by'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('admin_roles_role_idx').on(table.role)]
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    authProvider: text('auth_provider'), // 'discord' | 'email'
    expiresAt: timestamp('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ]
);

export const otpCodes = pgTable('otp_codes', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  codeHash: text('code_hash').notNull(),
  purpose: text('purpose').notNull().default('email_verification'),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  used: boolean('used').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const passwordResets = pgTable('password_resets', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  used: boolean('used').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// Legacy user self-service license keys kept for backwards compatibility
export const licenseKeys = pgTable('license_keys', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  guestId: text('guest_id'),
  keyValue: text('key_value').notNull().unique(),
  tier: text('tier').notNull().default('Standard'),
  status: text('status').notNull().default('active'),
  hwidBound: boolean('hwid_bound').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const accessPlans = pgTable('access_plans', {
  id: text('id').primaryKey(), // 'plan-24h' | 'plan-48h' | 'plan-72h'
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  durationHours: integer('duration_hours').notNull(),
  checkpointCount: integer('checkpoint_count').notNull(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(1),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const accessKeys = pgTable(
  'access_keys',
  {
    id: text('id').primaryKey(),
    keyHash: text('key_hash').notNull().unique(),
    keyPreview: text('key_preview').notNull(),
    keyPrefix: text('key_prefix').notNull().default('NR'),
    planId: text('plan_id').references(() => accessPlans.id, { onDelete: 'set null' }),
    tier: text('tier').notNull().default('Standard'),
    status: text('status').notNull().default('active'), // 'active' | 'unclaimed' | 'redeemed' | 'expired' | 'revoked' | 'suspended'
    maxUses: integer('max_uses').notNull().default(1), // 0 = unlimited
    usageCount: integer('usage_count').notNull().default(0),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    guestId: text('guest_id'),
    boundUserId: text('bound_user_id').references(() => users.id, { onDelete: 'set null' }),
    allowedLoaderVersion: text('allowed_loader_version'),
    notes: text('notes'),
    createdByAdminId: text('created_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    redeemedByUserId: text('redeemed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    redeemedAt: timestamp('redeemed_at'),
    lastValidatedAt: timestamp('last_validated_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('access_keys_status_idx').on(table.status),
    index('access_keys_user_idx').on(table.userId),
    index('access_keys_expires_idx').on(table.expiresAt),
  ]
);

export const verificationSessions = pgTable(
  'verification_sessions',
  {
    id: text('id').primaryKey(),
    sessionTokenHash: text('session_token_hash').notNull().unique(),
    claimTokenHash: text('claim_token_hash').unique(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    guestId: text('guest_id'),
    planId: text('plan_id')
      .notNull()
      .references(() => accessPlans.id, { onDelete: 'restrict' }),
    planName: text('plan_name').notNull(),
    provider: text('provider').notNull().default('lootlabs'), // 'lootlabs' | 'linkvertise' | 'workink'
    durationHours: integer('duration_hours').notNull(),
    requiredCheckpoints: integer('required_checkpoints').notNull(),
    completedCheckpoints: integer('completed_checkpoints').notNull().default(0),
    status: text('status').notNull().default('active'), // 'active' | 'completed' | 'claimed' | 'expired' | 'abandoned' | 'failed'
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
    claimedAt: timestamp('claimed_at'),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (table) => [
    index('verification_sessions_status_idx').on(table.status),
    index('verification_sessions_guest_idx').on(table.guestId),
  ]
);

export const verificationCheckpoints = pgTable(
  'verification_checkpoints',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => verificationSessions.id, { onDelete: 'cascade' }),
    checkpointIndex: integer('checkpoint_index').notNull(),
    title: text('title').notNull(),
    targetUrl: text('target_url').notNull(),
    clickToken: text('click_token').notNull().unique(),
    status: text('status').notNull().default('locked'), // 'locked' | 'available' | 'in_progress' | 'completed' | 'failed'
    antiBypassNonceHash: text('anti_bypass_nonce_hash'),
    dynamicApiGenerated: boolean('dynamic_api_generated').notNull().default(false),
    antiBypassUsedAt: timestamp('anti_bypass_used_at'),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('verif_cp_session_index_idx').on(table.sessionId, table.checkpointIndex),
  ]
);

export const checkpointEvents = pgTable(
  'checkpoint_events',
  {
    id: serial('id').primaryKey(),
    sessionId: text('session_id').references(() => verificationSessions.id, { onDelete: 'cascade' }),
    checkpointId: text('checkpoint_id').references(() => verificationCheckpoints.id, {
      onDelete: 'cascade',
    }),
    checkpointIndex: integer('checkpoint_index'),
    eventType: text('event_type').notNull(),
    providerUniqueId: text('provider_unique_id').unique(),
    sourceIp: text('source_ip'),
    valid: boolean('valid').notNull().default(false),
    reason: text('reason'),
    rawSummary: jsonb('raw_summary').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('checkpoint_events_session_idx').on(table.sessionId)]
);

export const keyClaims = pgTable('key_claims', {
  id: text('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .unique()
    .references(() => verificationSessions.id, { onDelete: 'cascade' }),
  keyId: text('key_id')
    .notNull()
    .references(() => accessKeys.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  guestId: text('guest_id'),
  sealedKey: text('sealed_key'),
  ipAddress: text('ip_address'),
  expiresAt: timestamp('expires_at').notNull(),
  claimedAt: timestamp('claimed_at').notNull().defaultNow(),
});

export interface CheckpointLinkConfig {
  index: number;
  label: string;
  url: string;
  enabled: boolean;
}

export const lootlabsSettings = pgTable('lootlabs_settings', {
  id: text('id').primaryKey(), // 'default'
  enabled: boolean('enabled').notNull().default(false),
  apiTokenEncrypted: text('api_token_encrypted'),
  postbackSecretHash: text('postback_secret_hash'),
  postbackSecretPreview: text('postback_secret_preview'),
  antiBypassTokenEncrypted: text('anti_bypass_token_encrypted'),
  antiBypassTokenPreview: text('anti_bypass_token_preview'),
  antiBypassEnabled: boolean('anti_bypass_enabled').notNull().default(true),
  dynamicLinkEnabled: boolean('dynamic_link_enabled').notNull().default(true),
  dynamicTierId: integer('dynamic_tier_id').notNull().default(1),
  dynamicTaskCount: integer('dynamic_task_count').notNull().default(3),
  dynamicTheme: integer('dynamic_theme').notNull().default(1),
  dynamicThumbnail: text('dynamic_thumbnail'),
  publicVerificationUrl: text('public_verification_url').notNull(),
  returnUrl: text('return_url').notNull(),
  postbackUrl: text('postback_url').notNull(),
  claimUrl: text('claim_url').notNull(),
  loaderUrl: text('loader_url').notNull(),
  sessionTtlMinutes: integer('session_ttl_minutes').notNull().default(45),
  allowedRedirectDomains: jsonb('allowed_redirect_domains').$type<string[]>().notNull().default([]),
  checkpointLinks: jsonb('checkpoint_links').$type<CheckpointLinkConfig[]>().notNull().default([]),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const monetizationProviderSettings = pgTable('monetization_provider_settings', {
  provider: text('provider').primaryKey(), // 'linkvertise' | 'workink'
  enabled: boolean('enabled').notNull().default(false),
  apiKeyEncrypted: text('api_key_encrypted'),
  apiKeyPreview: text('api_key_preview'),
  fullScriptApiEncrypted: text('full_script_api_encrypted'),
  fullScriptApiPreview: text('full_script_api_preview'),
  publisherId: text('publisher_id'),
  linkUrl: text('link_url').notNull().default(''),
  antiBypassTokenEncrypted: text('anti_bypass_token_encrypted'),
  antiBypassTokenPreview: text('anti_bypass_token_preview'),
  antiBypassEnabled: boolean('anti_bypass_enabled').notNull().default(true),
  allowedRedirectDomains: jsonb('allowed_redirect_domains').$type<string[]>().notNull().default([]),
  checkpointLinks: jsonb('checkpoint_links').$type<CheckpointLinkConfig[]>().notNull().default([]),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const loaderVersions = pgTable(
  'loader_versions',
  {
    id: text('id').primaryKey(),
    version: text('version').notNull(),
    code: text('code').notNull(),
    notes: text('notes'),
    status: text('status').notNull().default('draft'), // 'draft' | 'published' | 'archived'
    checksum: text('checksum').notNull(),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorLabel: text('author_label').notNull().default('System'),
    publishedById: text('published_by_id').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('loader_versions_status_idx').on(table.status),
    index('loader_versions_published_at_idx').on(table.publishedAt),
  ]
);

export const loaderSettings = pgTable('loader_settings', {
  id: text('id').primaryKey(), // 'default'
  publicEndpoint: text('public_endpoint').notNull().default('https://naero.cyou/api/loader'),
  requireValidKey: boolean('require_valid_key').notNull().default(false),
  autoObfuscate: boolean('auto_obfuscate').notNull().default(true),
  minLoaderVersion: text('min_loader_version').notNull().default('1.0.0'),
  contentType: text('content_type').notNull().default('text/plain'),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const analyticsEvents = pgTable(
  'analytics_events',
  {
    id: serial('id').primaryKey(),
    eventType: text('event_type').notNull(),
    planId: text('plan_id'),
    checkpointIndex: integer('checkpoint_index'),
    userId: text('user_id'),
    statusCode: integer('status_code'),
    durationMs: integer('duration_ms'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('analytics_events_type_created_idx').on(table.eventType, table.createdAt),
    index('analytics_events_created_idx').on(table.createdAt),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    eventType: text('event_type').notNull(),
    actorType: text('actor_type').notNull().default('system'), // 'admin' | 'system' | 'user' | 'provider'
    actorId: text('actor_id'),
    actorLabel: text('actor_label').notNull().default('System'),
    targetType: text('target_type'),
    targetId: text('target_id'),
    result: text('result').notNull().default('success'), // 'success' | 'rejected' | 'failure'
    ipAddress: text('ip_address'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_type_created_idx').on(table.eventType, table.createdAt),
    index('audit_logs_created_idx').on(table.createdAt),
  ]
);

export interface BotNameStyleConfig {
  fontId: number; // 1=gg sans, 2=Tempo, 3=Sakura, 4=Jellybean, 5=Modern, 6=Medieval, 7=8Bit, 8=Varsity
  effectId: number; // 1=Solid, 2=Gradient, 3=Neon, 4=Toon, 5=Pop
  colors: string[]; // 1-2 hex colors e.g. ['#FFFFFF', '#5865F2']
  syncRoleColor: boolean; // sync color to bot's top role in Discord guild
  applyUnicodeFont: boolean; // format guild nickname with matching Unicode typeface
}

export interface BotOnboardingRoleOption {
  id: string;
  label: string;
  roleName: string;
  emoji: string;
  description: string;
  colorHex: string;
}

export interface BotOnboardingConfig {
  enabled: boolean;
  title: string;
  description: string;
  footerNote: string;
  channelMode: 'select' | 'buttons';
  requireVerified: boolean;
  roles: BotOnboardingRoleOption[];
}

export interface BotCustomInviteLink {
  code: string;
  slug: string;
  channelId: string;
  channelName: string;
  title: string;
  description: string;
  imageUrl?: string;
  maxAge: number;
  maxUses: number;
  temporary: boolean;
  createdAt: string;
}

export interface BotHostRebuilderConfig {
  brandName: string;
  footerText: string;
  accentColorHex: string;
  wipeBeforeRebuild: boolean;
  addMissingOnly?: boolean;
  includeStatsChannels?: boolean;
  includeVoiceChannels?: boolean;
  includeSupportCategory?: boolean;
  includeCreationsCategory?: boolean;
  includeYoutubeCategory?: boolean;
  youtubeEnabled?: boolean;
  youtubeChannelUrl?: string;
  youtubeChannelId?: string;
  youtubePingEveryone?: boolean;
  syncAppearance: boolean;
  publishPanels: boolean;
  rebuildPanels: boolean;
  presenceStatus: 'online' | 'idle' | 'dnd' | 'invisible';
  presenceText: string;
  presenceLogoUrl?: string;
  autoRestartOnCrash?: boolean;
  alwaysOnline?: boolean;
  savedUsername?: string;
  savedBio?: string;
  savedAvatarUrl?: string;
  savedBannerUrl?: string;
  ownerRoleName?: string;
  ownerUsername?: string;
  panelBannerUrl?: string;
  nameStyle?: BotNameStyleConfig;
  onboarding?: BotOnboardingConfig;
  customInvites?: BotCustomInviteLink[];
}

export const botHostSettings = pgTable('bot_host_settings', {
  id: text('id').primaryKey(), // 'default'
  envEncrypted: text('env_encrypted'),
  autoStart: boolean('auto_start').notNull().default(false),
  rebuilderConfig: jsonb('rebuilder_config').$type<BotHostRebuilderConfig>().notNull(),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export interface DiscordRequestMessage {
  id: string;
  senderType: 'user' | 'admin' | 'system';
  senderName: string;
  senderId?: string | null;
  content: string;
  deliveredVia:
    | 'discord_modal'
    | 'discord_dm'
    | 'discord_channel'
    | 'telegram_bot'
    | 'telegram_dm'
    | 'email'
    | 'system';
  deliveryError?: string | null;
  createdAt: string;
}

export const discordRequests = pgTable(
  'discord_requests',
  {
    id: text('id').primaryKey(),
    ticketCode: text('ticket_code').notNull().unique(),
    category: text('category').notNull(), // 'game-request' | 'script-support' | 'bug-report' | 'support' | 'key-help'
    status: text('status').notNull().default('open'), // 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed'
    discordUserId: text('discord_user_id').notNull(),
    discordUsername: text('discord_username').notNull(),
    discordTag: text('discord_tag').notNull(),
    discordAvatarUrl: text('discord_avatar_url'),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id').notNull(),
    channelName: text('channel_name'),
    subject: text('subject').notNull(),
    details: text('details').notNull(),
    extraMeta: jsonb('extra_meta').$type<Record<string, string>>().notNull().default({}),
    messages: jsonb('messages').$type<DiscordRequestMessage[]>().notNull().default([]),
    reviewedByAdminId: text('reviewed_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('discord_requests_status_idx').on(table.status),
    index('discord_requests_category_idx').on(table.category),
    index('discord_requests_user_idx').on(table.discordUserId),
  ]
);

export interface TelegramBotHostConfig {
  brandName: string;
  welcomeText: string;
  footerText: string;
  supportEnabled: boolean;
  verifyEnabled: boolean;
  keyClaimEnabled: boolean;
  loaderMenuEnabled: boolean;
  alwaysOnline: boolean;
  autoRestartOnCrash: boolean;
}

export const telegramBotSettings = pgTable('telegram_bot_settings', {
  id: text('id').primaryKey(), // 'default'
  envEncrypted: text('env_encrypted'),
  autoStart: boolean('auto_start').notNull().default(true),
  config: jsonb('config').$type<TelegramBotHostConfig>().notNull(),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const telegramBotState = pgTable('telegram_bot_state', {
  id: text('id').primaryKey(), // 'default'
  stateJson: jsonb('state_json').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey(), // 'default'
  appName: text('app_name').notNull().default('Naero'),
  websiteUrl: text('website_url').notNull().default('https://naero.cyou'),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  maintenanceMessage: text('maintenance_message')
    .notNull()
    .default('Naero is undergoing scheduled maintenance. Please check back shortly.'),
  allowRegistrations: boolean('allow_registrations').notNull().default(true),
  requireEmailVerification: boolean('require_email_verification').notNull().default(true),
  sessionTtlHours: integer('session_ttl_hours').notNull().default(720), // 30 days sliding
  apiRateLimitPerMin: integer('api_rate_limit_per_min').notNull().default(60),
  loaderDefaultEndpoint: text('loader_default_endpoint').notNull().default('https://naero.cyou/api/loader'),
  updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const integrationSecrets = pgTable(
  'integration_secrets',
  {
    id: text('id').primaryKey(),
    integration: text('integration').notNull(), // 'lootlabs' | 'discord' | 'telegram' | 'resend' | 'supabase' | 'custom'
    keyName: text('key_name').notNull(),
    label: text('label').notNull(),
    category: text('category').notNull().default('credential'), // 'credential' | 'token' | 'webhook' | 'config'
    encryptedValue: text('encrypted_value').notNull(),
    maskedPreview: text('masked_preview').notNull(),
    isSecret: boolean('is_secret').notNull().default(true),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    updatedByAdminId: text('updated_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('integration_secrets_provider_key_idx').on(table.integration, table.keyName),
    index('integration_secrets_integration_idx').on(table.integration),
  ]
);

export const integrationStatuses = pgTable('integration_statuses', {
  provider: text('provider').primaryKey(), // 'database' | 'auth' | 'lootlabs' | 'discord' | 'telegram' | 'loader' | 'resend' | 'supabase'
  configured: boolean('configured').notNull().default(false),
  connected: boolean('connected').notNull().default(false),
  statusMessage: text('status_message').notNull().default('Not checked'),
  latencyMs: integer('latency_ms'),
  lastCheckedAt: timestamp('last_checked_at'),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    originalName: text('original_name').notNull(),
    storedName: text('stored_name').notNull(),
    mimeType: text('mime_type').notNull(),
    category: text('category').notNull(), // 'image' | 'audio' | 'video'
    sizeBytes: integer('size_bytes').notNull(),
    storageProvider: text('storage_provider').notNull().default('local'), // 'local' | 'supabase'
    storagePath: text('storage_path'),
    uploadedById: text('uploaded_by_id').references(() => users.id, { onDelete: 'set null' }),
    uploadedByLabel: text('uploaded_by_label').notNull().default('Admin'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('media_assets_category_idx').on(table.category),
    index('media_assets_created_idx').on(table.createdAt),
  ]
);

export const supportEmails = pgTable(
  'support_emails',
  {
    id: text('id').primaryKey(),
    recipientUserId: text('recipient_user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientEmail: text('recipient_email').notNull(),
    recipientUsername: text('recipient_username'),
    fromEmail: text('from_email').notNull(),
    replyToEmail: text('reply_to_email'),
    category: text('category').notNull().default('SUPPORT'),
    subject: text('subject').notNull(),
    summary: text('summary').notNull().default(''),
    messageLabel: text('message_label').notNull().default('MESSAGE'),
    messageBody: text('message_body').notNull(),
    noteLabel: text('note_label'),
    noteBody: text('note_body'),
    provider: text('provider').notNull().default('resend'), // 'resend' | 'preview'
    status: text('status').notNull().default('sent'), // 'sent' | 'failed' | 'preview'
    providerMessageId: text('provider_message_id'),
    errorMessage: text('error_message'),
    sentByAdminId: text('sent_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    sentByLabel: text('sent_by_label').notNull().default('Admin'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('support_emails_recipient_idx').on(table.recipientEmail),
    index('support_emails_created_idx').on(table.createdAt),
    index('support_emails_status_idx').on(table.status),
  ]
);

export const botKeyLinks = pgTable(
  'bot_key_links',
  {
    ownerKey: text('owner_key').primaryKey(), // 'discord:<id>' | 'telegram:<id>'
    platform: text('platform').notNull(), // 'discord' | 'telegram'
    platformUserId: text('platform_user_id').notNull(),
    userTag: text('user_tag'),
    sessionId: text('session_id').notNull(),
    sealedSessionToken: text('sealed_session_token').notNull(),
    handoffTokenHash: text('handoff_token_hash').notNull(),
    planId: text('plan_id').notNull(),
    planName: text('plan_name').notNull(),
    durationHours: integer('duration_hours').notNull(),
    activeUrl: text('active_url').notNull(),
    isDynamicLootlabs: boolean('is_dynamic_lootlabs').notNull().default(false),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('bot_key_links_handoff_hash_idx').on(table.handoffTokenHash),
    index('bot_key_links_session_idx').on(table.sessionId),
    index('bot_key_links_expires_idx').on(table.expiresAt),
  ]
);

export const hostedScripts = pgTable(
  'hosted_scripts',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    content: text('content').notNull(),
    contentType: text('content_type').notNull().default('text/plain; charset=utf-8'),
    enabled: boolean('enabled').notNull().default(true),
    isProtected: boolean('is_protected').notNull().default(false),
    isObfuscated: boolean('is_obfuscated').notNull().default(false),
    sizeBytes: integer('size_bytes').notNull(),
    checksum: text('checksum').notNull(),
    hitCount: integer('hit_count').notNull().default(0),
    lastAccessedAt: timestamp('last_accessed_at'),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorLabel: text('author_label').notNull().default('Admin'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('hosted_scripts_slug_idx').on(table.slug),
    index('hosted_scripts_created_idx').on(table.createdAt),
    index('hosted_scripts_enabled_idx').on(table.enabled),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull().default('system'), // 'system' | 'info' | 'success' | 'warning' | 'error' | 'security' | 'key' | 'account' | 'admin'
    title: text('title').notNull(),
    message: text('message').notNull(),
    targetUserId: text('target_user_id').references(() => users.id, { onDelete: 'cascade' }), // NULL = broadcast to all users
    actionUrl: text('action_url'),
    createdByAdminId: text('created_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    createdByLabel: text('created_by_label').notNull().default('System'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('notifications_target_user_idx').on(table.targetUserId),
    index('notifications_type_idx').on(table.type),
    index('notifications_created_idx').on(table.createdAt),
  ]
);

export const notificationReads = pgTable(
  'notification_reads',
  {
    id: text('id').primaryKey(),
    notificationId: text('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at'),
    dismissed: boolean('dismissed').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_reads_unique_idx').on(table.notificationId, table.userId),
    index('notification_reads_user_idx').on(table.userId),
  ]
);

export const pastes = pgTable(
  'pastes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    content: text('content').notNull(),
    language: text('language').notNull().default('luau'),
    visibility: text('visibility').notNull().default('public'), // 'public' | 'unlisted' | 'private'
    rawSlug: text('raw_slug').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at'),
    views: integer('views').notNull().default(0),
    copyCount: integer('copy_count').notNull().default(0),
  },
  (table) => [
    uniqueIndex('pastes_raw_slug_idx').on(table.rawSlug),
    index('pastes_user_id_idx').on(table.userId),
    index('pastes_visibility_idx').on(table.visibility),
    index('pastes_language_idx').on(table.language),
    index('pastes_created_at_idx').on(table.createdAt),
    index('pastes_expires_at_idx').on(table.expiresAt),
  ]
);

export const pasteReports = pgTable(
  'paste_reports',
  {
    id: text('id').primaryKey(),
    pasteId: text('paste_id')
      .notNull()
      .references(() => pastes.id, { onDelete: 'cascade' }),
    reporterUserId: text('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    details: text('details'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('paste_reports_paste_id_idx').on(table.pasteId),
    index('paste_reports_created_at_idx').on(table.createdAt),
  ]
);


