import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ViteDevServer } from 'vite';
import {
  clearPostgresError,
  dbStore,
  formatDatabaseErrorMessage,
  getDatabaseDiagnostics,
  getDatabaseUrl,
  getPool,
  getPostgresError,
  isPermanentPostgresError,
  isPostgresActive,
  markPostgresUnavailable,
  probePostgresConnection,
  UniqueConstraintError,
} from './src/db/index.ts';
import { ensureFortressSeeded, fortressStore } from './src/db/fortress-store.ts';
import { recordLoaderHeartbeat } from './src/lib/loader-telemetry.ts';
import { sanitizeProfileCustomization } from './src/lib/profileCustomization.ts';
import {
  apiCorsMiddleware,
  attachSessionMiddleware,
  clearAuthCookie,
  createRateLimiter,
  evaluatePasswordStrength,
  generateOtpCode,
  generateSessionToken,
  getAuthBaseUrl,
  getAuthSecretStatus,
  hashOtpCode,
  hashPassword,
  hashSessionToken,
  isEmailConfiguredAdmin,
  isHttpsRequest,
  maskEmail,
  parseCookies,
  requireAdminMiddleware,
  requireAuthMiddleware,
  sanitizePublicUser,
  SESSION_COOKIE_NAME,
  SESSION_PROVIDER_COOKIE_NAME,
  setAuthCookie,
  sha256Hex,
  validateEmailFormat,
  validatePasswordPolicy,
  validateUsernameFormat,
  verifyMutationOrigin,
  verifyPassword,
  type AuthenticatedRequest,
} from './src/lib/auth.ts';
import { autoStartBotIfConfigured, getActiveDiscordBotCredentials, getHostedBotSnapshot, stopHostedBot } from './src/lib/bot-host.ts';
import {
  consumeDiscordOAuthState,
  createDiscordOAuthState,
  deleteAuthProviderForSession,
  DISCORD_STATE_COOKIE_NAME,
  fetchDiscordIdentityWithSupabase,
  fetchDiscordIdentityWithToken,
  findUserIdByDiscordId,
  getAuthProviderForSession,
  getClaimedDiscordKeys,
  getDiscordOAuthConfig,
  getDiscordProfileForUser,
  renderDiscordPopupCallbackHtml,
  renderSupabaseDiscordHashCallbackHtml,
  saveDiscordProfileLink,
  setAuthProviderForSession,
  setLastAuthProviderForUser,
  verifyDiscordMemberWithBot,
  type DiscordUserIdentity,
} from './src/lib/discord-oauth.ts';
import type { DiscordProfileSummary } from './src/types/naero.ts';
import {
  autoStartTelegramBotIfConfigured,
  stopHostedTelegramBot,
} from './src/lib/telegram-host.ts';
import { obfuscateWithCipher } from './src/lib/cipher-obfuscator.ts';
import { sendPasswordResetEmail, sendVerificationOtpEmail } from './src/lib/email.ts';
import { createFortressAdminRouter, createPublicAccessRouter } from './src/lib/fortress-routes.ts';
import { createPublicRbxBridgeRouter } from './src/lib/rbx-bridge.ts';
import { createMcpRouter } from './src/lib/rbx-bridge-mcp.ts';
import { createMcpOAuthRouter } from './src/lib/mcp-oauth.ts';
import { createPastebinRouter } from './src/lib/pastebin-routes.ts';
import { pastebinStore } from './src/db/pastebin-store.ts';
import { generateSecureAccessKey, getEncryptionStatus } from './src/lib/fortress-security.ts';
import { classifyLoaderRequest, renderProtectedLoaderHtml } from './src/lib/loader-protection.ts';
import { buildLoaderManifest } from './src/lib/loader-integrity.ts';
import {
  fetchPublishedLoaderFromSupabase,
  hydrateSupabaseRuntimeFromVault,
  relayPublishedLoaderFromEdge,
  resolveSupabaseRuntimeConfig,
} from './src/lib/supabase-loader-sync.ts';
import {
  deleteMediaAsset,
  findMediaAssetById,
  ingestMediaStreamUpload,
  listMediaAssets,
  streamMediaResponse,
} from './src/lib/media-host.ts';
import { getPopularRobloxGames } from './src/lib/roblox.ts';
import {
  GAME_LOADER_ENDPOINTS,
  RESERVED_API_SLUGS,
  TOOL_LOADER_ENDPOINTS,
  findLoaderEndpointBySlug,
  getLoaderRoutePathForGame,
  normalizeEndpointSlug,
  type LoaderEndpointSpec,
} from './src/lib/loaderEndpoints.ts';
import {
  getTurnstileHealthStatus,
  getTurnstilePublicConfig,
  requireTurnstileMiddleware,
} from './src/lib/turnstile.ts';

function resolvePublicLoaderEndpoint(
  req: express.Request,
  configuredEndpoint?: string | null
): { fullEndpoint: string; displayEndpoint: string; edgeUrl: string | null } {
  const edgeUrl = process.env['NAERO_EDGE_LOADER_URL']?.trim() || null;
  const trimmedConfigured = (configuredEndpoint || '').trim();
  const isCustomConfigured =
    Boolean(trimmedConfigured) && trimmedConfigured !== 'https://naero.cyou/api/loader';

  const fwdHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') || req.get('host') || '';
  const fwdProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'https';
  const isLocalHost =
    !fwdHost ||
    fwdHost.startsWith('localhost') ||
    fwdHost.startsWith('127.0.0.1') ||
    fwdHost.startsWith('0.0.0.0');

  const railwayDomain = (process.env['RAILWAY_PUBLIC_DOMAIN'] || '').trim();

  let chosen = '';
  if (isCustomConfigured) {
    chosen = trimmedConfigured;
  } else if (edgeUrl) {
    chosen = edgeUrl;
  } else if (!isLocalHost) {
    chosen = `${fwdProto === 'http' ? 'http' : 'https'}://${fwdHost}/api/loader`;
  } else if (railwayDomain) {
    chosen = `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}/api/loader`;
  } else {
    chosen = trimmedConfigured || 'https://naero.cyou/api/loader';
  }

  const fullEndpoint = chosen.startsWith('http') ? chosen : `https://${chosen}`;
  const displayEndpoint = fullEndpoint.replace(/^https?:\/\//i, '');
  return { fullEndpoint, displayEndpoint, edgeUrl };
}

const app = express();
const envPort = process.env['PORT'];
const nginxPort = process.env['NGINX_PORT'];
const rawPort =
  envPort && envPort !== nginxPort
    ? Number(envPort)
    : Number(process.env['DEFAULT_APP_PORT'] || 3000);
const PORT =
  Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3000;

app.set('trust proxy', true);

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const defaultJsonParser = express.json({ limit: '256kb' });
const botProfileJsonParser = express.json({ limit: '10mb' });

const loaderSourceJsonParser = express.json({ limit: '64mb' });

app.use((req, res, next) => {
  if (req.path === '/api/fortress/media/upload') {
    // Raw binary stream handles up to 100 MB directly without JSON buffering
    next();
    return;
  }
  const isLoaderSourceWrite =
    (req.method === 'POST' && req.path === '/api/fortress/loader/draft') ||
    (req.method === 'PUT' &&
      /^\/api\/fortress\/loader\/[^/]+$/.test(req.path) &&
      req.path !== '/api/fortress/loader/settings' &&
      req.path !== '/api/fortress/loader/test');
  if (isLoaderSourceWrite) {
    // Allow up to 20 MB UTF-8 loader scripts with JSON escaping overhead.
    loaderSourceJsonParser(req, res, next);
    return;
  }
  if (
    req.path === '/api/fortress/obfuscate' ||
    req.path === '/api/fortress/hosting' ||
    /^\/api\/fortress\/hosting\/[^/]+$/.test(req.path)
  ) {
    // Allow up to 20 MB UTF-8 scripts with JSON escaping overhead for obfuscation and hosting.
    loaderSourceJsonParser(req, res, next);
    return;
  }
  if (req.path === '/api/fortress/bot/profile') {
    botProfileJsonParser(req, res, next);
  } else {
    defaultJsonParser(req, res, next);
  }
});
app.use('/api', apiCorsMiddleware);
app.use('/api', verifyMutationOrigin);
app.use('/api', attachSessionMiddleware);

const authLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'auth' });
const otpResendLimiter = createRateLimiter({ windowMs: 60_000, max: 3, keyPrefix: 'otp-resend' });
const usernameCheckLimiter = createRateLimiter({ windowMs: 60_000, max: 45, keyPrefix: 'uname' });
const loaderLimiter = createRateLimiter({ windowMs: 60_000, max: 25, keyPrefix: 'loader-exec' });
const browserCheckLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'browser-check' });

const BROWSER_CHECK_COOKIE_NAME = 'naero_browser_check';
const BROWSER_CHECK_TTL_MS = 6 * 60 * 60 * 1000;

function createBrowserCheckCookieValue(): string {
  const exp = String(Date.now() + BROWSER_CHECK_TTL_MS);
  const nonce = crypto.randomBytes(12).toString('hex');
  const sig = hashSessionToken(`browser-check:${exp}:${nonce}`);
  return `${exp}.${nonce}.${sig}`;
}

function hasValidBrowserCheckCookie(req: Request): boolean {
  const raw = parseCookies(req)[BROWSER_CHECK_COOKIE_NAME];
  if (!raw || typeof raw !== 'string') return false;
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  if (!/^\d{10,16}$/.test(expStr) || !/^[a-f0-9]{16,64}$/i.test(nonce) || !/^[a-f0-9]{64}$/i.test(sig)) {
    return false;
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now()) {
    return false;
  }
  const expected = Buffer.from(hashSessionToken(`browser-check:${expStr}:${nonce}`), 'hex');
  const actual = Buffer.from(sig, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// Fast liveness endpoints for Railway / Cloudflare / Cloud Run / load balancers (< 1ms)
app.get(['/health', '/healthz'], (_req, res) => {
  res.status(200).json({ ok: true, status: 'listening' });
});

// Health endpoint (sanitized — never exposes secrets or connection strings; capped DB probe to avoid 502 timeouts)
app.get('/api/health', async (_req, res) => {
  const dbDiag = getDatabaseDiagnostics();
  const supaCfg = resolveSupabaseRuntimeConfig();
  const activeUrl = getDatabaseUrl() || '';
  const probe = activeUrl
    ? await Promise.race([
        probePostgresConnection(),
        new Promise<{ configured: boolean; connected: boolean; latencyMs: number; error: string }>((resolve) =>
          setTimeout(
            () =>
              resolve({
                configured: true,
                connected: false,
                latencyMs: 2500,
                error: 'PostgreSQL health probe timed out (still starting or unreachable).',
              }),
            2500
          )
        ),
      ])
    : { configured: false, connected: false, latencyMs: 0, error: null };
  const databaseActive = probe.connected || isPostgresActive();
  const databaseMode = !databaseActive
    ? 'preview-store'
    : dbDiag.provider === 'supabase'
      ? 'supabase-postgres'
      : 'postgres';

  const authStatus = getAuthSecretStatus();
  const encryptionStatus = getEncryptionStatus();
  const turnstileStatus = getTurnstileHealthStatus();
  const missingSecurityEnvVars: string[] = [];
  if (!activeUrl) missingSecurityEnvVars.push('SUPABASE_DATABASE_URL (or DATABASE_URL)');
  if (!authStatus.persistentEnvConfigured) missingSecurityEnvVars.push('AUTH_SECRET');
  if (!encryptionStatus.dedicatedEncryptionKey && !encryptionStatus.configured) {
    missingSecurityEnvVars.push('FORTRESS_ENCRYPTION_KEY');
  }
  if (!turnstileStatus.secretKeyConfigured) missingSecurityEnvVars.push('TURNSTILE_SECRET_KEY');
  if (!turnstileStatus.siteKeyConfigured) missingSecurityEnvVars.push('TURNSTILE_SITE_KEY');

  const appSettings = await fortressStore.getAppSettings().catch(() => null);

  res.json({
    ok: true,
    expectedBackend: 'supabase',
    databaseMode,
    databaseProvider: dbDiag.provider,
    databaseSourceEnvVar: dbDiag.sourceEnvVar,
    databasePoolerMode: dbDiag.poolerMode,
    postgresConfigured: Boolean(activeUrl),
    databaseConnected: probe.connected,
    databaseError: probe.error ?? getPostgresError(),
    supabaseConfigured: supaCfg.configured,
    supabaseUrlConfigured: Boolean(supaCfg.supabaseUrl),
    supabaseStorageConfigured: supaCfg.configured,
    supabaseProjectRef: supaCfg.projectRef,
    emailConfigured: Boolean(process.env['RESEND_API_KEY']?.trim()),
    authSecretConfigured: authStatus.persistentEnvConfigured,
    encryptionKeyConfigured: encryptionStatus.configured,
    turnstileConfigured: turnstileStatus.configured,
    turnstileSecretKeyConfigured: turnstileStatus.secretKeyConfigured,
    turnstileSiteKeyConfigured: turnstileStatus.siteKeyConfigured,
    missingSecurityEnvVars,
    maintenanceMode: Boolean(appSettings?.maintenanceMode),
  });
});

// Public non-sensitive app configuration
// Public live status endpoint for /status (sanitized — never exposes secrets, PIDs, or connection strings)
app.get('/api/status', async (_req, res) => {
  const activeUrl = getDatabaseUrl() || '';
  const probe = activeUrl
    ? await Promise.race([
        probePostgresConnection(),
        new Promise<{ configured: boolean; connected: boolean; latencyMs: number; error: string }>((resolve) =>
          setTimeout(
            () =>
              resolve({
                configured: true,
                connected: false,
                latencyMs: 2000,
                error: 'Database probe timed out.',
              }),
            2000
          )
        ),
      ])
    : { configured: false, connected: false, latencyMs: 0, error: null };

  const dbActive = probe.connected || isPostgresActive();
  let maintenanceMode = false;
  let loaderVersion = '1.0.0';
  let botStatus: 'operational' | 'degraded' | 'offline' = 'offline';
  let botUptimeSeconds = 0;
  let botDetail = 'Bot offline or unconfigured';

  try {
    const appSettings = await fortressStore.getAppSettings();
    maintenanceMode = Boolean(appSettings?.maintenanceMode);
  } catch {
    // Non-fatal fallback
  }

  try {
    const activeLoader = await fortressStore.getPublishedLoader();
    if (activeLoader?.version) {
      loaderVersion = activeLoader.version;
    }
  } catch {
    // Non-fatal fallback
  }

  try {
    const botSnap = await getHostedBotSnapshot();
    if (botSnap.status === 'online') {
      botStatus = 'operational';
      botUptimeSeconds = botSnap.uptimeSeconds || 0;
      botDetail = 'Connected to Discord gateway';
    } else if (botSnap.status === 'starting' || botSnap.status === 'restarting') {
      botStatus = 'degraded';
      botDetail = 'Starting up';
    } else {
      botStatus = 'offline';
      botDetail = 'Not currently running';
    }
  } catch {
    botStatus = 'offline';
    botDetail = 'Status unavailable';
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    maintenanceMode,
    services: {
      api: {
        status: maintenanceMode ? 'degraded' : 'operational',
        detail: maintenanceMode ? 'Maintenance mode enabled' : 'Responding normally',
      },
      database: {
        status: dbActive ? 'operational' : activeUrl ? 'degraded' : 'operational',
        latencyMs: probe.latencyMs || 0,
        detail: dbActive
          ? 'PostgreSQL connected'
          : activeUrl
            ? 'Fallback store active'
            : 'Local store active',
      },
      loader: {
        status: maintenanceMode ? 'degraded' : 'operational',
        version: loaderVersion,
        detail: 'Edge loader active',
      },
      keySystem: {
        status: maintenanceMode ? 'degraded' : 'operational',
        detail: 'Verification & key redemption ready',
      },
      discordBot: {
        status: botStatus,
        uptimeSeconds: botUptimeSeconds,
        detail: botDetail,
      },
    },
  });
});

app.get('/api/app/config', async (_req, res) => {
  const turnstile = getTurnstilePublicConfig();
  try {
    const [settings, savedToggleStyle] = await Promise.all([
      fortressStore.getAppSettings(),
      fortressStore.getUnsealedIntegrationSecret('ui', 'TOGGLE_STYLE').catch(() => null),
    ]);
    const toggleStyle =
      savedToggleStyle === 'minimal' ||
      savedToggleStyle === 'glass' ||
      savedToggleStyle === 'neon_crimson' ||
      savedToggleStyle === 'mechanical' ||
      savedToggleStyle === 'magnetic'
        ? savedToggleStyle
        : 'mechanical';
    res.json({
      appName: settings.appName,
      websiteUrl: settings.websiteUrl,
      maintenanceMode: settings.maintenanceMode,
      maintenanceMessage: settings.maintenanceMessage,
      allowRegistrations: settings.allowRegistrations,
      requireEmailVerification: settings.requireEmailVerification,
      toggleStyle,
      turnstile,
    });
  } catch {
    res.json({
      appName: 'Naero',
      websiteUrl: process.env['APP_URL']?.trim() || '',
      maintenanceMode: false,
      maintenanceMessage: '',
      allowRegistrations: true,
      requireEmailVerification: true,
      toggleStyle: 'mechanical',
      turnstile,
    });
  }
});

// Browser-check gate status (server-verified signed cookie check)
app.get('/api/security/browser-check', browserCheckLimiter, (req, res) => {
  const turnstile = getTurnstilePublicConfig();
  if (!turnstile.enabled) {
    res.json({ verified: true, required: false });
    return;
  }
  const verified = hasValidBrowserCheckCookie(req);
  res.json({ verified, required: true });
});

// Server-side Turnstile verification for the pre-entry browser check overlay
app.post(
  '/api/security/browser-check',
  browserCheckLimiter,
  requireTurnstileMiddleware('browser_check'),
  (req, res) => {
    const tokenValue = createBrowserCheckCookieValue();
    setAuthCookie(res, BROWSER_CHECK_COOKIE_NAME, tokenValue, BROWSER_CHECK_TTL_MS, req);
    res.json({ verified: true });
  }
);

// Roblox popular games with real square 1:1 icons
app.get('/api/roblox/games', async (_req, res) => {
  try {
    const games = await getPopularRobloxGames();
    res.json({ games });
  } catch (err) {
    console.error('Failed to load Roblox games:', err);
    res.status(500).json({ error: 'Unable to load supported games right now.' });
  }
});

// Load an individual Roblox game module & verify readiness
app.post('/api/roblox/games/:id/load', async (req, res) => {
  try {
    const gameId = req.params.id;
    const games = await getPopularRobloxGames();
    const game = games.find((g) => g.id === gameId);
    if (!game) {
      res.status(404).json({ error: 'Requested game module was not found.' });
      return;
    }

    const checksum = sha256Hex(`${game.id}:${game.universeId}:${game.placeId}`).slice(0, 12);
    const { loaderPath: _omitLoaderPath, ...publicGame } = game;
    void _omitLoaderPath;

    res.json({
      ready: true,
      game: publicGame,
      checksum,
      loadedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Failed to load game module:', err);
    res.status(500).json({ error: 'Unable to prepare game module right now.' });
  }
});

// Public Media Host Delivery (supports HTTP 206 Range streaming for audio/video up to 100 MB + Supabase Storage fallback)
app.get('/api/media/:id', async (req, res) => {
  const asset = await findMediaAssetById(req.params.id);
  if (!asset) {
    res.status(404).json({ error: 'Hosted media not found.' });
    return;
  }
  await streamMediaResponse(req, res, asset);
});

app.get('/api/media/:id/:name', async (req, res) => {
  const asset = await findMediaAssetById(req.params.id);
  if (!asset) {
    res.status(404).json({ error: 'Hosted media not found.' });
    return;
  }
  await streamMediaResponse(req, res, asset);
});

// Fortress Admin Media Host (List, 100 MB Stream Upload, Delete)
app.get('/api/fortress/media', requireAdminMiddleware, async (_req: AuthenticatedRequest, res) => {
  res.json(await listMediaAssets());
});

app.post(
  '/api/fortress/media/upload',
  requireAdminMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const outcome = await ingestMediaStreamUpload(req, {
        id: req.currentUser?.id ?? null,
        label: req.currentUser?.displayUsername || 'Admin',
      });
      if (!outcome.ok) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await fortressStore.recordAuditLog({
        eventType: 'admin_settings_changed',
        actorType: 'admin',
        actorId: req.currentUser?.id ?? null,        actorLabel: req.currentUser?.displayUsername || 'Admin',
        targetType: 'media_asset',
        targetId: outcome.item.id,
        result: 'success',
        metadata: {
          filename: outcome.item.originalName,
          mimeType: outcome.item.mimeType,
          sizeBytes: outcome.item.sizeBytes,
          storageProvider: outcome.item.storageProvider || 'local',
        },
      });
      res.status(201).json({ item: outcome.item });
    } catch (err) {
      console.error('Media upload failed:', err);
      res.status(500).json({ error: 'Failed to process media upload.' });
    }
  }
);

app.delete('/api/fortress/media/:id', requireAdminMiddleware, async (req: AuthenticatedRequest, res) => {
  const removed = await deleteMediaAsset(req.params.id);
  if (!removed) {
    res.status(404).json({ error: 'Hosted media item not found.' });
    return;
  }
  await fortressStore.recordAuditLog({
    eventType: 'admin_settings_changed',
    actorType: 'admin',
    actorId: req.currentUser?.id ?? null,
    actorLabel: req.currentUser?.displayUsername || 'Admin',
    targetType: 'media_asset',
    targetId: removed.id,
    result: 'success',
    metadata: { action: 'delete', filename: removed.originalName },
  });
  res.json({ deleted: true, id: removed.id });
});

// Mount Fortress public verification/access/claim/validator/postback and admin routers
app.use(createMcpOAuthRouter());
app.use('/api', createPublicAccessRouter());
app.use('/api', createPublicRbxBridgeRouter());
app.use('/api', createMcpRouter());
app.use('/api/fortress', createFortressAdminRouter());
app.use('/api/pastes', createPastebinRouter());

const hostedObfuscatedCache = new Map<string, { payload: string; byteLength: number }>();
const HOSTED_OBF_CACHE_MAX_BYTES = 48 * 1024 * 1024;
let hostedObfCacheBytes = 0;

function getHostedObfuscatedPayload(script: {
  id: string;
  checksum: string;
  content: string;
}): { payload: string; byteLength: number } {
  const cacheKey = `${script.id}:${script.checksum}`;
  const cached = hostedObfuscatedCache.get(cacheKey);
  if (cached) {
    hostedObfuscatedCache.delete(cacheKey);
    hostedObfuscatedCache.set(cacheKey, cached);
    return cached;
  }

  const result = obfuscateWithCipher(script.content, {
    preset: 'extreme',
    version: script.checksum.slice(0, 8),
    robloxGuard: true,
    includeAsciiBanner: true,
  });
  const payload = result.code;
  const byteLength = Buffer.byteLength(payload, 'utf8');

  if (byteLength <= HOSTED_OBF_CACHE_MAX_BYTES) {
    while (
      hostedObfCacheBytes + byteLength > HOSTED_OBF_CACHE_MAX_BYTES &&
      hostedObfuscatedCache.size > 0
    ) {
      const oldestKey = hostedObfuscatedCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = hostedObfuscatedCache.get(oldestKey);
      hostedObfuscatedCache.delete(oldestKey);
      if (oldest) hostedObfCacheBytes -= oldest.byteLength;
    }
    hostedObfuscatedCache.set(cacheKey, { payload, byteLength });
    hostedObfCacheBytes += byteLength;
  }

  return { payload, byteLength };
}

// Public raw Lua / text hosting endpoint (serves custom slugs from Fortress HOSTING tab)
app.all(['/raw/:slug', '/api/raw/:slug'], async (req, res) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Naero-Executor');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).send('-- Method not allowed');
    return;
  }

  try {
    const rawParam = String(req.params.slug || '').trim();
    const lowerParam = rawParam.toLowerCase();
    const cleaned = rawParam.replace(/\.(lua|luau|txt|js|ts|html|css|py|json|java|cpp|cs|php|sql|sh)$/i, '');
    const lowerCleaned = cleaned.toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(lowerCleaned)) {
      res.status(404).send('Not found');
      return;
    }

    // Check Pastebin raw slug first (case-sensitive slug match, exact raw content only)
    const pasteMatch =
      (await pastebinStore.findPasteByRawSlug(rawParam)) ??
      (cleaned !== rawParam ? await pastebinStore.findPasteByRawSlug(cleaned) : null);
    if (pasteMatch) {
      if (pasteMatch.expired) {
        res.status(410).send('This paste has expired.');
        return;
      }
      if (pasteMatch.paste.visibility === 'private') {
        await new Promise<void>((resolve) => {
          attachSessionMiddleware(req as AuthenticatedRequest, res, () => resolve());
        });
        const viewerId = (req as AuthenticatedRequest).currentUser?.id ?? null;
        if (!viewerId || viewerId !== pasteMatch.paste.userId) {
          res.status(403).send('Forbidden: this paste is private.');
          return;
        }
      }
      const rawContent = pasteMatch.paste.content;
      const rawBytes = Buffer.byteLength(rawContent, 'utf8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Cache-Control',
        pasteMatch.paste.visibility === 'private' || pasteMatch.paste.expiresAt
          ? 'no-store, no-cache, must-revalidate, private'
          : 'no-store'
      );
      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(rawBytes));
        res.status(200).end();
        return;
      }
      void pastebinStore.incrementViews(pasteMatch.paste.id).catch(() => {});
      res.status(200).send(rawContent);
      return;
    }

    let script = await fortressStore.getHostedScriptBySlug(lowerParam);
    if (!script && lowerCleaned !== lowerParam) {
      script = await fortressStore.getHostedScriptBySlug(lowerCleaned);
    }

    if (!script || !script.enabled) {
      res.status(404).send(script && !script.enabled ? '-- This script is currently disabled.' : '-- Not found');
      return;
    }

    if (script.isProtected) {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Vary', 'User-Agent, Accept');
      const verdict = classifyLoaderRequest(req);
      if (verdict.kind === 'browser-html') {
        const fwdHost =
          (typeof req.headers['x-forwarded-host'] === 'string'
            ? req.headers['x-forwarded-host'].split(',')[0].trim()
            : '') || req.get('host') || '';
        const fwdProto =
          typeof req.headers['x-forwarded-proto'] === 'string'
            ? req.headers['x-forwarded-proto'].split(',')[0].trim()
            : req.protocol || 'https';
        const endpointUrl = fwdHost
          ? `${fwdProto === 'http' ? 'http' : 'https'}://${fwdHost}/raw/${encodeURIComponent(script.slug)}`
          : `https://naero.cyou/raw/${encodeURIComponent(script.slug)}`;
        res
          .status(403)
          .type('html')
          .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
          .set('Pragma', 'no-cache')
          .set('X-Robots-Tag', 'noindex, nofollow')
          .send(
            renderProtectedLoaderHtml({
              loadstring: `loadstring(game:HttpGet("${endpointUrl}"))()`,
              endpointUrl,
              version: script.checksum.slice(0, 8),
            })
          );
        return;
      }
      if (verdict.kind === 'blocked-fetch') {
        res
          .status(403)
          .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
          .set('Pragma', 'no-cache')
          .json({ error: verdict.reason });
        return;
      }
    }

    let payload = script.content;
    let byteLength = Buffer.byteLength(payload, 'utf8');
    if (script.isObfuscated) {
      const obf = getHostedObfuscatedPayload(script);
      payload = obf.payload;
      byteLength = obf.byteLength;
      res.setHeader('X-Naero-Protected', 'cipher-extreme');
    }

    if (req.method === 'GET') {
      void fortressStore.incrementHostedScriptHit(script.id).catch(() => {});
      res.status(200).send(payload);
      return;
    }

    res.setHeader('Content-Length', String(byteLength));
    res.status(200).end();
  } catch (err) {
    console.error('[Naero Raw Host] Error serving slug:', err);
    res.status(500).send('-- Unable to load hosted script right now.');
  }
});

// Official Naero protected loader endpoint (serves Railway/Postgres + Supabase REST/Edge server-side)
app.all(['/api/loader', '/api/loader.lua'], async (req, res) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Naero-Key, X-Naero-Executor');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Vary', 'User-Agent, Accept');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const pgActive = isPostgresActive();
    const [localPublished, localSettings, supaRemote] = await Promise.all([
      pgActive ? fortressStore.getPublishedLoader() : Promise.resolve(null),
      pgActive
        ? fortressStore.getLoaderSettings()
        : Promise.resolve({
            id: 'default',
            publicEndpoint: 'https://naero.cyou/api/loader',
            requireValidKey: false,
            autoObfuscate: true,
            minLoaderVersion: '1.0.0',
            contentType: 'text/plain',
            updatedByAdminId: null,
            updatedAt: new Date(),
          }),
      fetchPublishedLoaderFromSupabase().catch(() => null),
    ]);

    const useSupabaseFallback =
      !pgActive &&
      Boolean(supaRemote?.version?.code) &&
      (!localPublished || localPublished.id === 'loader-v1-0-0');

    const publishedVersion = useSupabaseFallback
      ? supaRemote?.version?.version || '1.0.0'
      : localPublished?.version || supaRemote?.version?.version || '1.0.0';
    const effectiveCode = useSupabaseFallback
      ? supaRemote?.version?.code || ''
      : localPublished?.code || supaRemote?.version?.code || '';
    const effectiveChecksum = useSupabaseFallback
      ? supaRemote?.version?.checksum || localPublished?.checksum || null
      : localPublished?.checksum || supaRemote?.version?.checksum || null;
    const effectiveSettings = {
      ...localSettings,
      ...(supaRemote?.settings && !pgActive ? supaRemote.settings : {}),
    };

    const { fullEndpoint, displayEndpoint, edgeUrl } = resolvePublicLoaderEndpoint(
      req,
      effectiveSettings.publicEndpoint
    );
    const loadstring = `loadstring(game:HttpGet("${fullEndpoint}"))()`;

    // Safe public metadata / signed manifest queries (NEVER return Lua source)
    if (req.method === 'GET' && req.query.format === 'manifest') {
      const manifest = buildLoaderManifest({
        version: publishedVersion || '1.0.0',
        minLoaderVersion: effectiveSettings.minLoaderVersion || '1.0.0',
        requireValidKey: Boolean(effectiveSettings.requireValidKey),
        autoObfuscate: effectiveSettings.autoObfuscate !== false,
        checksum: effectiveChecksum,
        sourceCode: effectiveCode,
        endpointUrl: fullEndpoint,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(manifest);
      return;
    }

    if (req.method === 'GET' && req.query.format === 'json') {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        url: displayEndpoint,
        loadstring,
        version: publishedVersion || '1.0.0',
        checksum: effectiveChecksum,
        edgeUrl,
      });
      return;
    }

    const verdict = classifyLoaderRequest(req);
    if (verdict.kind === 'browser-html') {
      res
        .status(403)
        .type('html')
        .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
        .set('Pragma', 'no-cache')
        .set('X-Robots-Tag', 'noindex, nofollow')
        .send(
          renderProtectedLoaderHtml({
            loadstring,
            endpointUrl: fullEndpoint,
            version: publishedVersion || '1.0.0',
          })
        );
      return;
    }

    if (verdict.kind === 'blocked-fetch') {
      await fortressStore
        .recordAnalyticsEvent({
          eventType: 'loader_request_fail',
          statusCode: 403,
          metadata: { reason: 'non_executor_blocked', method: req.method },
        })
        .catch(() => {});
      res
        .status(403)
        .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
        .set('Pragma', 'no-cache')
        .json({ error: verdict.reason });
      return;
    }

    // Fail closed for executor Lua delivery when neither Postgres nor Supabase has a loader source
    if (!pgActive && !effectiveCode && !edgeUrl) {
      res
        .status(503)
        .type('text/plain')
        .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
        .send('-- Naero Loader unavailable: database not configured\nreturn nil\n');
      return;
    }

    // Apply anti-scraping rate limit to verified executor requests
    await new Promise<void>((resolve) => {
      loaderLimiter(req, res, () => resolve());
      if (res.headersSent) resolve();
    });
    if (res.headersSent) return;

    const providedKey =
      (typeof req.query.key === 'string' && req.query.key) ||
      (req.headers['x-naero-key'] as string) ||
      '';

    if (effectiveSettings.requireValidKey) {
      if (!providedKey) {
        await fortressStore
          .recordAnalyticsEvent({
            eventType: 'loader_request_fail',
            statusCode: 401,
            metadata: { reason: 'key_required' },
          })
          .catch(() => {});
        res.status(401).type('text/plain').send('-- Naero Loader: valid license key required\nreturn nil\n');
        return;
      }
      const check = await fortressStore.validateLuaKey({
        rawKey: providedKey,
        consumeUse: req.query.format !== 'version' && req.query.format !== 'update',
      });
      if (!check.valid) {
        await fortressStore
          .recordAnalyticsEvent({
            eventType: 'loader_request_fail',
            statusCode: 403,
            metadata: { reason: check.status },
          })
          .catch(() => {});
        res.status(403).type('text/plain').send(`-- Naero Loader: ${check.status}\nreturn nil\n`);
        return;
      }
    }

    const version = publishedVersion || '1.0.0';

    // Existing executor sessions poll these lightweight endpoints for newly published code.
    if (req.query.format === 'version') {
      recordLoaderHeartbeat(req, providedKey || undefined);
      res
        .status(200)
        .type('application/json')
        .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
        .json({ version, checksum: effectiveChecksum });
      return;
    }
    if (req.query.format === 'update') {
      recordLoaderHeartbeat(req, providedKey || undefined);
      const updateSource =
        effectiveCode ||
        `-- Naero Unified Loader (${displayEndpoint})\nlocal Naero = { Version = "${version}", Endpoint = "${fullEndpoint}" }\nreturn Naero\n`;
      const updatePayload =
        effectiveSettings.autoObfuscate !== false
          ? obfuscateWithCipher(updateSource, { preset: 'extreme', version, robloxGuard: true }).code
          : updateSource;
      res
        .status(200)
        .type(effectiveSettings.contentType || 'text/plain')
        .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
        .set('Pragma', 'no-cache')
        .set('X-Naero-Version', version)
        .send(updatePayload);
      return;
    }

    let payload = '';
    let sourceLabel = 'database';

    if (!effectiveCode && edgeUrl) {
      const relayed = await relayPublishedLoaderFromEdge({ providedKey: providedKey || undefined });
      if (relayed.ok && relayed.code) {
        payload = relayed.code;
        sourceLabel = 'supabase_edge_relay';
      }
    }

    if (!payload) {
      const rawCode =
        effectiveCode ||
        `-- Naero Unified Loader (${displayEndpoint})\nlocal Naero = { Version = "${version}", Endpoint = "${fullEndpoint}" }\nreturn Naero\n`;
      payload =
        effectiveSettings.autoObfuscate !== false
          ? obfuscateWithCipher(rawCode, { preset: 'extreme', version, robloxGuard: true }).code
          : rawCode;
      if (supaRemote?.version?.code && !localPublished?.code) {
        sourceLabel = 'supabase_rest';
      }
    }

    // The bootstrap keeps running sessions subscribed to published loader versions.
    // Re-executing a new version is intentionally isolated in a task so the polling loop survives.
    const liveFwdHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') || req.get('host') || '';
    const liveFwdProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'https';
    const liveEndpoint = liveFwdHost
      ? `${liveFwdProto === 'http' ? 'http' : 'https'}://${liveFwdHost}${req.path}`
      : fullEndpoint;
    const liveKeySuffix = providedKey ? '&key=' + encodeURIComponent(providedKey) : '';
    const luaQuote = (value: string) => JSON.stringify(value);
    const liveBootstrap = [
      '-- Naero live loader bootstrap · published v' + version,
      'local __naeroHttp = game:GetService("HttpService")',
      'local __naeroEndpoint = ' + luaQuote(liveEndpoint),
      'local __naeroVersion = ' + luaQuote(version),
      'local __naeroChecksum = ' + luaQuote(effectiveChecksum || ''),
      'local __naeroKey = ' + luaQuote(liveKeySuffix),
      'local function __naeroRun(__source)',
      '  local __fn, __err = (loadstring or load)(__source)',
      '  if not __fn then warn("[Naero] Update compile failed: " .. tostring(__err)); return false end',
      '  task.spawn(function() local __ok, __runErr = pcall(__fn); if not __ok then warn("[Naero] Loader runtime error: " .. tostring(__runErr)) end end)',
      '  return true',
      'end',
      '__naeroRun(' + luaQuote(payload) + ')',
      'if not _G.__NAERO_LIVE_UPDATE_RUNNING then',
      '  _G.__NAERO_LIVE_UPDATE_RUNNING = true',
      '  task.spawn(function()',
      '    while task.wait(2) do',
      '      local __ok, __body = pcall(function() return game:HttpGet(__naeroEndpoint .. "?format=version" .. __naeroKey) end)',
      '      if __ok then',
      '        local __decodedOk, __data = pcall(function() return __naeroHttp:JSONDecode(__body) end)',
      '        if __decodedOk and type(__data) == "table" and type(__data.version) == "string" and #__data.version > 0 and #__data.version <= 64 and (__data.version ~= __naeroVersion or (type(__data.checksum) == "string" and __data.checksum or "") ~= __naeroChecksum) then',
      '          local __updateOk, __update = pcall(function() return game:HttpGet(__naeroEndpoint .. "?format=update" .. __naeroKey) end)',
      '          if __updateOk and type(__update) == "string" and #__update > 0 and #__update < 67108864 then',
      '            if __naeroRun(__update) then __naeroVersion = __data.version; __naeroChecksum = (type(__data.checksum) == "string" and __data.checksum) or ""; print("[Naero] Live updated to v" .. __naeroVersion) end',
      '          end',
      '        end',
      '      end',
      '    end',
      '  end)',
      'end',
    ].join('\n');
    payload =
      effectiveSettings.autoObfuscate !== false
        ? obfuscateWithCipher(liveBootstrap, { preset: 'extreme', version, robloxGuard: true }).code
        : liveBootstrap;

    recordLoaderHeartbeat(req, providedKey || undefined);

    await fortressStore
      .recordAnalyticsEvent({
        eventType: 'loader_request_ok',
        statusCode: 200,
        metadata: {
          format: 'lua',
          version,
          source: sourceLabel,
          protected: effectiveSettings.autoObfuscate !== false ? 'cipher-extreme' : 'raw',
        },
      })
      .catch(() => {});

    const payloadSha256 = sha256Hex(payload);
    const deliveryManifest = buildLoaderManifest({
      version,
      minLoaderVersion: effectiveSettings.minLoaderVersion || '1.0.0',
      requireValidKey: Boolean(effectiveSettings.requireValidKey),
      autoObfuscate: effectiveSettings.autoObfuscate !== false,
      checksum: effectiveChecksum || payloadSha256.slice(0, 16),
      sourceCode: payload,
      endpointUrl: fullEndpoint,
    });

    res
      .type(effectiveSettings.contentType || 'text/plain')
      .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
      .set('Pragma', 'no-cache')
      .set('X-Naero-Version', version)
      .set('X-Naero-Source', sourceLabel)
      .set('X-Naero-Protected', effectiveSettings.autoObfuscate !== false ? 'cipher-extreme' : 'raw')
      .set('X-Naero-Integrity', payloadSha256)
      .set('X-Naero-Signature', deliveryManifest.signature)
      .send(payload);
  } catch (err) {
    console.error('Loader endpoint error:', err);
    await fortressStore
      .recordAnalyticsEvent({
        eventType: 'loader_request_fail',
        statusCode: 500,
        metadata: { reason: 'internal_error' },
      })      .catch(() => {});
    res.status(500).type('text/plain').send('-- Naero Loader unavailable\nreturn nil\n');
  }
});

// Read-only signed release manifest endpoint (never exposes Lua source)
app.get('/api/loader/manifest', async (req, res) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const pgActive = isPostgresActive();
    const [localPublished, localSettings, supaRemote] = await Promise.all([
      pgActive ? fortressStore.getPublishedLoader() : Promise.resolve(null),
      pgActive
        ? fortressStore.getLoaderSettings()
        : Promise.resolve({
            id: 'default',
            publicEndpoint: 'https://naero.cyou/api/loader',
            requireValidKey: false,
            autoObfuscate: true,
            minLoaderVersion: '1.0.0',
            contentType: 'text/plain',
            updatedByAdminId: null,
            updatedAt: new Date(),
          }),
      fetchPublishedLoaderFromSupabase().catch(() => null),
    ]);

    const publishedVersion = localPublished?.version || supaRemote?.version?.version || '1.0.0';
    const effectiveCode = localPublished?.code || supaRemote?.version?.code || '';
    const effectiveChecksum = localPublished?.checksum || supaRemote?.version?.checksum || null;
    const { fullEndpoint } = resolvePublicLoaderEndpoint(req, localSettings.publicEndpoint);

    const manifest = buildLoaderManifest({
      version: publishedVersion,
      minLoaderVersion: localSettings.minLoaderVersion || '1.0.0',
      requireValidKey: Boolean(localSettings.requireValidKey),
      autoObfuscate: localSettings.autoObfuscate !== false,
      checksum: effectiveChecksum,
      sourceCode: effectiveCode,
      endpointUrl: fullEndpoint,
    });
    res.json(manifest);
  } catch (err) {
    console.error('Loader manifest error:', err);
    res.status(500).json({ error: 'Unable to generate loader manifest right now.' });
  }
});

// Live username availability checker (no user info exposed)
app.get('/api/auth/check-username', usernameCheckLimiter, async (req, res) => {
  try {
    const raw = typeof req.query.username === 'string' ? req.query.username : '';
    const format = validateUsernameFormat(raw);
    if (!format.valid) {
      res.json({
        valid: false,
        available: false,
        reason: format.reason || 'Invalid username.',
      });
      return;
    }

    const available = await dbStore.isUsernameAvailable(raw);
    res.json({
      valid: true,
      available,
      reason: available ? 'Username available' : 'Username already taken',
    });
  } catch (err) {
    console.error('Username availability check failed:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to verify username availability.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

async function revokePreviousSession(req: AuthenticatedRequest): Promise<void> {
  if (!req.rawSessionToken) return;
  try {
    const oldHash = hashSessionToken(req.rawSessionToken);
    await dbStore.deleteSessionByTokenHash(oldHash);
    deleteAuthProviderForSession(oldHash);
  } catch {
    // non-fatal cleanup when rotating session across auth providers
  }
}

function resolveUserDiscordProfile(
  user: { id: string; discordProfile?: Record<string, unknown> | null }
): DiscordProfileSummary | null {
  const fromDb = user.discordProfile as DiscordProfileSummary | null | undefined;
  if (fromDb && typeof fromDb.discordId === 'string' && fromDb.discordId) {
    return fromDb;
  }
  return getDiscordProfileForUser(user.id);
}

// Get current session
app.get('/api/auth/session', (req: AuthenticatedRequest, res) => {
  if (!req.currentUser) {
    res.json({ user: null });
    return;
  }
  const discord = resolveUserDiscordProfile(req.currentUser);
  const sessionProvider =
    req.sessionAuthProvider ?? getAuthProviderForSession(req.sessionTokenHash);
  const cookieProviderRaw = parseCookies(req)[SESSION_PROVIDER_COOKIE_NAME];
  const cookieProvider =
    cookieProviderRaw === 'discord' || cookieProviderRaw === 'email' ? cookieProviderRaw : null;
  // Strictly per-session provider resolution so signing in with Email on another tab/device
  // never flips an active Discord session to Email (or vice versa).
  const lastAuthProvider: 'discord' | 'email' =
    sessionProvider ??
    cookieProvider ??
    (discord && req.currentUser.email.endsWith('@users.naero.cyou') ? 'discord' : 'email');
  res.json({
    user: {
      ...sanitizePublicUser(req.currentUser, Boolean(req.isAdmin)),
      ...(lastAuthProvider === 'discord' && discord ? { discord } : {}),
      lastAuthProvider,
    },
  });
});

// Register account + send 6-digit OTP (or immediate session if verification disabled in settings)
app.post('/api/auth/register', authLimiter, requireTurnstileMiddleware('register'), async (req, res) => {
  try {
    const appSettings = await fortressStore.getAppSettings().catch(() => ({
      allowRegistrations: true,
      requireEmailVerification: true,
      sessionTtlHours: 720,
    }));
    if (!appSettings.allowRegistrations) {
      res.status(403).json({ error: 'New account registrations are currently paused by an administrator.' });
      return;
    }

    const { username, email, password, confirmPassword } = req.body ?? {};
    if (
      typeof username !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string'
    ) {
      res.status(400).json({ error: 'Username, email, and password are required.' });
      return;
    }

    const usernameCheck = validateUsernameFormat(username);
    if (!usernameCheck.valid) {
      res.status(400).json({ error: usernameCheck.reason, field: 'username' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.', field: 'email' });
      return;
    }

    if (typeof confirmPassword === 'string' && password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.', field: 'confirmPassword' });
      return;
    }

    const passwordPolicy = validatePasswordPolicy(password, [username.trim(), cleanEmail]);
    if (!passwordPolicy.valid) {
      res.status(400).json({
        error: passwordPolicy.error || 'Please choose a stronger password (8+ characters with letters and numbers/symbols).',
        field: 'password',
      });
      return;
    }

    const isCrossSiteIframe =
      String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';

    const existingEmail = await dbStore.findUserByEmail(cleanEmail);
    if (existingEmail) {
      // If the user previously started registration while email verification was enabled, let them resume cleanly when password matches
      if (!existingEmail.emailVerified && (await verifyPassword(password, existingEmail.passwordHash))) {
        if (!appSettings.requireEmailVerification) {
          const verifiedUser = (await dbStore.markUserEmailVerified(cleanEmail)) ?? existingEmail;
          let isAdmin =
            verifiedUser.role === 'admin' || verifiedUser.role === 'super_admin';
          if (isEmailConfiguredAdmin(cleanEmail)) {
            const adminRole = await fortressStore.grantAdminRole({
              userId: verifiedUser.id,
              role: 'super_admin',
              permissions: ['*'],
              grantedBy: 'env:NAERO_ADMIN_EMAILS',
            });
            isAdmin = Boolean(adminRole?.active);
          }
          const ttlMs = Math.max(1, appSettings.sessionTtlHours) * 60 * 60 * 1000;
          const rawToken = generateSessionToken();
          const tokenHash = hashSessionToken(rawToken);
          await dbStore.createSession({
            userId: verifiedUser.id,
            tokenHash,
            authProvider: 'email',
            expiresAt: new Date(Date.now() + ttlMs),
            ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
            userAgent: req.headers['user-agent'],
          });
          await revokePreviousSession(req);
          setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
          setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
          setAuthProviderForSession(tokenHash, 'email');
          setLastAuthProviderForUser(verifiedUser.id, 'email');
          res.status(200).json({
            requiresVerification: false,
            user: { ...sanitizePublicUser(verifiedUser, isAdmin), lastAuthProvider: 'email' },
            ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
          });
          return;
        }

        const otpCode = generateOtpCode();
        await dbStore.createOtpCode({
          email: cleanEmail,
          codeHash: hashOtpCode(cleanEmail, otpCode),
          purpose: 'email_verification',
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        });
        const emailResult = await sendVerificationOtpEmail({
          to: cleanEmail,
          username: existingEmail.displayUsername,
          code: otpCode,
        });
        const previewAllowed =
          process.env['NODE_ENV'] !== 'production' &&
          (!process.env['RESEND_API_KEY']?.trim() || !emailResult.sent);
        res.status(200).json({
          requiresVerification: true,
          maskedEmail: maskEmail(cleanEmail),
          emailDelivered: emailResult.sent,
          emailProvider: emailResult.provider,
          ...(emailResult.error ? { emailDeliveryError: emailResult.error } : {}),
          ...(previewAllowed ? { previewOtp: otpCode } : {}),
        });
        return;
      }

      res.status(409).json({
        error: 'An account with this email already exists. Try signing in instead.',
        field: 'email',
      });
      return;
    }

    const available = await dbStore.isUsernameAvailable(username);
    if (!available) {
      res.status(409).json({ error: 'Username already taken.', field: 'username' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const createdUser = await dbStore.createUser({
      username: username.trim(),
      email: cleanEmail,
      passwordHash,
    });

    if (!appSettings.requireEmailVerification) {
      const verifiedUser = (await dbStore.markUserEmailVerified(cleanEmail)) ?? createdUser;
      let isAdmin =
        verifiedUser.role === 'admin' || verifiedUser.role === 'super_admin';
      if (isEmailConfiguredAdmin(cleanEmail)) {
        const adminRole = await fortressStore.grantAdminRole({
          userId: verifiedUser.id,
          role: 'super_admin',
          permissions: ['*'],
          grantedBy: 'env:NAERO_ADMIN_EMAILS',
        });
        isAdmin = Boolean(adminRole?.active);
      }

      const ttlMs = Math.max(1, appSettings.sessionTtlHours) * 60 * 60 * 1000;
      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      await dbStore.createSession({
        userId: verifiedUser.id,
        tokenHash,
        authProvider: 'email',
        expiresAt: new Date(Date.now() + ttlMs),
        ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
        userAgent: req.headers['user-agent'],
      });
      await revokePreviousSession(req);
      setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
      setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
      setAuthProviderForSession(tokenHash, 'email');
      setLastAuthProviderForUser(verifiedUser.id, 'email');
      res.status(201).json({
        requiresVerification: false,
        user: { ...sanitizePublicUser(verifiedUser, isAdmin), lastAuthProvider: 'email' },
        ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
      });
      return;
    }

    const otpCode = generateOtpCode();
    await dbStore.createOtpCode({
      email: cleanEmail,
      codeHash: hashOtpCode(cleanEmail, otpCode),
      purpose: 'email_verification',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const emailResult = await sendVerificationOtpEmail({
      to: cleanEmail,
      username: createdUser.displayUsername,
      code: otpCode,
    });

    const previewAllowed =
      process.env['NODE_ENV'] !== 'production' &&
      (!process.env['RESEND_API_KEY']?.trim() || !emailResult.sent);
    res.status(201).json({
      requiresVerification: true,
      maskedEmail: maskEmail(cleanEmail),
      emailDelivered: emailResult.sent,
      emailProvider: emailResult.provider,
      ...(emailResult.error ? { emailDeliveryError: emailResult.error } : {}),
      ...(previewAllowed ? { previewOtp: otpCode } : {}),
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      res.status(409).json({ error: err.message, field: err.field });
      return;
    }
    console.error('Registration error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Registration failed. Please try again.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Verify 6-digit OTP & establish authenticated session
app.post('/api/auth/verify-otp', authLimiter, requireTurnstileMiddleware(['verify_otp', 'resend_otp']), async (req, res) => {
  try {
    const { email, code } = req.body ?? {};
    if (typeof email !== 'string' || typeof code !== 'string') {
      res.status(400).json({ error: 'Email and 6-digit code are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      res.status(400).json({ error: 'Enter a valid 6-digit numeric code.' });
      return;
    }

    const otpRecord = await dbStore.getLatestActiveOtp(cleanEmail, 'email_verification');
    if (!otpRecord) {
      res.status(400).json({ error: 'Verification code is invalid or expired.' });
      return;
    }

    if (new Date(otpRecord.expiresAt).getTime() <= Date.now()) {
      await dbStore.markOtpUsed(otpRecord.id);
      res.status(400).json({ error: 'Verification code has expired. Request a new code.' });
      return;
    }

    if (otpRecord.attempts >= otpRecord.maxAttempts) {
      await dbStore.markOtpUsed(otpRecord.id);
      res.status(429).json({
        error: 'Maximum verification attempts exceeded. Please request a new code.',
      });
      return;
    }

    const candidateHash = hashOtpCode(cleanEmail, cleanCode);
    const expectedBuf = Buffer.from(otpRecord.codeHash, 'hex');
    const actualBuf = Buffer.from(candidateHash, 'hex');
    const matches =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!matches) {
      await dbStore.incrementOtpAttempts(otpRecord.id);
      const remaining = Math.max(0, otpRecord.maxAttempts - (otpRecord.attempts + 1));
      res.status(400).json({
        error:
          remaining > 0
            ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Invalid verification code. Please request a new code.',
      });
      return;
    }

    await dbStore.markOtpUsed(otpRecord.id);
    const verifiedUser = await dbStore.markUserEmailVerified(cleanEmail);
    if (!verifiedUser) {
      res.status(400).json({ error: 'Verification failed.' });
      return;
    }

    let adminRole = await fortressStore.getAdminRoleForUser(verifiedUser.id);
    if (!adminRole && isEmailConfiguredAdmin(verifiedUser.email)) {
      adminRole = await fortressStore.grantAdminRole({
        userId: verifiedUser.id,
        role: 'super_admin',
        permissions: ['*'],
        grantedBy: 'env:NAERO_ADMIN_EMAILS',
      });
    }
    const isAdmin = Boolean(
      adminRole?.active || verifiedUser.role === 'admin' || verifiedUser.role === 'super_admin'
    );

    const appSettings = await fortressStore.getAppSettings();
    const ttlMs = Math.max(1, appSettings.sessionTtlHours) * 60 * 60 * 1000;
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMs);
    await dbStore.createSession({
      userId: verifiedUser.id,
      tokenHash,
      authProvider: 'email',
      expiresAt,
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      userAgent: req.headers['user-agent'],
    });

    await revokePreviousSession(req);
    setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
    setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
    setAuthProviderForSession(tokenHash, 'email');
    setLastAuthProviderForUser(verifiedUser.id, 'email');
    const isCrossSiteIframe =
      String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
    res.json({
      verified: true,
      user: { ...sanitizePublicUser(verifiedUser, isAdmin), lastAuthProvider: 'email' },
      ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
    });
  } catch (err) {
    console.error('OTP verification error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to verify code right now.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});
// Resend 6-digit OTP (non-enumerating + cooldown rate limit)
app.post('/api/auth/resend-otp', otpResendLimiter, requireTurnstileMiddleware(['resend_otp', 'verify_otp']), async (req, res) => {
  try {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !validateEmailFormat(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await dbStore.findUserByEmail(cleanEmail);

    let previewOtp: string | undefined;
    let emailDelivered = false;
    let emailProvider: 'resend' | 'preview' = 'preview';
    let emailDeliveryError: string | undefined;

    if (user && !user.emailVerified) {
      const otpCode = generateOtpCode();
      await dbStore.createOtpCode({
        email: cleanEmail,
        codeHash: hashOtpCode(cleanEmail, otpCode),
        purpose: 'email_verification',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      const emailResult = await sendVerificationOtpEmail({
        to: cleanEmail,
        username: user.displayUsername,
        code: otpCode,
      });
      emailDelivered = emailResult.sent;
      emailProvider = emailResult.provider;
      emailDeliveryError = emailResult.error;
      if (
        process.env['NODE_ENV'] !== 'production' &&
        (!process.env['RESEND_API_KEY']?.trim() || !emailResult.sent)
      ) {
        previewOtp = otpCode;
      }
    }

    res.json({
      message: 'If an unverified account matches this email, a new verification code was issued.',
      maskedEmail: maskEmail(cleanEmail),
      emailDelivered,
      emailProvider,
      ...(emailDeliveryError ? { emailDeliveryError } : {}),
      ...(previewOtp ? { previewOtp } : {}),
    });
  } catch (err) {
    console.error('OTP resend error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to resend verification code.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// First-run administrator setup (available ONLY when zero active admins exist & no FORTRESS_ADMIN_PASSCODE env is set)
app.get('/api/auth/admin-setup', async (_req, res) => {
  try {
    const adminCount = await fortressStore.countActiveAdmins();
    const envConfigured = Boolean(
      process.env['FORTRESS_ADMIN_EMAIL']?.trim() && process.env['FORTRESS_ADMIN_PASSCODE']?.trim()
    );
    const setupRequired = adminCount === 0 && !envConfigured;
    res.json({
      setupRequired,
      ...(setupRequired ? { defaultAdminEmail: 'naeroscripts@gmail.com' } : {}),
    });
  } catch (err) {
    console.error('Admin setup status error:', err);
    res.status(500).json({ error: 'Unable to check administrator setup status.' });
  }
});

app.post('/api/auth/admin-setup', authLimiter, requireTurnstileMiddleware('admin_setup'), async (req, res) => {
  try {
    const adminCount = await fortressStore.countActiveAdmins();
    const envConfigured = Boolean(
      process.env['FORTRESS_ADMIN_EMAIL']?.trim() && process.env['FORTRESS_ADMIN_PASSCODE']?.trim()
    );
    if (adminCount > 0 || envConfigured) {
      res.status(403).json({ error: 'Administrator setup is already completed and locked.' });
      return;
    }

    const { email, password, username } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      res.status(400).json({ error: 'Enter a valid administrator email address.' });
      return;
    }

    const configuredAdminEmails = process.env['NAERO_ADMIN_EMAILS']?.trim();
    if (configuredAdminEmails && !isEmailConfiguredAdmin(cleanEmail)) {
      res.status(403).json({ error: 'Email is not permitted by NAERO_ADMIN_EMAILS.' });
      return;
    }

    if (password.length < 10 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 10 characters long.' });
      return;
    }

    const cleanUsername =
      typeof username === 'string' && username.trim()
        ? username.trim()
        : cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'naero_admin';

    const strength = evaluatePasswordStrength(password, [cleanUsername, cleanEmail]);
    if (strength.score < 2) {
      res.status(400).json({
        error: strength.warning || 'Choose a stronger administrator password.',
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    let user = await dbStore.findUserByEmail(cleanEmail);

    if (!user) {
      let candidateUsername = cleanUsername;
      if (!(await dbStore.isUsernameAvailable(candidateUsername))) {
        candidateUsername = `${cleanUsername.slice(0, 14)}_${crypto.randomBytes(2).toString('hex')}`;
      }
      user = await dbStore.createUser({
        username: candidateUsername,
        email: cleanEmail,
        passwordHash,
      });
    } else {
      await dbStore.updateUserPassword(user.id, passwordHash);
    }

    const verifiedUser = (await dbStore.markUserEmailVerified(cleanEmail)) ?? user;
    await dbStore.setUserRole(verifiedUser.id, 'super_admin');
    await fortressStore.grantAdminRole({
      userId: verifiedUser.id,
      role: 'super_admin',
      permissions: ['*'],
      grantedBy: 'first_run_setup',
    });

    const appSettings = await fortressStore.getAppSettings();
    const ttlMs = Math.max(720, appSettings.sessionTtlHours) * 60 * 60 * 1000;
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    await dbStore.createSession({
      userId: verifiedUser.id,
      tokenHash,
      authProvider: 'email',
      expiresAt: new Date(Date.now() + ttlMs),
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      userAgent: req.headers['user-agent'],
    });

    await fortressStore.recordAuditLog({
      eventType: 'admin_login',
      actorType: 'admin',
      actorId: verifiedUser.id,
      actorLabel: verifiedUser.displayUsername,
      result: 'success',
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      metadata: { role: 'super_admin', source: 'first_run_setup' },
    });

    await revokePreviousSession(req);
    setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
    setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
    setAuthProviderForSession(tokenHash, 'email');
    setLastAuthProviderForUser(verifiedUser.id, 'email');
    const isCrossSiteIframe =
      String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
    res.status(201).json({
      user: {
        ...sanitizePublicUser({ ...verifiedUser, emailVerified: true, role: 'super_admin' }, true),
        lastAuthProvider: 'email',
      },
      ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
    });
  } catch (err) {
    console.error('Admin setup error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to complete administrator setup.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Login with username or email
app.post('/api/auth/login', authLimiter, requireTurnstileMiddleware('login'), async (req, res) => {
  try {
    const { identifier, password, rememberMe } = req.body ?? {};
    if (typeof identifier !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username or email and password are required.' });
      return;
    }

    const cleanIdentifier = identifier.trim().toLowerCase();
    if (!cleanIdentifier || !password) {
      res.status(400).json({ error: 'Username or email and password are required.' });
      return;
    }
    const envAdminEmail = process.env['FORTRESS_ADMIN_EMAIL']?.trim().toLowerCase();
    const envAdminPasscode = process.env['FORTRESS_ADMIN_PASSCODE']?.trim();

    if (envAdminEmail && envAdminPasscode && cleanIdentifier === envAdminEmail) {
      const providedDigest = Buffer.from(sha256Hex(password), 'hex');
      const expectedDigest = Buffer.from(sha256Hex(envAdminPasscode), 'hex');
      const matchesEnvAdmin =
        providedDigest.length === expectedDigest.length &&
        crypto.timingSafeEqual(providedDigest, expectedDigest);

      if (matchesEnvAdmin) {
        let adminUser = await dbStore.findUserByEmail(envAdminEmail);
        if (!adminUser) {
          const passwordHash = await hashPassword(password);
          let baseName = envAdminEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'naero_admin';
          if (!(await dbStore.isUsernameAvailable(baseName))) {
            baseName = `${baseName.slice(0, 14)}_${crypto.randomBytes(2).toString('hex')}`;
          }
          adminUser = await dbStore.createUser({
            username: baseName,
            email: envAdminEmail,
            passwordHash,
          });
        } else if (!(await verifyPassword(password, adminUser.passwordHash))) {
          const passwordHash = await hashPassword(password);
          await dbStore.updateUserPassword(adminUser.id, passwordHash);
        }

        const verifiedAdmin = (await dbStore.markUserEmailVerified(envAdminEmail)) ?? adminUser;
        await dbStore.setUserRole(verifiedAdmin.id, 'super_admin');
        await fortressStore.grantAdminRole({
          userId: verifiedAdmin.id,
          role: 'super_admin',
          permissions: ['*'],
          grantedBy: 'env:FORTRESS_ADMIN_EMAIL',
        });

        const appSettings = await fortressStore.getAppSettings();
        const baseHours = Math.max(1, appSettings.sessionTtlHours);
        const ttlMs = (rememberMe ? Math.max(baseHours, 720) : baseHours) * 60 * 60 * 1000;
        const rawToken = generateSessionToken();
        const tokenHash = hashSessionToken(rawToken);
        await dbStore.createSession({
          userId: verifiedAdmin.id,
          tokenHash,
          authProvider: 'email',
          expiresAt: new Date(Date.now() + ttlMs),
          ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
          userAgent: req.headers['user-agent'],
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_login',
          actorType: 'admin',
          actorId: verifiedAdmin.id,
          actorLabel: verifiedAdmin.displayUsername,
          result: 'success',
          ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
          metadata: { role: 'super_admin', source: 'env_admin_passcode' },
        });

        await revokePreviousSession(req);
        setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
        setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
        setAuthProviderForSession(tokenHash, 'email');
        setLastAuthProviderForUser(verifiedAdmin.id, 'email');
        const isCrossSiteIframe =
          String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
        res.json({
          user: {
            ...sanitizePublicUser({ ...verifiedAdmin, emailVerified: true, role: 'super_admin' }, true),
            lastAuthProvider: 'email',
          },
          ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
        });
        return;
      }
    }

    const user = await dbStore.findUserByIdentifier(identifier);
    if (!user) {
      const adminCount = await fortressStore.countActiveAdmins().catch(() => 1);
      res.status(401).json({
        error:
          adminCount === 0
            ? 'No accounts exist yet on this server. Click Initialize Admin or Create Account first.'
            : 'Invalid username/email or password.',
        ...(adminCount === 0 ? { setupRequired: true } : {}),
      });
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }

    if (!user.emailVerified) {
      const otpCode = generateOtpCode();
      await dbStore.createOtpCode({
        email: user.email,
        codeHash: hashOtpCode(user.email, otpCode),
        purpose: 'email_verification',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      const emailResult = await sendVerificationOtpEmail({
        to: user.email,
        username: user.displayUsername,
        code: otpCode,
      });
      const previewAllowed =
        process.env['NODE_ENV'] !== 'production' &&
        (!process.env['RESEND_API_KEY']?.trim() || !emailResult.sent);
      res.status(403).json({
        requiresVerification: true,
        email: user.email,
        maskedEmail: maskEmail(user.email),
        emailDelivered: emailResult.sent,
        emailProvider: emailResult.provider,
        ...(emailResult.error ? { emailDeliveryError: emailResult.error } : {}),
        error: 'Please verify your email address before signing in.',
        ...(previewAllowed ? { previewOtp: otpCode } : {}),
      });
      return;
    }

    let adminRole = await fortressStore.getAdminRoleForUser(user.id);
    if (!adminRole && user.emailVerified && isEmailConfiguredAdmin(user.email)) {
      adminRole = await fortressStore.grantAdminRole({
        userId: user.id,
        role: 'super_admin',
        permissions: ['*'],
        grantedBy: 'env:NAERO_ADMIN_EMAILS',
      });
    }
    const isAdmin = Boolean(adminRole?.active || user.role === 'admin' || user.role === 'super_admin');

    const appSettings = await fortressStore.getAppSettings();
    const baseHours = Math.max(1, appSettings.sessionTtlHours);
    const ttlMs = (rememberMe ? Math.max(baseHours, 720) : baseHours) * 60 * 60 * 1000;
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    await dbStore.createSession({
      userId: user.id,
      tokenHash,
      authProvider: 'email',
      expiresAt: new Date(Date.now() + ttlMs),
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      userAgent: req.headers['user-agent'],
    });

    if (isAdmin) {
      await fortressStore.recordAuditLog({
        eventType: 'admin_login',
        actorType: 'admin',
        actorId: user.id,
        actorLabel: user.displayUsername,
        result: 'success',
        ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
        metadata: { role: adminRole?.role || user.role },
      });
    }
    await revokePreviousSession(req);
    setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
    setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'email', ttlMs, req);
    setAuthProviderForSession(tokenHash, 'email');
    setLastAuthProviderForUser(user.id, 'email');
    const isCrossSiteIframe =
      String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
    res.json({
      user: {
        ...sanitizePublicUser(user, isAdmin),
        lastAuthProvider: 'email',
      },
      ...(isCrossSiteIframe ? { sessionToken: rawToken } : {}),
    });
  } catch (err) {
    console.error('Login error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Sign in failed. Please try again.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---------------- DISCORD OAUTH 2.0 + BOT MEMBERSHIP, ROLE, PFP & CLAIMED KEYS ----------------
async function generateUniqueDiscordUsername(identity: DiscordUserIdentity): Promise<string> {
  const base = (identity.globalName || identity.username || 'naero_member')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_')
    .slice(0, 15);
  const candidate = base.length >= 3 ? base : `member_${identity.id.slice(-4)}`;
  if (validateUsernameFormat(candidate).valid && (await dbStore.isUsernameAvailable(candidate))) {
    return candidate;
  }
  for (let i = 0; i < 6; i++) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const next = `${candidate.slice(0, 15)}_${suffix}`;
    if (validateUsernameFormat(next).valid && (await dbStore.isUsernameAvailable(next))) {
      return next;
    }
  }
  return `dc_${identity.id.slice(-8)}`;
}

async function finalizeDiscordAuthentication(
  req: AuthenticatedRequest,
  res: Response,
  identity: DiscordUserIdentity,
  userAccessToken?: string | null,
  linkUserId?: string
) {
  const verified = await verifyDiscordMemberWithBot(identity, userAccessToken);
  if (!verified.allowed) {
    return {
      ok: false as const,
      status: 403,
      notInServer: true,
      error: verified.reason || 'Join the Naero Discord server first to sign in.',
    };
  }

  let userRecord = linkUserId ? await dbStore.findUserById(linkUserId) : null;
  if (!userRecord) {
    userRecord = await dbStore.findUserByDiscordId(identity.id);
  }
  if (!userRecord) {
    const linkedUserId = findUserIdByDiscordId(identity.id);
    if (linkedUserId) {
      userRecord = await dbStore.findUserById(linkedUserId);
    }
  }

  const syntheticEmail = `discord_${identity.id}@users.naero.cyou`;
  if (!userRecord && identity.email && validateEmailFormat(identity.email)) {
    const byRealEmail = await dbStore.findUserByEmail(identity.email.trim().toLowerCase());
    if (byRealEmail && byRealEmail.emailVerified) {
      userRecord = byRealEmail;
    }
  }
  if (!userRecord) {
    userRecord = await dbStore.findUserByEmail(syntheticEmail);
  }

  if (userRecord && userRecord.status === 'suspended') {
    return {
      ok: false as const,
      status: 403,
      notInServer: false,
      error: 'This account has been suspended by an administrator.',
    };
  }

  if (!userRecord) {
    const appSettings = await fortressStore.getAppSettings().catch(() => ({ allowRegistrations: true }));
    if (!appSettings.allowRegistrations) {
      return {
        ok: false as const,
        status: 403,
        notInServer: false,
        error: 'New account registrations are currently paused.',
      };
    }

    const username = await generateUniqueDiscordUsername(identity);
    let emailToUse = syntheticEmail;
    if (identity.email && validateEmailFormat(identity.email)) {
      const normalizedDiscordEmail = identity.email.trim().toLowerCase();
      const existingByEmail = await dbStore.findUserByEmail(normalizedDiscordEmail);
      // Never collide with or let an unverified email/password row hijack a Discord sign-in
      if (!existingByEmail) {
        emailToUse = normalizedDiscordEmail;
      }
    }
    const randomPassword = crypto.randomBytes(32).toString('base64url');
    const passwordHash = await hashPassword(randomPassword);
    const created = await dbStore.createUser({
      username,
      email: emailToUse,
      passwordHash,
    });
    userRecord = (await dbStore.markUserEmailVerified(emailToUse)) ?? created;
  } else if (!userRecord.emailVerified) {
    userRecord = (await dbStore.markUserEmailVerified(userRecord.email)) ?? userRecord;
  }

  saveDiscordProfileLink(userRecord.id, verified.profile);
  await dbStore.updateUserDiscordProfile(
    userRecord.id,
    verified.profile.discordId,
    verified.profile as unknown as Record<string, unknown>
  ).catch(() => {});
  setLastAuthProviderForUser(userRecord.id, 'discord');

  let adminRole = await fortressStore.getAdminRoleForUser(userRecord.id);
  if (!adminRole && isEmailConfiguredAdmin(userRecord.email)) {
    adminRole = await fortressStore.grantAdminRole({
      userId: userRecord.id,
      role: 'super_admin',
      permissions: ['*'],
      grantedBy: 'env:NAERO_ADMIN_EMAILS',
    });
  }
  const isAdmin = Boolean(
    adminRole?.active || userRecord.role === 'admin' || userRecord.role === 'super_admin'
  );

  const appSettings = await fortressStore.getAppSettings();
  const ttlMs = Math.max(1, appSettings.sessionTtlHours) * 60 * 60 * 1000;
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  await dbStore.createSession({
    userId: userRecord.id,
    tokenHash,
    authProvider: 'discord',
    expiresAt: new Date(Date.now() + ttlMs),
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
    userAgent: req.headers['user-agent'],
  });
  await revokePreviousSession(req);
  setAuthProviderForSession(tokenHash, 'discord');
  setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
  setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, 'discord', ttlMs, req);

  const claimedKeys = await getClaimedDiscordKeys(identity.id);
  return {
    ok: true as const,
    user: {
      ...sanitizePublicUser(userRecord, isAdmin),
      discord: verified.profile,
      lastAuthProvider: 'discord' as const,
    },
    sessionToken: rawToken,
    claimedKeys,
  };
}

app.get('/api/auth/discord/status', async (req, res) => {
  const oauth = getDiscordOAuthConfig();
  const botCreds = await getActiveDiscordBotCredentials();
  const baseUrl = (process.env['APP_URL']?.trim() || getAuthBaseUrl(req)).replace(/\/+$/, '');
  res.json({
    configured: true,
    mode: oauth.mode,
    clientId: oauth.clientId,
    authorizeUrl: oauth.authorizeUrl,
    callbackUrl: `${baseUrl}/auth/callback`,
    supabaseCallbackUrl: oauth.supabaseCallbackUrl,
    botConfigured: Boolean(botCreds.token),
    guildIdConfigured: Boolean(botCreds.guildId),
  });
});

app.get('/api/auth/discord/url', (req: AuthenticatedRequest, res) => {
  const oauth = getDiscordOAuthConfig();
  const appUrl = (process.env['APP_URL']?.trim() || getAuthBaseUrl(req)).replace(/\/+$/, '');
  const modeParam = req.query.mode === 'register' ? 'register' : req.query.mode === 'link' ? 'link' : 'login';
  const linkUserId = modeParam === 'link' && req.currentUser ? req.currentUser.id : undefined;

  if (oauth.mode === 'direct') {
    const { state, nonce } = createDiscordOAuthState(modeParam, linkUserId);
    const secureCookie = isHttpsRequest(req);
    res.cookie(DISCORD_STATE_COOKIE_NAME, nonce, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: secureCookie ? 'none' : 'lax',
      path: '/auth/callback',
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: oauth.clientId,
      redirect_uri: `${appUrl}/auth/callback`,
      response_type: 'code',
      scope: 'identify guilds',
      state,
      prompt: 'consent',
    });
    res.json({
      url: `https://discord.com/oauth2/authorize?${params.toString()}`,
      mode: 'direct',
    });
    return;
  }

  // Supabase Auth Discord flow using the user's configured Supabase callback:
  // https://bwzqshlvgvbmyhoawquh.supabase.co/auth/v1/callback
  const redirectTo = `${appUrl}/auth/discord/callback`;
  const supabaseAuthorize =
    `${oauth.supabaseUrl}/auth/v1/authorize?provider=discord` +
    `&scopes=identify+guilds` +
    `&redirect_to=${encodeURIComponent(redirectTo)}`;
  res.json({
    url: supabaseAuthorize,
    directUrl: oauth.authorizeUrl,
    mode: 'supabase',
  });
});

// Direct Discord OAuth callback (registers BOTH with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req: AuthenticatedRequest, res) => {
  const oauth = getDiscordOAuthConfig();
  const appUrl = (process.env['APP_URL']?.trim() || getAuthBaseUrl(req)).replace(/\/+$/, '');
  const errorParam = typeof req.query.error === 'string' ? req.query.error : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const stateParam = typeof req.query.state === 'string' ? req.query.state : undefined;
  const cookies = parseCookies(req);
  const cookieNonce = cookies[DISCORD_STATE_COOKIE_NAME];

  const secureCookie = isHttpsRequest(req);
  res.clearCookie(DISCORD_STATE_COOKIE_NAME, {
    httpOnly: true,
    secure: secureCookie,
    sameSite: secureCookie ? 'none' : 'lax',
    path: '/auth/callback',
  });

  if (errorParam) {
    res.status(400).type('html').send(
      renderDiscordPopupCallbackHtml({ status: 'error', error: 'Discord authorization was cancelled.' })
    );
    return;
  }

  const stateCheck = consumeDiscordOAuthState(stateParam, cookieNonce);
  if (!code || !stateCheck.valid || !oauth.hasClientSecret) {
    res.status(400).type('html').send(
      renderDiscordPopupCallbackHtml({
        status: 'error',
        error: oauth.hasClientSecret
          ? 'Security check failed or expired. Please try Discord login again.'
          : 'DISCORD_CLIENT_SECRET is not configured on the server.',
      })
    );
    return;
  }

  try {
    const tokenResp = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${appUrl}/auth/callback`,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const tokenData = (await tokenResp.json()) as { access_token?: string; error_description?: string };
    if (!tokenResp.ok || !tokenData.access_token) {
      res.status(400).type('html').send(
        renderDiscordPopupCallbackHtml({
          status: 'error',
          error: tokenData.error_description || 'Could not exchange Discord login code.',
        })
      );
      return;
    }

    const identity = await fetchDiscordIdentityWithToken(tokenData.access_token);
    const result = await finalizeDiscordAuthentication(
      req,
      res,
      identity,
      tokenData.access_token,
      stateCheck.linkUserId
    );
    if (!result.ok) {
      res.status(result.status).type('html').send(
        renderDiscordPopupCallbackHtml({
          status: result.notInServer ? 'not-in-server' : 'error',
          error: result.error,
        })
      );
      return;
    }

    res.status(200).type('html').send(
      renderDiscordPopupCallbackHtml({
        status: 'authenticated',
        user: result.user,
      })
    );
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    res.status(500).type('html').send(
      renderDiscordPopupCallbackHtml({ status: 'error', error: 'Unexpected error completing Discord login.' })
    );
  }
});

// Supabase Discord OAuth hash callback page (minimal HTML only)
app.get(['/auth/discord/callback', '/auth/discord/callback/'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(renderSupabaseDiscordHashCallbackHtml());
});

// Server-side verification for Supabase Discord OAuth tokens
app.post('/api/auth/discord/verify', authLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const providerToken = typeof req.body?.providerToken === 'string' ? req.body.providerToken.trim() : '';
    const supabaseAccessToken =
      typeof req.body?.supabaseAccessToken === 'string' ? req.body.supabaseAccessToken.trim() : '';
    if (!providerToken && !supabaseAccessToken) {
      res.status(400).json({ error: 'Discord verification token is required.' });
      return;
    }

    const oauth = getDiscordOAuthConfig();
    let identity: DiscordUserIdentity | null = null;
    if (providerToken) {
      try {
        identity = await fetchDiscordIdentityWithToken(providerToken);
      } catch {
        identity = null;
      }
    }
    if (!identity && supabaseAccessToken) {
      identity = await fetchDiscordIdentityWithSupabase(supabaseAccessToken, oauth.supabaseUrl);
    }
    if (!identity) {
      res.status(401).json({ error: 'Could not verify your Discord identity. Please try signing in again.' });
      return;
    }

    const linkUserId = req.body?.mode === 'link' ? req.currentUser?.id : undefined;
    const result = await finalizeDiscordAuthentication(
      req,
      res,
      identity,
      providerToken || null,
      linkUserId
    );
    if (!result.ok) {      res.status(result.status).json({
        error: result.error,
        notInServer: result.notInServer,
      });
      return;
    }

    const isCrossSiteIframe = String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
    res.json({
      user: result.user,
      claimedKeys: result.claimedKeys,
      ...(isCrossSiteIframe ? { sessionToken: result.sessionToken } : {}),
    });
  } catch (err) {
    console.error('Discord verify error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to verify Discord account right now.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Refresh live Discord member role, nickname, PFP, and claimed keys from the bot
app.get('/api/auth/discord/profile', requireAuthMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const existing = resolveUserDiscordProfile(req.currentUser!);
    if (!existing) {
      res.json({ linked: false, profile: null, claimedKeys: [] });
      return;
    }

    const verified = await verifyDiscordMemberWithBot(
      {
        id: existing.discordId,
        username: existing.username,
        globalName: existing.displayName,
      },
      null
    );
    if (verified.profile.verifiedByBot || verified.profile.inServer) {
      saveDiscordProfileLink(req.currentUser!.id, verified.profile);
      await dbStore.updateUserDiscordProfile(
        req.currentUser!.id,
        verified.profile.discordId,
        verified.profile as unknown as Record<string, unknown>
      ).catch(() => {});
    }
    const claimedKeys = await getClaimedDiscordKeys(existing.discordId);
    res.json({
      linked: true,
      profile: verified.profile,
      claimedKeys,
    });
  } catch (err) {
    console.error('Discord profile refresh error:', err);
    res.status(500).json({ error: 'Unable to refresh Discord profile.' });
  }
});

// Logout
app.post('/api/auth/logout', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.rawSessionToken) {
      const tokenHash = hashSessionToken(req.rawSessionToken);
      await dbStore.deleteSessionByTokenHash(tokenHash);
      deleteAuthProviderForSession(tokenHash);
    }
    clearAuthCookie(res, SESSION_COOKIE_NAME, req);
    clearAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, req);
    res.json({ ok: true });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Unable to sign out cleanly.' });
  }
});

// Logout across all active sessions
app.post('/api/auth/logout-all', requireAuthMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    await dbStore.deleteSessionsForUser(req.currentUser!.id);
    clearAuthCookie(res, SESSION_COOKIE_NAME, req);
    clearAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, req);
    res.json({ ok: true });
  } catch (err) {
    console.error('Logout-all error:', err);
    res.status(500).json({ error: 'Unable to revoke all active sessions.' });
  }
});

// Forgot password (non-enumerating)
app.post('/api/auth/forgot-password', otpResendLimiter, requireTurnstileMiddleware('forgot_password'), async (req, res) => {
  try {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !validateEmailFormat(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await dbStore.findUserByEmail(cleanEmail);

    let emailDelivered = false;
    let emailProvider: 'resend' | 'preview' = 'preview';
    let emailDeliveryError: string | undefined;

    if (user) {
      const rawResetToken = crypto.randomBytes(32).toString('hex');
      await dbStore.createPasswordReset({
        userId: user.id,
        tokenHash: sha256Hex(rawResetToken),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      const baseUrl = getAuthBaseUrl(req);
      const resetUrl = `${baseUrl}/?resetToken=${encodeURIComponent(rawResetToken)}`;

      const emailResult = await sendPasswordResetEmail({
        to: cleanEmail,
        username: user.displayUsername,
        resetUrl,
      });
      emailDelivered = emailResult.sent;
      emailProvider = emailResult.provider;
      emailDeliveryError = emailResult.error;
    }

    res.json({
      message:
        'If an account exists for that email address, a single-use password reset link has been sent.',
      emailDelivered,
      emailProvider,
      ...(emailDeliveryError ? { emailDeliveryError } : {}),
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to process password reset request.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Complete password reset using single-use token
app.post('/api/auth/reset-password', authLimiter, requireTurnstileMiddleware('reset_password'), async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body ?? {};
    if (
      typeof token !== 'string' ||
      typeof password !== 'string' ||
      typeof confirmPassword !== 'string'
    ) {
      res.status(400).json({ error: 'Reset token and new password are required.' });
      return;
    }

    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }

    const passwordPolicy = validatePasswordPolicy(password);
    if (!passwordPolicy.valid) {
      res.status(400).json({
        error: passwordPolicy.error || 'Please choose a stronger password.',
      });
      return;
    }

    const consumed = await dbStore.consumePasswordReset(sha256Hex(token.trim()));
    if (!consumed) {
      res.status(400).json({ error: 'Reset link is invalid or has expired.' });
      return;
    }

    const newHash = await hashPassword(password);
    await dbStore.updateUserPassword(consumed.userId, newHash);
    await dbStore.deleteSessionsForUser(consumed.userId);

    res.json({ reset: true });
  } catch (err) {
    console.error('Password reset error:', err);
    const mapped = formatDatabaseErrorMessage(err, 'Unable to reset password.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Keys API (signed-in users required to list, generate, and manage personal keys)
app.get('/api/keys', async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.currentUser) {
      res.json({ keys: [], discordKeys: [], discordProfile: null, requiresAuth: true });
      return;
    }
    const keys = await dbStore.listLicenseKeys({ userId: req.currentUser.id });
    const discordProfile = resolveUserDiscordProfile(req.currentUser);
    const discordKeys = discordProfile
      ? await getClaimedDiscordKeys(discordProfile.discordId)
      : [];
    res.json({ keys, discordKeys, discordProfile, requiresAuth: false });
  } catch (err) {
    console.error('List keys error:', err);
    res.status(500).json({ error: 'Unable to fetch license keys.' });
  }
});

app.post(
  '/api/keys/generate',
  requireAuthMiddleware,
  authLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const requestedHours = Number(req.body?.durationHours);
      const durationHours =
        requestedHours === 72 ? 72 : requestedHours === 48 ? 48 : 24;

      const keyValue = generateSecureAccessKey('NR');
      const expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000);
      const tier = `${durationHours}h Access`;

      const created = await dbStore.createLicenseKey({
        userId: req.currentUser!.id,
        guestId: null,
        keyValue,
        tier,
        expiresAt,
      });

      res.status(201).json({ key: created });
    } catch (err) {
      console.error('Generate key error:', err);
      res.status(500).json({ error: 'Unable to generate license key.' });
    }
  }
);

// Key validation (/api/keys/validate & /api/keys/verify) is handled by createPublicAccessRouter() mounted above.

app.post(
  '/api/keys/:id/revoke',
  requireAuthMiddleware,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const revoked = await dbStore.revokeLicenseKey(req.params.id, {
        userId: req.currentUser!.id,
      });
      if (!revoked) {
        res.status(404).json({ error: 'License key not found.' });
        return;
      }
      res.json({ revoked: true });
    } catch (err) {
      console.error('Revoke key error:', err);
      res.status(500).json({ error: 'Unable to revoke key.' });
    }
  }
);

// Personal User Dashboard API (Keys + Linked Discord + Verification History + HWID Reset Requests)
app.get('/api/account/dashboard', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const discordProfile = resolveUserDiscordProfile(user);
    const sessionProvider =
      req.sessionAuthProvider ?? getAuthProviderForSession(req.sessionTokenHash);
    const cookieProviderRaw = parseCookies(req)[SESSION_PROVIDER_COOKIE_NAME];
    const cookieProvider =
      cookieProviderRaw === 'discord' || cookieProviderRaw === 'email' ? cookieProviderRaw : null;
    const lastAuthProvider: 'discord' | 'email' =
      sessionProvider ??
      cookieProvider ??
      (discordProfile && user.email.endsWith('@users.naero.cyou') ? 'discord' : 'email');

    const [keys, discordKeys, sessions, hwidTicketRows] = await Promise.all([
      dbStore.listLicenseKeys({ userId: user.id }),
      discordProfile ? getClaimedDiscordKeys(discordProfile.discordId) : Promise.resolve([]),
      fortressStore.listVerificationSessionsForUser(user.id, 15).catch(() => []),
      fortressStore.listHwidResetRequestsForUser(user.id, 15).catch(() => []),
    ]);

    const verificationHistory = sessions.map((s) => ({
      id: s.id,
      planName: s.planName,
      durationHours: s.durationHours,
      status: s.status,
      completedCheckpoints: s.completedCheckpoints,
      requiredCheckpoints: s.requiredCheckpoints,
      startedAt: s.startedAt.toISOString(),
      completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      claimedAt: s.claimedAt ? s.claimedAt.toISOString() : null,
      expiresAt: s.expiresAt.toISOString(),
    }));

    const hwidRequests = hwidTicketRows.map((r) => ({
      id: r.id,
      ticketCode: r.ticketCode,
      status: r.status,
      keyId: r.extraMeta?.keyId || null,
      keyPrefix: r.extraMeta?.keyPrefix || null,
      reason: r.details,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    res.json({
      user: {
        ...sanitizePublicUser(user, Boolean(req.isAdmin)),
        ...(discordProfile ? { discord: discordProfile } : {}),
        lastAuthProvider,
      },
      keys,
      discordKeys,
      discordProfile,
      verificationHistory,
      hwidRequests,
      profileCustomization: sanitizeProfileCustomization(user.profileCustomization),
    });
  } catch (err) {
    console.error('Account dashboard error:', err);
    res.status(500).json({ error: 'Unable to load account dashboard.' });
  }
});

// Profile Customization & Media Upload (strict magic-byte validation + path confinement)
const PROFILE_MEDIA_DIR = path.resolve(process.cwd(), 'data', 'profile-media');
const PROFILE_MEDIA_FILENAME_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/i;
const PROFILE_MEDIA_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

function detectImageTypeFromMagicBytes(buf: Buffer): { ext: string; mime: string } | null {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function tryUnlinkProfileMedia(mediaUrl: string | null | undefined): void {
  if (!mediaUrl || typeof mediaUrl !== 'string') return;
  const prefix = '/api/profile-media/';
  if (!mediaUrl.startsWith(prefix)) return;
  const fileName = mediaUrl.slice(prefix.length);
  if (!PROFILE_MEDIA_FILENAME_RE.test(fileName)) return;
  const resolved = path.resolve(PROFILE_MEDIA_DIR, fileName);
  if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
  } catch {
    // Non-fatal cleanup error
  }
}

app.get('/api/profile-media/:file', (req: Request, res: Response) => {
  const fileParam = typeof req.params.file === 'string' ? req.params.file : '';
  if (!PROFILE_MEDIA_FILENAME_RE.test(fileParam)) {
    res.status(400).json({ error: 'Invalid media filename.' });
    return;
  }
  const resolved = path.resolve(PROFILE_MEDIA_DIR, fileParam);
  if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  const ext = fileParam.split('.').pop()?.toLowerCase() ?? '';
  const mime = PROFILE_MEDIA_MIME_BY_EXT[ext] ?? 'application/octet-stream';
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(resolved);
});

app.get(
  '/api/account/profile-customization',
  requireAuthMiddleware,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      customization: sanitizeProfileCustomization(user.profileCustomization),
    });
  }
);

app.put(
  '/api/account/profile-customization',
  requireAuthMiddleware,
  authLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.currentUser!;
      const raw = req.body?.customization ?? req.body;
      const sanitized = sanitizeProfileCustomization(raw);
      const prev = sanitizeProfileCustomization(user.profileCustomization);

      await dbStore.updateUserProfileCustomization(
        user.id,
        sanitized as unknown as Record<string, unknown>
      );

      // Clean up replaced user-owned banner media once DB write succeeds
      if (prev.customBannerUrl && prev.customBannerUrl !== sanitized.customBannerUrl) {
        tryUnlinkProfileMedia(prev.customBannerUrl);
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ customization: sanitized });
    } catch (err) {
      console.error('Update profile customization error:', err);
      res.status(500).json({ error: 'Unable to save profile customization.' });
    }
  }
);

app.delete(
  '/api/account/profile-customization',
  requireAuthMiddleware,
  authLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.currentUser!;
      const prev = sanitizeProfileCustomization(user.profileCustomization);
      await dbStore.updateUserProfileCustomization(user.id, null);
      if (prev.customBannerUrl) tryUnlinkProfileMedia(prev.customBannerUrl);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ customization: sanitizeProfileCustomization(null) });
    } catch (err) {
      console.error('Reset profile customization error:', err);
      res.status(500).json({ error: 'Unable to reset profile customization.' });
    }
  }
);

app.post(
  '/api/account/profile-media',
  requireAuthMiddleware,
  authLimiter,
  express.raw({
    type: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
    limit: '5mb',
  }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const kind = 'banner';
      const maxBytes = 5 * 1024 * 1024;
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({
          error: 'Upload a valid JPG, PNG, WebP, or GIF image.',
        });
        return;
      }
      if (body.length > maxBytes) {
        res.status(413).json({
          error: 'Image is too large. Maximum size is 5 MB.',
        });
        return;
      }
      const detected = detectImageTypeFromMagicBytes(body);
      if (!detected) {
        res.status(400).json({
          error: 'Unsupported or corrupted image format. Only JPG, PNG, WebP, and GIF are allowed.',
        });
        return;
      }

      fs.mkdirSync(PROFILE_MEDIA_DIR, { recursive: true });
      const fileName = `${crypto.randomUUID()}.${detected.ext}`;
      const resolved = path.resolve(PROFILE_MEDIA_DIR, fileName);
      if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) {
        res.status(500).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(resolved, body, { mode: 0o600 });
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        url: `/api/profile-media/${fileName}`,
        mime: detected.mime,
        animated: detected.ext === 'gif' || detected.ext === 'webp',
        size: body.length,
        kind,
      });
    } catch (err) {
      console.error('Profile media upload error:', err);
      res.status(500).json({ error: 'Unable to upload profile image.' });
    }
  }
);

app.post(
  '/api/account/hwid-reset-request',
  requireAuthMiddleware,
  authLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.currentUser!;
      const rawKeyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim() : '';
      const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

      if (!rawKeyId) {
        res.status(400).json({ error: 'Select a key to request an HWID reset.' });
        return;
      }
      if (rawReason.length > 400) {
        res.status(400).json({ error: 'Reason must be 400 characters or fewer.' });
        return;
      }

      const userKeys = await dbStore.listLicenseKeys({ userId: user.id });
      const targetKey = userKeys.find((k) => k.id === rawKeyId);
      if (!targetKey) {
        res.status(404).json({ error: 'License key not found on your account.' });
        return;
      }
      if (targetKey.status.toLowerCase() === 'revoked') {
        res.status(400).json({ error: 'Revoked keys cannot request an HWID reset.' });
        return;
      }

      const existing = await fortressStore.listHwidResetRequestsForUser(user.id, 50);
      const hasOpenForKey = existing.some(
        (r) =>
          r.extraMeta?.keyId === targetKey.id &&
          (r.status === 'open' || r.status === 'reviewing')
      );
      if (hasOpenForKey) {
        res.status(409).json({
          error: 'You already have an open HWID reset request for this key.',
        });
        return;
      }

      const discordProfile = resolveUserDiscordProfile(user);
      const keyPrefix = targetKey.keyValue.slice(0, 7);
      const safeReason = rawReason || 'Requested HWID reset from personal dashboard.';

      const created = await fortressStore.createDiscordRequest({
        category: 'key-help',
        discordUserId: discordProfile?.discordId || `web:${user.id}`,
        discordUsername: discordProfile?.displayName || user.displayUsername,
        discordTag: discordProfile ? `@${discordProfile.username}` : user.email,
        discordAvatarUrl: discordProfile?.avatarUrl ?? null,
        guildId: 'web',
        channelId: 'dashboard',
        channelName: 'user-dashboard',
        subject: `HWID Reset Request · ${keyPrefix}…`,
        details: safeReason,
        extraMeta: {
          platform: 'web',
          type: 'hwid_reset',
          userId: user.id,
          keyId: targetKey.id,
          keyPrefix,
          tier: targetKey.tier,
        },
      });

      await fortressStore.recordAuditLog({
        eventType: 'hwid_reset_requested',
        actorType: 'user',
        actorId: user.id,
        actorLabel: user.displayUsername,
        targetType: 'license_key',
        targetId: targetKey.id,
        result: 'success',
        ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
        metadata: {
          ticketCode: created.ticketCode,
          keyPrefix,
        },
      });

      res.status(201).json({
        request: {
          id: created.id,
          ticketCode: created.ticketCode,
          status: created.status,
          keyId: targetKey.id,
          keyPrefix,
          reason: created.details,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('HWID reset request error:', err);
      res.status(500).json({ error: 'Unable to submit HWID reset request.' });
    }
  }
);

async function initializeDatabaseWithRetries() {
  const delays = [500, 1500, 3000];
  let lastError: unknown = null;
  await hydrateSupabaseRuntimeFromVault().catch(() => {});

  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      clearPostgresError();
      await ensureFortressSeeded();
      await hydrateSupabaseRuntimeFromVault().catch(() => {});
      const dbDiag = getDatabaseDiagnostics();
      const supaCfg = resolveSupabaseRuntimeConfig();
      const active = isPostgresActive();
      const dbLabel = dbDiag.provider === 'supabase' ? 'Supabase PostgreSQL' : 'PostgreSQL';
      await fortressStore.recordIntegrationStatus('database', {
        configured: Boolean(getDatabaseUrl()),
        connected: active,
        statusMessage: active
          ? `${dbLabel} connected and seeded${dbDiag.poolerMode !== 'unknown' ? ` (${dbDiag.poolerMode})` : ''}`
          : 'Set SUPABASE_DATABASE_URL (or DATABASE_URL); running on local store',
        details: {
          provider: dbDiag.provider,
          poolerMode: dbDiag.poolerMode,
          projectRef: dbDiag.projectRef,
        },
      });
      await fortressStore.recordIntegrationStatus('supabase', {
        configured: Boolean(dbDiag.provider === 'supabase' || supaCfg.configured),
        connected: Boolean((dbDiag.provider === 'supabase' && active) || supaCfg.configured),
        statusMessage:
          dbDiag.provider === 'supabase' && active && supaCfg.configured
            ? 'Supabase PostgreSQL, REST & Storage configured'
            : dbDiag.provider === 'supabase' && active
              ? 'Supabase PostgreSQL connected (set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for Storage & Edge)'
              : supaCfg.configured
                ? 'Supabase REST & Storage configured (set SUPABASE_DATABASE_URL for SQL pooler)'
                : 'Set SUPABASE_DATABASE_URL, SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY',
        details: {
          projectRef: supaCfg.projectRef || dbDiag.projectRef,
          databaseConnected: dbDiag.provider === 'supabase' && active,
          restConfigured: supaCfg.configured,
        },
      });
      return;
    } catch (err) {
      lastError = err;
      if (isPermanentPostgresError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        await markPostgresUnavailable(err);
        console.warn(
          `[Naero DB] PostgreSQL credentials/configuration error (${msg}). Skipping retries and using local store fallback until DATABASE_URL / SUPABASE_DATABASE_URL is updated.`
        );
        await fortressStore
          .recordIntegrationStatus('database', {
            configured: Boolean(getDatabaseUrl()),
            connected: false,
            statusMessage: msg,
          })
          .catch(() => {});
        return;
      }
      if (attempt < delays.length) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(
          `[Naero DB] Supabase/PostgreSQL startup attempt ${attempt + 1} failed (${msg}). Retrying in ${delays[attempt]}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
  }
  await markPostgresUnavailable(lastError);  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  console.warn(
    `[Naero DB] PostgreSQL unavailable after retries (${msg}). Using local store fallback so server stays online.`
  );
  await fortressStore
    .recordIntegrationStatus('database', {
      configured: Boolean(getDatabaseUrl()),
      connected: false,
      statusMessage: msg,
    })
    .catch(() => {});
}

app.get(['/discord', '/discord/'], (_req, res) => {
  res.redirect(302, 'https://discord.gg/jkbX2qfgKS');
});

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get(['/invite/:slug', '/i/:slug'], async (req, res) => {
  try {
    const { resolveCleanInvite } = await import('./src/lib/bot-invites.ts');
    const resolved = await resolveCleanInvite(String(req.params.slug || ''));
    if (!resolved) {
      res.status(404).type('text/plain').send('Invite link not found or expired.');
      return;
    }

    if (req.query.go === '1') {
      res.redirect(302, resolved.inviteUrl);
      return;
    }

    const ua = String(req.headers['user-agent'] || '');
    const isPreviewBot = /Discordbot|Twitterbot|facebookexternalhit|TelegramBot|Slackbot|WhatsApp|LinkedInBot|vkShare|Embedly|SkypeUriPreview/i.test(
      ua
    );

    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
      .split(',')[0]
      .trim();
    const absoluteImage = resolved.imageUrl.startsWith('/')
      ? `${proto}://${host}${resolved.imageUrl}`
      : resolved.imageUrl;

    const safeTitle = escapeHtmlAttr(resolved.title);
    const safeDesc = escapeHtmlAttr(resolved.description);
    const safeImage = escapeHtmlAttr(absoluteImage);
    const safeInvite = escapeHtmlAttr(resolved.inviteUrl);
    const jsonInvite = JSON.stringify(resolved.inviteUrl).replace(/</g, '\\u003c');

    const redirectMeta = isPreviewBot
      ? ''
      : `<meta http-equiv="refresh" content="0;url=${safeInvite}" />`;
    const redirectScript = isPreviewBot
      ? ''
      : `<script>window.location.replace(${jsonInvite});</script>`;

    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-store')
      .send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<meta property="og:type" content="website" />
<meta property="og:title" content="${safeTitle}" />
${safeDesc ? `<meta property="og:description" content="${safeDesc}" />` : ''}
${safeImage ? `<meta property="og:image" content="${safeImage}" />` : ''}
<meta name="twitter:card" content="summary" />
<meta name="twitter:title" content="${safeTitle}" />
${safeDesc ? `<meta name="twitter:description" content="${safeDesc}" />` : ''}
${safeImage ? `<meta name="twitter:image" content="${safeImage}" />` : ''}
<meta name="theme-color" content="#0F1016" />
${redirectMeta}
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#0F1016; color:#F5F5F7; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; padding:24px; }
  .card { width:100%; max-width:400px; background:#212224; border:1px solid #2C2F35; border-radius:18px; padding:28px; text-align:center; }
  img { width:72px; height:72px; border-radius:18px; object-fit:cover; margin-bottom:16px; border:1px solid #2C2F35; }
  h1 { font-size:20px; font-weight:600; margin:0 0 8px; }
  p { font-size:13px; color:#A3ABB8; margin:0 0 22px; line-height:1.5; }
  a { display:inline-flex; align-items:center; justify-content:center; width:100%; height:44px; border-radius:12px; background:#F5F5F7; color:#0F1016; font-weight:600; font-size:14px; text-decoration:none; }
  a:hover { background:#E2E4E9; }
</style>
</head>
<body>
  <div class="card">
    ${safeImage ? `<img src="${safeImage}" alt="${safeTitle}" />` : ''}
    <h1>${safeTitle}</h1>
    ${safeDesc ? `<p>${safeDesc}</p>` : ''}
    <a href="${safeInvite}">Continue to Discord</a>
  </div>
  ${redirectScript}
</body>
</html>`);
  } catch (err) {
    console.error('[CleanInvite] Failed to resolve invite:', err);
    res.status(500).type('text/plain').send('Unable to resolve invite link.');
  }
});

function resolveRequestPublicOrigin(req: Request): string {
  const fwdHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') || req.get('host') || '';
  const fwdProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'https';
  const isLocalHost =
    !fwdHost ||
    fwdHost.startsWith('localhost') ||
    fwdHost.startsWith('127.0.0.1') ||
    fwdHost.startsWith('0.0.0.0');
  const railwayDomain = (process.env['RAILWAY_PUBLIC_DOMAIN'] || '').trim();
  if (!isLocalHost) {
    return `${fwdProto === 'http' ? 'http' : 'https'}://${fwdHost}`;
  }
  if (railwayDomain) {
    return `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  return 'https://naero.cyou';
}

async function serveSpecLoaderEndpoint(req: Request, res: Response, spec: LoaderEndpointSpec) {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Naero-Key, X-Naero-Executor');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Vary', 'User-Agent, Accept');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const origin = resolveRequestPublicOrigin(req);
  const fullEndpoint = `${origin}${spec.routePath}`;
  const loadstring = `loadstring(game:HttpGet("${fullEndpoint}"))()`;

  const stored = await fortressStore.getHostedScriptBySlug(spec.storageSlug).catch(() => null);
  const enabled = stored ? stored.enabled !== false : true;
  const isProtected = stored ? stored.isProtected !== false : true;
  const isObfuscated = stored ? Boolean(stored.isObfuscated) : false;
  const rawContent = stored?.content || spec.starterLua;
  const checksum = stored?.checksum || sha256Hex(`${spec.storageSlug}:${rawContent}`).slice(0, 12);

  if (req.method === 'GET' && req.query.format === 'json') {
    res.json({
      id: spec.id,
      kind: spec.kind,
      name: spec.name,
      slug: spec.slug,
      routePath: spec.routePath,
      url: fullEndpoint,
      loadstring,
      enabled,
      isProtected,
      isObfuscated,
      checksum,
      hitCount: stored?.hitCount ?? 0,
      hasCustomScript: Boolean(stored),
      updatedAt: stored?.updatedAt ?? null,
    });
    return;
  }

  if (!enabled) {
    res.status(404).type('text/plain').send(`-- ${spec.name} loader is currently disabled.`);
    return;
  }

  if (isProtected) {
    const verdict = classifyLoaderRequest(req);
    if (verdict.kind === 'browser-html') {
      res
        .status(403)
        .type('html')
        .send(
          renderProtectedLoaderHtml({
            loadstring,
            endpointUrl: fullEndpoint,
            version: checksum.slice(0, 8),
          })
        );
      return;
    }
    if (verdict.kind === 'blocked-fetch') {
      res.status(403).json({ error: verdict.reason });
      return;
    }
  }

  let payload = rawContent;
  let byteLength = Buffer.byteLength(payload, 'utf8');
  if (isObfuscated) {
    const obf = getHostedObfuscatedPayload({
      id: stored?.id || spec.storageSlug,
      checksum,
      content: rawContent,
    });
    payload = obf.payload;
    byteLength = obf.byteLength;
    res.setHeader('X-Naero-Protected', 'cipher-extreme');
  }

  if (req.method === 'GET' && stored) {
    void fortressStore.incrementHostedScriptHit(stored.id).catch(() => {});
  }

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(byteLength));
    res.status(200).end();
    return;
  }
  res.status(200).send(payload);
}

// Tools directory index (safe metadata only — never exposes Lua source)
app.get('/api/tools', async (req, res) => {
  const origin = resolveRequestPublicOrigin(req);
  const items = await Promise.all(
    TOOL_LOADER_ENDPOINTS.map(async (spec) => {
      const stored = await fortressStore.getHostedScriptBySlug(spec.storageSlug).catch(() => null);
      const url = `${origin}${spec.routePath}`;
      return {
        id: spec.id,
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        routePath: spec.routePath,
        url,
        loadstring: `loadstring(game:HttpGet("${url}"))()`,
        enabled: stored ? stored.enabled !== false : true,
        isProtected: stored ? stored.isProtected !== false : true,
        isObfuscated: stored ? Boolean(stored.isObfuscated) : false,
        hitCount: stored?.hitCount ?? 0,
        hasCustomScript: Boolean(stored),
      };
    })
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ directory: '/api/tools', tools: items });
});

// Dedicated tool loader endpoints: /api/tools/<toolname>
app.all('/api/tools/:slug', async (req, res) => {
  try {
    const spec = findLoaderEndpointBySlug('tool', String(req.params.slug || ''));
    if (!spec) {
      res.status(404).json({ error: 'Tool loader endpoint not found.' });
      return;
    }
    await serveSpecLoaderEndpoint(req, res, spec);
  } catch (err) {
    console.error('[Naero Tool Loader] Error:', err);
    res.status(500).type('text/plain').send('-- Unable to serve tool loader right now.');
  }
});

// Per-game loader endpoints: /api/<gamename> (e.g. /api/rochess, /api/murder-mystery-2)
// Placed after all explicit /api/* routes so system endpoints are never shadowed.
app.all('/api/:slug', async (req, res, next) => {
  const clean = normalizeEndpointSlug(String(req.params.slug || ''));
  if (!clean || RESERVED_API_SLUGS.has(clean)) {
    next();
    return;
  }
  const gameSpec = findLoaderEndpointBySlug('game', clean);
  const toolSpec = !gameSpec ? findLoaderEndpointBySlug('tool', clean) : null;
  const spec = gameSpec || (toolSpec && !toolSpec.routePath.startsWith('/api/tools/') ? toolSpec : null);
  if (!spec) {
    next();
    return;
  }
  try {
    await serveSpecLoaderEndpoint(req, res, spec);
  } catch (err) {
    console.error('[Naero Game Loader] Error:', err);
    res.status(500).type('text/plain').send('-- Unable to serve game loader right now.');
  }
});

// Keep games directory JSON metadata handy too
app.get('/api/games', async (req, res) => {
  const origin = resolveRequestPublicOrigin(req);
  const items = await Promise.all(
    GAME_LOADER_ENDPOINTS.map(async (spec) => {
      const stored = await fortressStore.getHostedScriptBySlug(spec.storageSlug).catch(() => null);
      const url = `${origin}${spec.routePath}`;
      return {
        id: spec.id,
        slug: spec.slug,
        name: spec.name,
        category: spec.category,
        placeId: spec.placeId,
        routePath: spec.routePath,
        url,
        loadstring: `loadstring(game:HttpGet("${url}"))()`,
        enabled: stored ? stored.enabled !== false : true,
        isProtected: stored ? stored.isProtected !== false : true,
        isObfuscated: stored ? Boolean(stored.isObfuscated) : false,
        hitCount: stored?.hitCount ?? 0,
        hasCustomScript: Boolean(stored),
      };
    })
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ games: items });
});

async function startServer() {
  let vite: ViteDevServer | null = null;
  if (process.env['NODE_ENV'] !== 'production') {
    process.env['DISABLE_HMR'] = 'true';
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
    }
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res
          .status(503)
          .type('text/plain')
          .send('Naero frontend build (dist/index.html) is not present yet. Run npm run build.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  // Global Express 4 error middleware so malformed JSON or unexpected errors never drop the connection
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
    const message =
      status === 400
        ? 'Malformed request payload.'
        : status === 413
          ? 'Request payload is too large.'
          : 'Internal server error.';
    if (status >= 500) {
      console.error(`[Naero HTTP Error] ${req.method} ${req.originalUrl}:`, err);
    }
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Naero Server] Port ${PORT} is already in use; exiting cleanly.`);
      process.exit(0);
    }
    console.error('Naero HTTP server error:', err);
    process.exit(1);
  });

  const shutdown = () => {
    void Promise.allSettled([stopHostedBot(), stopHostedTelegramBot()]).finally(() => {
      httpServer.close(() => {
        if (vite) {
          void vite.close().finally(() => process.exit(0));
        } else {
          process.exit(0);
        }
      });
    });
    setTimeout(() => process.exit(0), 3500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  // Bind HTTP listener immediately so reverse proxies / health checks never receive 502 while DB warms up
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Naero server listening on http://0.0.0.0:${PORT}`);
    const authStatus = getAuthSecretStatus();
    if (!authStatus.persistentEnvConfigured) {
      console.warn(
        '[Naero Auth Warning] AUTH_SECRET / BETTER_AUTH_SECRET / FORTRESS_ENCRYPTION_KEY is not set. Sessions and encrypted secrets will reset after restarts until AUTH_SECRET is configured.'
      );
    }
    void initializeDatabaseWithRetries()
      .catch((err) => {
        console.error('[Naero DB] Startup initialization error:', err instanceof Error ? err.message : err);
      })
      .finally(() => {
        void autoStartBotIfConfigured().catch(() => {});
        void autoStartTelegramBotIfConfigured().catch(() => {});
      });
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[Naero UnhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Naero UncaughtException]', err);
});

startServer().catch((err) => {
  console.error('Failed to start Naero server:', err);
  process.exit(1);
});