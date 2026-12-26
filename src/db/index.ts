import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export interface UserRecord {
  id: string;
  username: string;
  displayUsername: string;
  email: string;
  emailVerified: boolean;
  passwordHash: string;
  role: string;
  status: string;
  discordId?: string | null;
  discordProfile?: Record<string, unknown> | null;
  profileCustomization?: Record<string, unknown> | null;
  lastActiveAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  authProvider?: string | null;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface OtpRecord {
  id: number;
  email: string;
  codeHash: string;
  purpose: string;
  attempts: number;
  maxAttempts: number;
  used: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface PasswordResetRecord {
  id: number;
  userId: string;
  tokenHash: string;
  used: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface LicenseKeyRecord {
  id: string;
  userId: string | null;
  guestId: string | null;
  keyValue: string;
  tier: string;
  status: string;
  hwidBound: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export class UniqueConstraintError extends Error {
  field: 'username' | 'email' | 'unknown';
  constructor(field: 'username' | 'email' | 'unknown', message: string) {
    super(message);
    this.name = 'UniqueConstraintError';
    this.field = field;
  }
}

let runtimeDatabaseUrlOverride: string | null = null;

function cleanEnvConnectionString(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let trimmed = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!trimmed) return undefined;

  // Safely URL-encode unencoded special chars (e.g. @, #, ?, /, space, +, stray %) without double-encoding valid %XX sequences
  const match = trimmed.match(/^(postgres(?:ql)?:\/\/)([^:\/?#]+):(.+)@([^@\/\?#]+(?::\d+)?(?:\/[^?#]*)?(?:\?.*)?)$/i);
  if (match) {
    const [, scheme, user, rawPass, rest] = match;
    if (/[@#?\/\s+]|%(?![0-9A-Fa-f]{2})/.test(rawPass)) {
      const encodedPass = rawPass.replace(/%(?![0-9A-Fa-f]{2})|[@#?\/\s+]/g, (ch) => encodeURIComponent(ch));
      trimmed = `${scheme}${user}:${encodedPass}@${rest}`;
    }
  }

  // Strip Prisma-only query parameters (e.g. ?pgbouncer=true or connection_limit) that node-postgres does not need
  try {
    const parsed = new URL(trimmed);
    const removeKeys = ['pgbouncer', 'connection_limit', 'pool_timeout'];
    let mutated = false;
    for (const key of removeKeys) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.delete(key);
        mutated = true;
      }
    }
    if (mutated) {
      trimmed = parsed.toString();
    }
  } catch {
    // keep trimmed string if non-standard URL format
  }

  return trimmed;
}

const DATABASE_URL_ENV_CANDIDATES = [
  'SUPABASE_DATABASE_URL',
  'SUPABASE_DB_URL',
  'SUPABASE_POSTGRES_URL',
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
] as const;

export function setRuntimeDatabaseUrl(url: string | null): void {
  const cleaned = cleanEnvConnectionString(url ?? undefined) ?? null;
  if (cleaned === runtimeDatabaseUrlOverride) return;
  runtimeDatabaseUrlOverride = cleaned;
  postgresUnavailableReason = null;
  postgresPermanentErrorCode = null;
  schemaInitPromise = null;
  drizzleDb = null;
  if (pool) {
    const active = pool;
    pool = null;
    void active.end().catch(() => {});
  }
}

function resolveDatabaseEntry(): { url: string | undefined; source: string | null } {
  for (const key of DATABASE_URL_ENV_CANDIDATES) {
    const val = cleanEnvConnectionString(process.env[key]);
    if (val) return { url: val, source: key };
  }
  if (runtimeDatabaseUrlOverride) {
    return { url: runtimeDatabaseUrlOverride, source: 'INTEGRATION_VAULT' };
  }
  return { url: undefined, source: null };
}

export function getDatabaseUrl(): string | undefined {
  return resolveDatabaseEntry().url;
}

export interface DatabaseDiagnostics {
  configured: boolean;
  sourceEnvVar: string | null;
  provider: 'supabase' | 'neon' | 'postgres' | 'none';
  projectRef: string | null;
  host: string | null;
  port: number | null;
  poolerMode: 'transaction-pooler' | 'session-or-direct' | 'unknown';
  maskedUrl: string | null;
}

export function getDatabaseDiagnostics(): DatabaseDiagnostics {
  const { url, source } = resolveDatabaseEntry();
  if (!url) {
    return {
      configured: false,
      sourceEnvVar: null,
      provider: 'none',
      projectRef: null,
      host: null,
      port: null,
      poolerMode: 'unknown',
      maskedUrl: null,
    };
  }

  let host: string | null = null;
  let port: number | null = null;
  let projectRef: string | null = null;
  let maskedUrl: string | null = null;
  const lower = url.toLowerCase();

  try {
    const parsed = new URL(url);
    host = parsed.hostname || null;
    port = parsed.port ? Number(parsed.port) : 5432;
    const directMatch = host?.match(/^db\.([a-z0-9-]+)\.supabase\.co$/i);
    if (directMatch) {
      projectRef = directMatch[1];
    } else if (host?.toLowerCase().includes('pooler.supabase.com')) {
      const userParts = decodeURIComponent(parsed.username || '').split('.');
      if (userParts.length >= 2 && userParts[1]) {
        projectRef = userParts[1];
      }
    }
    const maskedUser = parsed.username ? `${decodeURIComponent(parsed.username)}:***@` : '';
    maskedUrl = `${parsed.protocol}//${maskedUser}${parsed.host}${parsed.pathname}`;
  } catch {
    maskedUrl = '[configured]';
  }

  const provider: DatabaseDiagnostics['provider'] =
    lower.includes('supabase') || (source?.startsWith('SUPABASE_') ?? false)
      ? 'supabase'
      : lower.includes('neon.tech')
        ? 'neon'
        : 'postgres';

  const poolerMode: DatabaseDiagnostics['poolerMode'] =
    port === 6543 ? 'transaction-pooler' : port ? 'session-or-direct' : 'unknown';

  return {
    configured: true,
    sourceEnvVar: source,
    provider,
    projectRef,
    host,
    port,
    poolerMode,
    maskedUrl,
  };
}

export const isPostgresConfigured = Boolean(getDatabaseUrl());

function requiresTls(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (
    lower.includes('sslmode=require') ||
    lower.includes('supabase') ||
    lower.includes('neon.tech')
  ) {
    return true;
  }
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1';
  } catch {
    return true;
  }
}

let pool: Pool | null = null;
let drizzleDb: ReturnType<typeof drizzle<typeof schema>> | null = null;
let schemaInitPromise: Promise<void> | null = null;
let postgresUnavailableReason: string | null = null;
let postgresPermanentErrorCode: string | null = null;

function createCachedPermanentPostgresError(): Error & { code?: string } {
  const err = new Error(postgresUnavailableReason || 'Database authentication failed.') as Error & {
    code?: string;
  };
  if (postgresPermanentErrorCode) {
    err.code = postgresPermanentErrorCode;
  }
  return err;
}

export function getPostgresError(): string | null {
  return postgresUnavailableReason;
}

export function clearPostgresError(): void {
  postgresUnavailableReason = null;
  postgresPermanentErrorCode = null;
}

export function isPostgresActive(): boolean {
  return Boolean(getDatabaseUrl()) && !postgresUnavailableReason;
}

export async function markPostgresUnavailable(err: unknown): Promise<void> {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Database unavailable');
  postgresUnavailableReason = rawMessage.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[redacted-url]');
  const pgErr = unwrapPostgresError(err);
  const code = String(pgErr.code || '').toUpperCase();
  const msg = String(pgErr.message || rawMessage).toLowerCase();
  if (isPermanentPostgresError(err)) {
    postgresPermanentErrorCode =
      code ||
      (msg.includes('password authentication failed')
        ? '28P01'
        : msg.includes('tenant or user not found')
          ? '28000'
          : msg.includes('does not exist')
            ? '3D000'
            : '28P01');
  }
  schemaInitPromise = null;
  drizzleDb = null;
  if (pool) {
    const active = pool;
    pool = null;
    await active.end().catch(() => {});
  }
}

export function getPool(): Pool | null {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl,
      ssl: requiresTls(databaseUrl) ? { rejectUnauthorized: false } : undefined,
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      query_timeout: 15_000,
      statement_timeout: 15_000,
    });
    pool.on('error', (err) => {
      console.error('PostgreSQL pool idle client notice:', err.message);
      // Do not permanently lock out Postgres: pg Pool replaces evicted idle clients on the next query.
    });
  }
  return pool;
}

export function getDrizzleDb() {
  const activePool = getPool();
  if (!activePool) return null;
  if (!drizzleDb) {
    drizzleDb = drizzle(activePool, { schema });
  }
  return drizzleDb;
}

/**
 * Returns the active Drizzle DB only when PostgreSQL is configured AND not currently marked unavailable.
 * Used by non-auth operational stores (loader, bot host, analytics, integration status, media metadata)
 * so they degrade cleanly to local/Supabase REST fallbacks without repeatedly hitting a rejected pool.
 */
export function getActiveDrizzleDb() {
  if (!isPostgresActive()) return null;
  return getDrizzleDb();
}

function unwrapPostgresError(err: unknown): { code?: string; constraint?: string; message?: string; detail?: string } {
  if (!err || typeof err !== 'object') return {};
  const top = err as { code?: string; constraint?: string; message?: string; detail?: string; cause?: unknown };
  const cause =
    top.cause && typeof top.cause === 'object'
      ? (top.cause as { code?: string; constraint?: string; message?: string; detail?: string })
      : null;
  return {
    code: cause?.code || top.code,
    constraint: cause?.constraint || top.constraint,
    message: cause?.message || top.message,
    detail: cause?.detail || top.detail,
  };
}

export function isPermanentPostgresError(err: unknown): boolean {
  const pgErr = unwrapPostgresError(err);
  const code = String(pgErr.code || '').toUpperCase();
  if (['28P01', '28000', '3D000'].includes(code)) {
    return true;
  }
  const msg = String(pgErr.message || '').toLowerCase();
  return (
    msg.includes('password authentication failed') ||
    msg.includes('tenant or user not found') ||
    (msg.includes('database ') && msg.includes(' does not exist'))
  );
}

export function isDatabaseConnectivityError(err: unknown): boolean {
  const pgErr = unwrapPostgresError(err);
  const code = String(pgErr.code || '').toUpperCase();
  if (
    [
      '28P01',
      '28000',
      '3D000',
      'ECONNRESET',
      'ETIMEDOUT',
      'EPIPE',
      'ECONNREFUSED',
      'ENOTFOUND',
      'EAI_AGAIN',
      '57P01',
      '57P02',
      '57P03',
      '08001',
      '08003',
      '08006',
    ].includes(code)
  ) {
    return true;
  }
  const msg = String(pgErr.message || '').toLowerCase();
  return (
    msg.includes('password authentication failed') ||
    msg.includes('connection terminated') ||
    msg.includes('connection error') ||
    msg.includes('timeout expired') ||
    msg.includes('could not connect') ||
    msg.includes('terminating connection') ||
    msg.includes('tenant or user not found')
  );
}

export function formatDatabaseErrorMessage(err: unknown, fallback: string): { status: number; message: string } {
  const pgErr = unwrapPostgresError(err);
  const code = String(pgErr.code || '').toUpperCase();
  const msg = String(pgErr.message || '').toLowerCase();
  if (code === '28P01' || msg.includes('password authentication failed')) {
    return {
      status: 503,
      message:
        'Database authentication failed. Check the password and username in DATABASE_URL / SUPABASE_DATABASE_URL.',
    };
  }
  if (code === '28000' || msg.includes('tenant or user not found')) {
    return {
      status: 503,
      message:
        'Database user/tenant not found. For Supabase pooler URLs, use username format postgres.<project-ref>.',
    };
  }
  if (code === '3D000') {
    return {
      status: 503,
      message: 'Configured PostgreSQL database name does not exist. Verify DATABASE_URL.',
    };
  }
  if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', '08001', '08006'].includes(code) || isDatabaseConnectivityError(err)) {
    return {
      status: 503,
      message: 'Database is temporarily unreachable. Verify DATABASE_URL connectivity and SSL settings.',
    };
  }
  if (code === '42P01') {
    return {
      status: 503,
      message: 'Required database table is missing. Restart the server or run the latest SQL migrations.',
    };
  }
  return { status: 500, message: fallback };
}

function isTransientPostgresError(err: unknown): boolean {
  const pgErr = unwrapPostgresError(err);
  const code = String(pgErr.code || '').toUpperCase();
  if (['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED', '57P01', '57P02', '57P03', '08003', '08006', '08001'].includes(code)) {
    return true;
  }
  const msg = String(pgErr.message || '').toLowerCase();
  return (
    msg.includes('connection terminated') ||
    msg.includes('connection error') ||
    msg.includes('timeout expired') ||
    msg.includes('could not connect') ||
    msg.includes('terminating connection')
  );
}

async function withPostgresRetry<T>(fn: (db: NonNullable<ReturnType<typeof getDrizzleDb>>) => Promise<T>): Promise<T> {
  if (postgresUnavailableReason && postgresPermanentErrorCode) {
    throw createCachedPermanentPostgresError();
  }
  const db = getDrizzleDb();
  if (!db) {
    throw new Error('PostgreSQL database is not configured.');
  }
  try {
    await ensurePostgresSchema();
    const res = await fn(db);
    postgresUnavailableReason = null;
    postgresPermanentErrorCode = null;
    return res;
  } catch (err) {
    if (isPermanentPostgresError(err)) {
      await markPostgresUnavailable(err);
      throw err;
    }
    if (!isTransientPostgresError(err)) {
      throw err;
    }
    const stalePool = pool;
    pool = null;
    drizzleDb = null;
    schemaInitPromise = null;
    if (stalePool) {
      await stalePool.end().catch(() => {});
    }
    const retryDb = getDrizzleDb();
    if (!retryDb) throw err;
    await ensurePostgresSchema();
    const res = await fn(retryDb);
    postgresUnavailableReason = null;
    postgresPermanentErrorCode = null;
    return res;
  }
}

export async function probePostgresConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  error: string | null;
}> {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    return { configured: false, connected: false, latencyMs: null, error: null };
  }
  const start = Date.now();
  try {
    const activePool = getPool();
    if (!activePool) {
      return { configured: true, connected: false, latencyMs: null, error: 'Pool unavailable' };
    }
    await activePool.query('SELECT 1');
    postgresUnavailableReason = null;
    postgresPermanentErrorCode = null;
    await ensurePostgresSchema();
    return {
      configured: true,
      connected: true,
      latencyMs: Date.now() - start,
      error: null,
    };
  } catch (err) {
    await markPostgresUnavailable(err);
    return {
      configured: true,
      connected: false,
      latencyMs: Date.now() - start,
      error: postgresUnavailableReason,
    };
  }
}

export async function ensurePostgresSchema(): Promise<void> {
  if (postgresUnavailableReason && postgresPermanentErrorCode) {
    throw createCachedPermanentPostgresError();
  }
  const activePool = getPool();
  if (!activePool) return;
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      await activePool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          display_username TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          email_verified BOOLEAN NOT NULL DEFAULT FALSE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'member',
          status TEXT NOT NULL DEFAULT 'active',
          last_active_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE users ADD COLUMN IF NOT EXISTS display_username TEXT;
        UPDATE users SET display_username = username WHERE display_username IS NULL;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS discord_id TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS discord_profile JSONB;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_customization JSONB;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
        CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));
        CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));
        CREATE INDEX IF NOT EXISTS users_status_idx ON users (status);
        CREATE INDEX IF NOT EXISTS users_discord_id_idx ON users (discord_id);

        CREATE TABLE IF NOT EXISTS admin_roles (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'admin',
          permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
          granted_by TEXT,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS admin_roles_role_idx ON admin_roles (role);

        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          auth_provider TEXT,
          expires_at TIMESTAMPTZ NOT NULL,
          ip_address TEXT,
          user_agent TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE sessions ADD COLUMN IF NOT EXISTS auth_provider TEXT;
        CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
        CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

        CREATE TABLE IF NOT EXISTS otp_codes (
          id SERIAL PRIMARY KEY,
          email TEXT NOT NULL,
          code_hash TEXT NOT NULL,
          purpose TEXT NOT NULL DEFAULT 'email_verification',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          used BOOLEAN NOT NULL DEFAULT FALSE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS otp_codes_email_purpose_idx ON otp_codes (LOWER(email), purpose, used);

        CREATE TABLE IF NOT EXISTS password_resets (
          id SERIAL PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          used BOOLEAN NOT NULL DEFAULT FALSE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS password_resets_user_used_idx ON password_resets (user_id, used);

        CREATE TABLE IF NOT EXISTS license_keys (
          id TEXT PRIMARY KEY,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          guest_id TEXT,
          key_value TEXT NOT NULL UNIQUE,
          tier TEXT NOT NULL DEFAULT 'Standard',
          status TEXT NOT NULL DEFAULT 'active',
          hwid_bound BOOLEAN NOT NULL DEFAULT FALSE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS access_plans (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          duration_hours INTEGER NOT NULL,
          checkpoint_count INTEGER NOT NULL,
          description TEXT NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          sort_order INTEGER NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS access_keys (
          id TEXT PRIMARY KEY,
          key_hash TEXT NOT NULL UNIQUE,
          key_preview TEXT NOT NULL,
          key_prefix TEXT NOT NULL DEFAULT 'NAERO',
          plan_id TEXT REFERENCES access_plans(id) ON DELETE SET NULL,
          tier TEXT NOT NULL DEFAULT 'Standard',
          status TEXT NOT NULL DEFAULT 'active',
          max_uses INTEGER NOT NULL DEFAULT 1,
          usage_count INTEGER NOT NULL DEFAULT 0,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          guest_id TEXT,
          bound_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          allowed_loader_version TEXT,
          notes TEXT,
          created_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          redeemed_at TIMESTAMPTZ,
          last_validated_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS access_keys_status_idx ON access_keys (status);
        CREATE INDEX IF NOT EXISTS access_keys_user_idx ON access_keys (user_id);
        CREATE INDEX IF NOT EXISTS access_keys_expires_idx ON access_keys (expires_at);

        CREATE TABLE IF NOT EXISTS verification_sessions (
          id TEXT PRIMARY KEY,
          session_token_hash TEXT NOT NULL UNIQUE,
          claim_token_hash TEXT UNIQUE,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          guest_id TEXT,
          plan_id TEXT NOT NULL REFERENCES access_plans(id) ON DELETE RESTRICT,
          plan_name TEXT NOT NULL,
          duration_hours INTEGER NOT NULL,
          required_checkpoints INTEGER NOT NULL,
          completed_checkpoints INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          ip_address TEXT,
          user_agent TEXT,
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          completed_at TIMESTAMPTZ,
          claimed_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS verification_sessions_status_idx ON verification_sessions (status);
        CREATE INDEX IF NOT EXISTS verification_sessions_guest_idx ON verification_sessions (guest_id);

        CREATE TABLE IF NOT EXISTS verification_checkpoints (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES verification_sessions(id) ON DELETE CASCADE,
          checkpoint_index INTEGER NOT NULL,
          title TEXT NOT NULL,
          target_url TEXT NOT NULL,
          click_token TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'locked',
          anti_bypass_nonce_hash TEXT,
          dynamic_api_generated BOOLEAN NOT NULL DEFAULT FALSE,
          anti_bypass_used_at TIMESTAMPTZ,
          started_at TIMESTAMPTZ,
          completed_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS verif_cp_session_index_idx ON verification_checkpoints (session_id, checkpoint_index);
        ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_nonce_hash TEXT;
        ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS dynamic_api_generated BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_used_at TIMESTAMPTZ;

        CREATE TABLE IF NOT EXISTS checkpoint_events (
          id SERIAL PRIMARY KEY,
          session_id TEXT REFERENCES verification_sessions(id) ON DELETE CASCADE,
          checkpoint_id TEXT REFERENCES verification_checkpoints(id) ON DELETE CASCADE,
          checkpoint_index INTEGER,
          event_type TEXT NOT NULL,
          provider_unique_id TEXT UNIQUE,
          source_ip TEXT,
          valid BOOLEAN NOT NULL DEFAULT FALSE,
          reason TEXT,
          raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS checkpoint_events_session_idx ON checkpoint_events (session_id);

        CREATE TABLE IF NOT EXISTS key_claims (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL UNIQUE REFERENCES verification_sessions(id) ON DELETE CASCADE,
          key_id TEXT NOT NULL REFERENCES access_keys(id) ON DELETE CASCADE,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          guest_id TEXT,
          sealed_key TEXT,
          ip_address TEXT,
          expires_at TIMESTAMPTZ NOT NULL,
          claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS lootlabs_settings (
          id TEXT PRIMARY KEY,
          enabled BOOLEAN NOT NULL DEFAULT FALSE,
          api_token_encrypted TEXT,
          postback_secret_hash TEXT,
          postback_secret_preview TEXT,
          anti_bypass_token_encrypted TEXT,
          anti_bypass_token_preview TEXT,
          anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          dynamic_link_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          dynamic_tier_id INTEGER NOT NULL DEFAULT 1,
          dynamic_task_count INTEGER NOT NULL DEFAULT 3,
          dynamic_theme INTEGER NOT NULL DEFAULT 1,
          dynamic_thumbnail TEXT,
          public_verification_url TEXT NOT NULL,
          return_url TEXT NOT NULL,
          postback_url TEXT NOT NULL,
          claim_url TEXT NOT NULL,
          loader_url TEXT NOT NULL,
          session_ttl_minutes INTEGER NOT NULL DEFAULT 45,
          allowed_redirect_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
          checkpoint_links JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_encrypted TEXT;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_preview TEXT;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_link_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_tier_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_task_count INTEGER NOT NULL DEFAULT 3;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_theme INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_thumbnail TEXT;

        ALTER TABLE verification_sessions ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'lootlabs';

        CREATE TABLE IF NOT EXISTS monetization_provider_settings (
          provider TEXT PRIMARY KEY,
          enabled BOOLEAN NOT NULL DEFAULT FALSE,
          api_key_encrypted TEXT,
          api_key_preview TEXT,
          full_script_api_encrypted TEXT,
          full_script_api_preview TEXT,
          publisher_id TEXT,
          link_url TEXT NOT NULL DEFAULT '',
          anti_bypass_token_encrypted TEXT,
          anti_bypass_token_preview TEXT,
          anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          allowed_redirect_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
          checkpoint_links JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS loader_versions (
          id TEXT PRIMARY KEY,
          version TEXT NOT NULL,
          code TEXT NOT NULL,
          notes TEXT,
          status TEXT NOT NULL DEFAULT 'draft',
          checksum TEXT NOT NULL,
          author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          author_label TEXT NOT NULL DEFAULT 'System',
          published_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          published_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS loader_versions_status_idx ON loader_versions (status);
        CREATE INDEX IF NOT EXISTS loader_versions_published_at_idx ON loader_versions (published_at);

        CREATE TABLE IF NOT EXISTS loader_settings (
          id TEXT PRIMARY KEY,
          public_endpoint TEXT NOT NULL DEFAULT 'https://naero.cyou/api/loader',
          require_valid_key BOOLEAN NOT NULL DEFAULT FALSE,
          auto_obfuscate BOOLEAN NOT NULL DEFAULT TRUE,
          min_loader_version TEXT NOT NULL DEFAULT '1.0.0',
          content_type TEXT NOT NULL DEFAULT 'text/plain',
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE loader_settings ADD COLUMN IF NOT EXISTS auto_obfuscate BOOLEAN NOT NULL DEFAULT TRUE;

        CREATE TABLE IF NOT EXISTS analytics_events (
          id SERIAL PRIMARY KEY,
          event_type TEXT NOT NULL,
          plan_id TEXT,
          checkpoint_index INTEGER,
          user_id TEXT,
          status_code INTEGER,
          duration_ms INTEGER,
          metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS analytics_events_type_created_idx ON analytics_events (event_type, created_at);
        CREATE INDEX IF NOT EXISTS analytics_events_created_idx ON analytics_events (created_at);

        CREATE TABLE IF NOT EXISTS audit_logs (
          id SERIAL PRIMARY KEY,
          event_type TEXT NOT NULL,
          actor_type TEXT NOT NULL DEFAULT 'system',
          actor_id TEXT,
          actor_label TEXT NOT NULL DEFAULT 'System',
          target_type TEXT,
          target_id TEXT,
          result TEXT NOT NULL DEFAULT 'success',
          ip_address TEXT,
          metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS audit_logs_type_created_idx ON audit_logs (event_type, created_at);
        CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at);

        CREATE TABLE IF NOT EXISTS bot_host_settings (
          id TEXT PRIMARY KEY,
          env_encrypted TEXT,
          auto_start BOOLEAN NOT NULL DEFAULT FALSE,
          rebuilder_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS discord_requests (
          id TEXT PRIMARY KEY,
          ticket_code TEXT NOT NULL UNIQUE,
          category TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          discord_user_id TEXT NOT NULL,
          discord_username TEXT NOT NULL,
          discord_tag TEXT NOT NULL,
          discord_avatar_url TEXT,
          guild_id TEXT NOT NULL,
          channel_id TEXT NOT NULL,
          channel_name TEXT,
          subject TEXT NOT NULL,
          details TEXT NOT NULL,
          extra_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
          messages JSONB NOT NULL DEFAULT '[]'::jsonb,
          reviewed_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS discord_requests_status_idx ON discord_requests (status);
        CREATE INDEX IF NOT EXISTS discord_requests_category_idx ON discord_requests (category);
        CREATE INDEX IF NOT EXISTS discord_requests_user_idx ON discord_requests (discord_user_id);

        CREATE TABLE IF NOT EXISTS telegram_bot_settings (
          id TEXT PRIMARY KEY,
          env_encrypted TEXT,
          auto_start BOOLEAN NOT NULL DEFAULT TRUE,
          config JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS telegram_bot_state (
          id TEXT PRIMARY KEY,
          state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          id TEXT PRIMARY KEY,
          app_name TEXT NOT NULL DEFAULT 'Naero',
          website_url TEXT NOT NULL DEFAULT 'https://naero.cyou',
          maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
          maintenance_message TEXT NOT NULL DEFAULT 'Naero is undergoing scheduled maintenance. Please check back shortly.',
          allow_registrations BOOLEAN NOT NULL DEFAULT TRUE,
          require_email_verification BOOLEAN NOT NULL DEFAULT FALSE,
          session_ttl_hours INTEGER NOT NULL DEFAULT 720,
          api_rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
          loader_default_endpoint TEXT NOT NULL DEFAULT 'https://naero.cyou/api/loader',
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS integration_secrets (
          id TEXT PRIMARY KEY,
          integration TEXT NOT NULL,
          key_name TEXT NOT NULL,
          label TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'credential',
          encrypted_value TEXT NOT NULL,
          masked_preview TEXT NOT NULL,
          is_secret BOOLEAN NOT NULL DEFAULT TRUE,
          metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS integration_secrets_provider_key_idx ON integration_secrets (integration, key_name);
        CREATE INDEX IF NOT EXISTS integration_secrets_integration_idx ON integration_secrets (integration);

        CREATE TABLE IF NOT EXISTS integration_statuses (
          provider TEXT PRIMARY KEY,
          configured BOOLEAN NOT NULL DEFAULT FALSE,
          connected BOOLEAN NOT NULL DEFAULT FALSE,
          status_message TEXT NOT NULL DEFAULT 'Not checked',
          latency_ms INTEGER,
          last_checked_at TIMESTAMPTZ,
          details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS media_assets (
          id TEXT PRIMARY KEY,
          original_name TEXT NOT NULL,
          stored_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          category TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          storage_provider TEXT NOT NULL DEFAULT 'local',
          storage_path TEXT,
          uploaded_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          uploaded_by_label TEXT NOT NULL DEFAULT 'Admin',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS media_assets_category_idx ON media_assets (category);
        CREATE INDEX IF NOT EXISTS media_assets_created_idx ON media_assets (created_at);

        CREATE TABLE IF NOT EXISTS support_emails (
          id TEXT PRIMARY KEY,
          recipient_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          recipient_email TEXT NOT NULL,
          recipient_username TEXT,
          from_email TEXT NOT NULL,
          reply_to_email TEXT,
          category TEXT NOT NULL DEFAULT 'SUPPORT',
          subject TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          message_label TEXT NOT NULL DEFAULT 'MESSAGE',
          message_body TEXT NOT NULL,
          note_label TEXT,
          note_body TEXT,
          provider TEXT NOT NULL DEFAULT 'resend',
          status TEXT NOT NULL DEFAULT 'sent',
          provider_message_id TEXT,
          error_message TEXT,
          sent_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          sent_by_label TEXT NOT NULL DEFAULT 'Admin',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS support_emails_recipient_idx ON support_emails (recipient_email);
        CREATE INDEX IF NOT EXISTS support_emails_created_idx ON support_emails (created_at);
        CREATE INDEX IF NOT EXISTS support_emails_status_idx ON support_emails (status);

        CREATE TABLE IF NOT EXISTS bot_key_links (
          owner_key TEXT PRIMARY KEY,
          platform TEXT NOT NULL,
          platform_user_id TEXT NOT NULL,
          user_tag TEXT,
          session_id TEXT NOT NULL,
          sealed_session_token TEXT NOT NULL,
          handoff_token_hash TEXT NOT NULL,
          plan_id TEXT NOT NULL,
          plan_name TEXT NOT NULL,
          duration_hours INTEGER NOT NULL,
          active_url TEXT NOT NULL,
          is_dynamic_lootlabs BOOLEAN NOT NULL DEFAULT FALSE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS bot_key_links_handoff_hash_idx ON bot_key_links (handoff_token_hash);
        CREATE INDEX IF NOT EXISTS bot_key_links_session_idx ON bot_key_links (session_id);
        CREATE INDEX IF NOT EXISTS bot_key_links_expires_idx ON bot_key_links (expires_at);

        CREATE TABLE IF NOT EXISTS hosted_scripts (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          content TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'text/plain; charset=utf-8',
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          is_protected BOOLEAN NOT NULL DEFAULT FALSE,
          is_obfuscated BOOLEAN NOT NULL DEFAULT FALSE,
          size_bytes INTEGER NOT NULL,
          checksum TEXT NOT NULL,
          hit_count INTEGER NOT NULL DEFAULT 0,
          last_accessed_at TIMESTAMPTZ,
          author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          author_label TEXT NOT NULL DEFAULT 'Admin',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE hosted_scripts ADD COLUMN IF NOT EXISTS is_protected BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE hosted_scripts ADD COLUMN IF NOT EXISTS is_obfuscated BOOLEAN NOT NULL DEFAULT FALSE;
        CREATE UNIQUE INDEX IF NOT EXISTS hosted_scripts_slug_idx ON hosted_scripts (slug);
        CREATE INDEX IF NOT EXISTS hosted_scripts_created_idx ON hosted_scripts (created_at);
        CREATE INDEX IF NOT EXISTS hosted_scripts_enabled_idx ON hosted_scripts (enabled);

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL DEFAULT 'system',
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          action_url TEXT,
          created_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_by_label TEXT NOT NULL DEFAULT 'System',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS notifications_target_user_idx ON notifications (target_user_id);
        CREATE INDEX IF NOT EXISTS notifications_type_idx ON notifications (type);
        CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications (created_at);

        CREATE TABLE IF NOT EXISTS notification_reads (
          id TEXT PRIMARY KEY,
          notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          read_at TIMESTAMPTZ,
          dismissed BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS notification_reads_unique_idx ON notification_reads (notification_id, user_id);
        CREATE INDEX IF NOT EXISTS notification_reads_user_idx ON notification_reads (user_id);

        CREATE TABLE IF NOT EXISTS pastes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          language TEXT NOT NULL DEFAULT 'luau',
          visibility TEXT NOT NULL DEFAULT 'public',
          raw_slug TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ,
          views INTEGER NOT NULL DEFAULT 0,
          copy_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE UNIQUE INDEX IF NOT EXISTS pastes_raw_slug_idx ON pastes (raw_slug);
        CREATE INDEX IF NOT EXISTS pastes_user_id_idx ON pastes (user_id);
        CREATE INDEX IF NOT EXISTS pastes_visibility_idx ON pastes (visibility);
        CREATE INDEX IF NOT EXISTS pastes_language_idx ON pastes (language);
        CREATE INDEX IF NOT EXISTS pastes_created_at_idx ON pastes (created_at);
        CREATE INDEX IF NOT EXISTS pastes_expires_at_idx ON pastes (expires_at);

        CREATE TABLE IF NOT EXISTS paste_reports (
          id TEXT PRIMARY KEY,
          paste_id TEXT NOT NULL REFERENCES pastes(id) ON DELETE CASCADE,
          reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          reason TEXT NOT NULL,
          details TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS paste_reports_paste_id_idx ON paste_reports (paste_id);
        CREATE INDEX IF NOT EXISTS paste_reports_created_at_idx ON paste_reports (created_at);

        DO $$
        DECLARE
          tbl TEXT;
          tables TEXT[] := ARRAY[
            'users', 'admin_roles', 'sessions', 'otp_codes', 'password_resets',
            'license_keys', 'access_plans', 'access_keys', 'verification_sessions',
            'verification_checkpoints', 'checkpoint_events', 'key_claims',
            'lootlabs_settings', 'loader_versions', 'loader_settings',
            'analytics_events', 'audit_logs', 'bot_host_settings', 'discord_requests',
            'telegram_bot_settings', 'telegram_bot_state', 'app_settings',
            'integration_secrets', 'integration_statuses', 'media_assets', 'support_emails',
            'bot_key_links', 'hosted_scripts', 'notifications', 'notification_reads',
            'pastes', 'paste_reports'
          ];
        BEGIN
          FOREACH tbl IN ARRAY tables LOOP
            BEGIN
              EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
            EXCEPTION WHEN insufficient_privilege THEN
              NULL;
            END;
          END LOOP;
        END $$;
      `);
      postgresUnavailableReason = null;
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}

// Local preview fallback store used ONLY when DATABASE_URL is not configured yet
export interface LocalNotificationRecord {
  id: string;
  type: string;
  title: string;
  message: string;
  targetUserId: string | null;
  actionUrl: string | null;
  createdByAdminId: string | null;
  createdByLabel: string;
  createdAt: string;
}

export interface LocalNotificationReadRecord {
  id: string;
  notificationId: string;
  userId: string;
  readAt: string | null;
  dismissed: boolean;
  createdAt: string;
}

export interface LocalStoreShape {
  users: Array<
    Omit<UserRecord, 'createdAt' | 'updatedAt' | 'lastActiveAt'> & {
      status?: string;
      lastActiveAt?: string | null;
      createdAt: string;
      updatedAt: string;
    }
  >;
  sessions: Array<Omit<SessionRecord, 'expiresAt' | 'createdAt'> & { expiresAt: string; createdAt: string }>;
  otpCodes: Array<Omit<OtpRecord, 'expiresAt' | 'createdAt'> & { expiresAt: string; createdAt: string }>;
  passwordResets: Array<Omit<PasswordResetRecord, 'expiresAt' | 'createdAt'> & { expiresAt: string; createdAt: string }>;
  licenseKeys: Array<Omit<LicenseKeyRecord, 'expiresAt' | 'createdAt'> & { expiresAt: string; createdAt: string }>;
  notifications?: LocalNotificationRecord[];
  notificationReads?: LocalNotificationReadRecord[];
  nextOtpId: number;
  nextResetId: number;
  fortress?: Record<string, unknown>;
}

const LOCAL_STORE_PATH = path.resolve(process.cwd(), '.naero-preview-store.json');

export function readLocalStore(): LocalStoreShape {
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as LocalStoreShape;
      return {
        users: parsed.users ?? [],
        sessions: parsed.sessions ?? [],
        otpCodes: parsed.otpCodes ?? [],
        passwordResets: parsed.passwordResets ?? [],
        licenseKeys: parsed.licenseKeys ?? [],
        notifications: parsed.notifications ?? [],
        notificationReads: parsed.notificationReads ?? [],
        nextOtpId: parsed.nextOtpId ?? 1,
        nextResetId: parsed.nextResetId ?? 1,
        fortress: parsed.fortress,
      };
    }
  } catch {
    // fallback to clean state
  }
  return {
    users: [],
    sessions: [],
    otpCodes: [],
    passwordResets: [],
    licenseKeys: [],
    notifications: [],
    notificationReads: [],
    nextOtpId: 1,
    nextResetId: 1,
  };
}

export function writeLocalStore(data: LocalStoreShape): void {
  fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

export const dbStore = {
  async isUsernameAvailable(username: string): Promise<boolean> {
    const normalized = username.trim().toLowerCase();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(eq(sql`lower(${schema.users.username})`, normalized))
          .limit(1);
        return rows.length === 0;
      });
    }
    const store = readLocalStore();
    return !store.users.some((u) => u.username.toLowerCase() === normalized);
  },

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select()
          .from(schema.users)
          .where(eq(sql`lower(${schema.users.email})`, normalized))
          .limit(1);
        return rows[0] ?? null;
      });
    }
    const store = readLocalStore();
    const match = store.users.find((u) => u.email.toLowerCase() === normalized);
    return match
      ? {
          ...match,
          status: match.status || 'active',
          lastActiveAt: match.lastActiveAt ? new Date(match.lastActiveAt) : null,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async findUserByIdentifier(identifier: string): Promise<UserRecord | null> {
    const normalized = identifier.trim().toLowerCase();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select()
          .from(schema.users)
          .where(
            normalized.includes('@')
              ? eq(sql`lower(${schema.users.email})`, normalized)
              : eq(sql`lower(${schema.users.username})`, normalized)
          )
          .limit(1);
        return rows[0] ?? null;
      });
    }
    const store = readLocalStore();
    const match = store.users.find((u) =>
      normalized.includes('@')
        ? u.email.toLowerCase() === normalized
        : u.username.toLowerCase() === normalized
    );
    return match
      ? {
          ...match,
          status: match.status || 'active',
          lastActiveAt: match.lastActiveAt ? new Date(match.lastActiveAt) : null,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async findUserById(id: string): Promise<UserRecord | null> {
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
        return rows[0] ?? null;
      });
    }
    const store = readLocalStore();
    const match = store.users.find((u) => u.id === id);
    return match
      ? {
          ...match,
          status: match.status || 'active',
          lastActiveAt: match.lastActiveAt ? new Date(match.lastActiveAt) : null,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async findUserByDiscordId(discordId: string): Promise<UserRecord | null> {
    const cleanId = discordId.trim();
    if (!cleanId) return null;
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.discordId, cleanId))
          .limit(1);
        return rows[0] ?? null;
      });
    }
    const store = readLocalStore();
    const match = store.users.find((u) => u.discordId === cleanId);
    return match
      ? {
          ...match,
          status: match.status || 'active',
          lastActiveAt: match.lastActiveAt ? new Date(match.lastActiveAt) : null,
          createdAt: new Date(match.createdAt),
          updatedAt: new Date(match.updatedAt),
        }
      : null;
  },

  async updateUserDiscordProfile(
    userId: string,
    discordId: string,
    profile: Record<string, unknown>
  ): Promise<void> {
    const cleanId = discordId.trim();
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        // Ensure a Discord ID belongs to at most one user row
        await db
          .update(schema.users)
          .set({ discordId: null, discordProfile: null, updatedAt: now })
          .where(and(eq(schema.users.discordId, cleanId), sql`${schema.users.id} <> ${userId}`));
        await db
          .update(schema.users)
          .set({ discordId: cleanId, discordProfile: profile, updatedAt: now })
          .where(eq(schema.users.id, userId));
      });
      return;
    }
    const store = readLocalStore();
    for (const u of store.users) {
      if (u.id !== userId && u.discordId === cleanId) {
        u.discordId = null;
        u.discordProfile = null;
        u.updatedAt = now.toISOString();
      }
    }
    const target = store.users.find((u) => u.id === userId);
    if (target) {
      target.discordId = cleanId;
      target.discordProfile = profile;
      target.updatedAt = now.toISOString();
      writeLocalStore(store);
    }
  },

  async updateUserProfileCustomization(
    userId: string,
    customization: Record<string, unknown> | null
  ): Promise<void> {
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.users)
          .set({ profileCustomization: customization, updatedAt: now })
          .where(eq(schema.users.id, userId));
      });
      return;
    }
    const store = readLocalStore();
    const target = store.users.find((u) => u.id === userId);
    if (target) {
      target.profileCustomization = customization;
      target.updatedAt = now.toISOString();
      writeLocalStore(store);
    }
  },

  async createUser(input: {
    username: string;
    email: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const id = crypto.randomUUID();
    const cleanUsername = input.username.trim();
    const cleanEmail = input.email.trim().toLowerCase();
    const now = new Date();

    if (getDatabaseUrl()) {
      try {
        return await withPostgresRetry(async (db) => {
          const inserted = await db
            .insert(schema.users)
            .values({
              id,
              username: cleanUsername.toLowerCase(),
              displayUsername: cleanUsername,
              email: cleanEmail,
              emailVerified: false,
              passwordHash: input.passwordHash,
              role: 'member',
              status: 'active',
              lastActiveAt: now,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          return inserted[0];
        });
      } catch (err: unknown) {
        const pgErr = unwrapPostgresError(err);
        if (pgErr?.code === '23505') {
          const hint = `${pgErr.constraint || ''} ${pgErr.detail || ''} ${pgErr.message || ''}`.toLowerCase();
          if (hint.includes('username')) {
            throw new UniqueConstraintError('username', 'Username already taken.');
          }
          if (hint.includes('email')) {
            throw new UniqueConstraintError('email', 'An account with this email already exists.');
          }
          throw new UniqueConstraintError('unknown', 'Account credentials already exist.');
        }
        throw err;
      }
    }

    const store = readLocalStore();
    if (store.users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      throw new UniqueConstraintError('username', 'Username already taken.');
    }
    if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new UniqueConstraintError('email', 'An account with this email already exists.');
    }
    const record: UserRecord = {
      id,
      username: cleanUsername.toLowerCase(),
      displayUsername: cleanUsername,
      email: cleanEmail,
      emailVerified: false,
      passwordHash: input.passwordHash,
      role: 'member',
      status: 'active',
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    };
    store.users.push({
      ...record,
      lastActiveAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    writeLocalStore(store);
    return record;
  },

  async markUserEmailVerified(email: string): Promise<UserRecord | null> {
    const cleanEmail = email.trim().toLowerCase();
    const now = new Date();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const updated = await db
          .update(schema.users)
          .set({ emailVerified: true, lastActiveAt: now, updatedAt: now })
          .where(eq(sql`lower(${schema.users.email})`, cleanEmail))
          .returning();
        return updated[0] ?? null;
      });
    }
    const store = readLocalStore();
    const user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) return null;
    user.emailVerified = true;
    user.lastActiveAt = now.toISOString();
    user.updatedAt = now.toISOString();
    writeLocalStore(store);
    return {
      ...user,
      status: user.status || 'active',
      lastActiveAt: now,
      createdAt: new Date(user.createdAt),
      updatedAt: now,
    };
  },

  async updateUserPassword(userId: string, passwordHash: string): Promise<void> {
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.users)
          .set({ passwordHash, updatedAt: now })
          .where(eq(schema.users.id, userId));
      });
      return;
    }
    const store = readLocalStore();
    const user = store.users.find((u) => u.id === userId);
    if (user) {
      user.passwordHash = passwordHash;
      user.updatedAt = now.toISOString();
      writeLocalStore(store);
    }
  },

  async setUserRole(userId: string, role: string): Promise<void> {
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.users)
          .set({ role, updatedAt: now })
          .where(eq(schema.users.id, userId));
      });
      return;
    }
    const store = readLocalStore();
    const user = store.users.find((u) => u.id === userId);
    if (user) {
      user.role = role;
      user.updatedAt = now.toISOString();
      writeLocalStore(store);
    }
  },

  async createSession(input: {
    userId: string;
    tokenHash: string;
    authProvider?: 'discord' | 'email' | null;
    expiresAt: Date;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<SessionRecord> {
    const id = crypto.randomUUID();
    const now = new Date();
    const authProvider = input.authProvider ?? null;
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const inserted = await db
          .insert(schema.sessions)
          .values({
            id,
            userId: input.userId,
            tokenHash: input.tokenHash,
            authProvider,
            expiresAt: input.expiresAt,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
            createdAt: now,
          })
          .returning();
        return inserted[0];
      });
    }
    const store = readLocalStore();
    const session: SessionRecord = {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      authProvider,
      expiresAt: input.expiresAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      createdAt: now,
    };
    store.sessions.push({
      ...session,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    });
    writeLocalStore(store);
    return session;
  },

  async findActiveSession(tokenHash: string): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const now = new Date();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select()
          .from(schema.sessions)
          .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
          .where(and(eq(schema.sessions.tokenHash, tokenHash), gt(schema.sessions.expiresAt, now)))
          .limit(1);
        if (!rows[0]) return null;
        return { session: rows[0].sessions, user: rows[0].users };
      });
    }
    const store = readLocalStore();
    const session = store.sessions.find(
      (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now.getTime()
    );
    if (!session) return null;
    const user = store.users.find((u) => u.id === session.userId);
    if (!user) return null;
    return {
      session: {
        ...session,
        expiresAt: new Date(session.expiresAt),
        createdAt: new Date(session.createdAt),
      },
      user: {
        ...user,
        status: user.status || 'active',
        lastActiveAt: user.lastActiveAt ? new Date(user.lastActiveAt) : null,
        createdAt: new Date(user.createdAt),
        updatedAt: new Date(user.updatedAt),
      },
    };
  },

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash));
      });
      return;
    }
    const store = readLocalStore();
    store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash);
    writeLocalStore(store);
  },

  async deleteSessionsForUser(userId: string): Promise<void> {
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
      });
      return;
    }
    const store = readLocalStore();
    store.sessions = store.sessions.filter((s) => s.userId !== userId);
    writeLocalStore(store);
  },

  async refreshSessionExpiry(sessionId: string, newExpiresAt: Date): Promise<void> {
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.sessions)
          .set({ expiresAt: newExpiresAt })
          .where(eq(schema.sessions.id, sessionId));
      });
      return;
    }
    const store = readLocalStore();
    const session = store.sessions.find((s) => s.id === sessionId);
    if (session) {
      session.expiresAt = newExpiresAt.toISOString();
      writeLocalStore(store);
    }
  },

  async touchUserLastActive(userId: string): Promise<void> {
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.users)
          .set({ lastActiveAt: now, updatedAt: now })
          .where(eq(schema.users.id, userId));
      });
      return;
    }
    const store = readLocalStore();
    const user = store.users.find((u) => u.id === userId);
    if (user) {
      user.lastActiveAt = now.toISOString();
      writeLocalStore(store);
    }
  },

  async listActiveSessionsForAdmin(filterUserId?: string): Promise<
    Array<{
      id: string;
      userId: string;
      username: string;
      email: string;
      role: string;
      ipAddress: string | null;
      userAgent: string | null;
      expiresAt: Date;
      createdAt: Date;
    }>
  > {
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const whereClause = filterUserId
        ? and(gt(schema.sessions.expiresAt, now), eq(schema.sessions.userId, filterUserId))
        : gt(schema.sessions.expiresAt, now);
      const rows = await db
        .select({
          id: schema.sessions.id,
          userId: schema.sessions.userId,
          username: schema.users.displayUsername,
          email: schema.users.email,
          role: schema.users.role,
          ipAddress: schema.sessions.ipAddress,
          userAgent: schema.sessions.userAgent,
          expiresAt: schema.sessions.expiresAt,
          createdAt: schema.sessions.createdAt,
        })
        .from(schema.sessions)
        .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
        .where(whereClause)
        .orderBy(desc(schema.sessions.createdAt))
        .limit(100);
      return rows;
    }
    const store = readLocalStore();
    return store.sessions
      .filter((s) => {
        if (new Date(s.expiresAt).getTime() <= now.getTime()) return false;
        if (filterUserId && s.userId !== filterUserId) return false;
        return true;
      })
      .map((s) => {
        const u = store.users.find((user) => user.id === s.userId);
        return {
          id: s.id,
          userId: s.userId,
          username: u?.displayUsername || 'Unknown',
          email: u?.email || '',
          role: u?.role || 'member',
          ipAddress: s.ipAddress ?? null,
          userAgent: s.userAgent ?? null,
          expiresAt: new Date(s.expiresAt),
          createdAt: new Date(s.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  },

  async revokeSessionById(sessionId: string, restrictToUserId?: string): Promise<boolean> {
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const condition = restrictToUserId
        ? and(eq(schema.sessions.id, sessionId), eq(schema.sessions.userId, restrictToUserId))
        : eq(schema.sessions.id, sessionId);
      const deleted = await db.delete(schema.sessions).where(condition).returning();
      return deleted.length > 0;
    }
    const store = readLocalStore();
    const before = store.sessions.length;
    store.sessions = store.sessions.filter(
      (s) => !(s.id === sessionId && (!restrictToUserId || s.userId === restrictToUserId))
    );
    if (store.sessions.length !== before) {
      writeLocalStore(store);
      return true;
    }
    return false;
  },

  async revokeOtherSessionsForUser(userId: string, keepSessionId: string): Promise<number> {
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const deleted = await db
        .delete(schema.sessions)
        .where(and(eq(schema.sessions.userId, userId), sql`${schema.sessions.id} <> ${keepSessionId}`))
        .returning();
      return deleted.length;
    }
    const store = readLocalStore();
    const before = store.sessions.length;
    store.sessions = store.sessions.filter((s) => !(s.userId === userId && s.id !== keepSessionId));
    if (store.sessions.length !== before) {
      writeLocalStore(store);
    }
    return before - store.sessions.length;
  },

  async createOtpCode(input: {
    email: string;
    codeHash: string;
    purpose: string;
    expiresAt: Date;
  }): Promise<void> {
    const cleanEmail = input.email.trim().toLowerCase();
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db.transaction(async (tx) => {
          await tx
            .update(schema.otpCodes)
            .set({ used: true })
            .where(
              and(
                eq(sql`lower(${schema.otpCodes.email})`, cleanEmail),
                eq(schema.otpCodes.purpose, input.purpose),
                eq(schema.otpCodes.used, false)
              )
            );
          await tx.insert(schema.otpCodes).values({
            email: cleanEmail,
            codeHash: input.codeHash,
            purpose: input.purpose,
            attempts: 0,
            maxAttempts: 5,
            used: false,
            expiresAt: input.expiresAt,
            createdAt: now,
          });
        });
      });
      return;
    }
    const store = readLocalStore();
    for (const existing of store.otpCodes) {
      if (existing.email.toLowerCase() === cleanEmail && existing.purpose === input.purpose && !existing.used) {
        existing.used = true;
      }
    }
    store.otpCodes.push({
      id: store.nextOtpId++,
      email: cleanEmail,
      codeHash: input.codeHash,
      purpose: input.purpose,
      attempts: 0,
      maxAttempts: 5,
      used: false,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    });
    writeLocalStore(store);
  },

  async getLatestActiveOtp(email: string, purpose: string): Promise<OtpRecord | null> {
    const cleanEmail = email.trim().toLowerCase();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const rows = await db
          .select()
          .from(schema.otpCodes)
          .where(
            and(
              eq(sql`lower(${schema.otpCodes.email})`, cleanEmail),
              eq(schema.otpCodes.purpose, purpose),
              eq(schema.otpCodes.used, false)
            )
          )
          .orderBy(desc(schema.otpCodes.createdAt))
          .limit(1);
        return rows[0] ?? null;
      });
    }
    const store = readLocalStore();
    const matches = store.otpCodes
      .filter((o) => o.email.toLowerCase() === cleanEmail && o.purpose === purpose && !o.used)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const top = matches[0];
    return top
      ? { ...top, expiresAt: new Date(top.expiresAt), createdAt: new Date(top.createdAt) }
      : null;
  },

  async incrementOtpAttempts(otpId: number): Promise<void> {
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db
          .update(schema.otpCodes)
          .set({ attempts: sql`${schema.otpCodes.attempts} + 1` })
          .where(eq(schema.otpCodes.id, otpId));
      });
      return;
    }
    const store = readLocalStore();
    const otp = store.otpCodes.find((o) => o.id === otpId);
    if (otp) {
      otp.attempts += 1;
      writeLocalStore(store);
    }
  },

  async markOtpUsed(otpId: number): Promise<void> {
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db.update(schema.otpCodes).set({ used: true }).where(eq(schema.otpCodes.id, otpId));
      });
      return;
    }
    const store = readLocalStore();
    const otp = store.otpCodes.find((o) => o.id === otpId);
    if (otp) {
      otp.used = true;
      writeLocalStore(store);
    }
  },

  async createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    const now = new Date();
    if (getDatabaseUrl()) {
      await withPostgresRetry(async (db) => {
        await db.transaction(async (tx) => {
          await tx
            .update(schema.passwordResets)
            .set({ used: true })
            .where(and(eq(schema.passwordResets.userId, input.userId), eq(schema.passwordResets.used, false)));
          await tx.insert(schema.passwordResets).values({
            userId: input.userId,
            tokenHash: input.tokenHash,
            used: false,
            expiresAt: input.expiresAt,
            createdAt: now,
          });
        });
      });
      return;
    }
    const store = readLocalStore();
    for (const item of store.passwordResets) {
      if (item.userId === input.userId && !item.used) {
        item.used = true;
      }
    }
    store.passwordResets.push({
      id: store.nextResetId++,
      userId: input.userId,
      tokenHash: input.tokenHash,
      used: false,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    });
    writeLocalStore(store);
  },

  async consumePasswordReset(tokenHash: string): Promise<PasswordResetRecord | null> {
    const now = new Date();
    if (getDatabaseUrl()) {
      return withPostgresRetry(async (db) => {
        const updated = await db
          .update(schema.passwordResets)
          .set({ used: true })
          .where(
            and(
              eq(schema.passwordResets.tokenHash, tokenHash),
              eq(schema.passwordResets.used, false),
              gt(schema.passwordResets.expiresAt, now)
            )
          )
          .returning();
        return updated[0] ?? null;
      });
    }
    const store = readLocalStore();
    const reset = store.passwordResets.find(
      (r) =>
        r.tokenHash === tokenHash &&
        !r.used &&
        new Date(r.expiresAt).getTime() > now.getTime()
    );
    if (!reset) return null;
    reset.used = true;
    writeLocalStore(store);
    return {
      ...reset,
      expiresAt: new Date(reset.expiresAt),
      createdAt: new Date(reset.createdAt),
    };
  },

  async createLicenseKey(input: {
    userId: string | null;
    guestId: string | null;
    keyValue: string;
    tier: string;
    expiresAt: Date;
  }): Promise<LicenseKeyRecord> {
    const id = crypto.randomUUID();
    const now = new Date();
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const inserted = await db
        .insert(schema.licenseKeys)
        .values({
          id,
          userId: input.userId,
          guestId: input.guestId,
          keyValue: input.keyValue,
          tier: input.tier,
          status: 'active',
          hwidBound: false,
          expiresAt: input.expiresAt,
          createdAt: now,
        })
        .returning();
      return inserted[0];
    }
    const store = readLocalStore();
    const record: LicenseKeyRecord = {
      id,
      userId: input.userId,
      guestId: input.guestId,
      keyValue: input.keyValue,
      tier: input.tier,
      status: 'active',
      hwidBound: false,
      expiresAt: input.expiresAt,
      createdAt: now,
    };
    store.licenseKeys.unshift({
      ...record,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    });
    writeLocalStore(store);
    return record;
  },

  async listLicenseKeys(owner: { userId?: string; guestId?: string }): Promise<LicenseKeyRecord[]> {
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      if (owner.userId) {
        return await db
          .select()
          .from(schema.licenseKeys)
          .where(eq(schema.licenseKeys.userId, owner.userId))
          .orderBy(desc(schema.licenseKeys.createdAt))
          .limit(20);
      }
      if (owner.guestId) {
        return await db
          .select()
          .from(schema.licenseKeys)
          .where(eq(schema.licenseKeys.guestId, owner.guestId))
          .orderBy(desc(schema.licenseKeys.createdAt))
          .limit(20);
      }
      return [];
    }
    const store = readLocalStore();
    return store.licenseKeys
      .filter((k) =>
        owner.userId ? k.userId === owner.userId : owner.guestId ? k.guestId === owner.guestId : false
      )
      .slice(0, 20)
      .map((k) => ({
        ...k,
        expiresAt: new Date(k.expiresAt),
        createdAt: new Date(k.createdAt),
      }));
  },

  async findLicenseKeyByValue(keyValue: string): Promise<LicenseKeyRecord | null> {
    const clean = keyValue.trim().toUpperCase();
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const rows = await db
        .select()
        .from(schema.licenseKeys)
        .where(eq(schema.licenseKeys.keyValue, clean))
        .limit(1);
      return rows[0] ?? null;
    }
    const store = readLocalStore();
    const match = store.licenseKeys.find((k) => k.keyValue === clean);
    return match
      ? {
          ...match,
          expiresAt: new Date(match.expiresAt),
          createdAt: new Date(match.createdAt),
        }
      : null;
  },

  async revokeLicenseKey(id: string, owner: { userId?: string; guestId?: string }): Promise<boolean> {
    const db = getDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const condition = owner.userId
        ? and(eq(schema.licenseKeys.id, id), eq(schema.licenseKeys.userId, owner.userId))
        : owner.guestId
          ? and(eq(schema.licenseKeys.id, id), eq(schema.licenseKeys.guestId, owner.guestId))
          : undefined;
      if (!condition) return false;
      const updated = await db
        .update(schema.licenseKeys)
        .set({ status: 'revoked' })
        .where(condition)
        .returning();
      return updated.length > 0;
    }
    const store = readLocalStore();
    const match = store.licenseKeys.find(
      (k) =>
        k.id === id &&
        ((owner.userId && k.userId === owner.userId) || (owner.guestId && k.guestId === owner.guestId))
    );
    if (!match) return false;
    match.status = 'revoked';
    writeLocalStore(store);
    return true;
  },
};
