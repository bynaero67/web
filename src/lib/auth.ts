import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import zxcvbn from 'zxcvbn';
import { dbStore, type UserRecord } from '../db/index.ts';
import { fortressStore, type AdminRoleRecord } from '../db/fortress-store.ts';
import { sendPasswordResetEmail, sendVerificationOtpEmail } from './email.ts';

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'support',
  'root',
  'naero',
  'staff',
  'moderator',
  'mod',
  'system',
  'api',
  'auth',
  'help',
  'security',
  'official',
  'owner',
  'null',
  'undefined',
  'billing',
  'noreply',
  'mail',
  'dashboard',
  'login',
  'register',
  'signup',
]);

export const SESSION_COOKIE_NAME = 'naero_session';
export const SESSION_PROVIDER_COOKIE_NAME = 'naero_session_provider';
export const GUEST_KEY_COOKIE_NAME = 'naero_guest_id';

let cachedFallbackSecret: string | null = null;

function getOrCreateEphemeralFallbackSecret(): string {
  if (!cachedFallbackSecret) {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedFallbackSecret;
}

function getAuthSecret(): string {
  return (
    process.env['AUTH_SECRET']?.trim() ||
    process.env['BETTER_AUTH_SECRET']?.trim() ||
    process.env['FORTRESS_ENCRYPTION_KEY']?.trim() ||
    getOrCreateEphemeralFallbackSecret()
  );
}

export function getAuthSecretStatus() {
  const authSecret = Boolean(process.env['AUTH_SECRET']?.trim());
  const betterAuthSecret = Boolean(process.env['BETTER_AUTH_SECRET']?.trim());
  const fortressKey = Boolean(process.env['FORTRESS_ENCRYPTION_KEY']?.trim());
  const persistentEnvConfigured = authSecret || betterAuthSecret || fortressKey;
  const source = authSecret
    ? 'AUTH_SECRET'
    : betterAuthSecret
      ? 'BETTER_AUTH_SECRET'
      : fortressKey
        ? 'FORTRESS_ENCRYPTION_KEY'
        : 'ephemeral_memory_fallback';
  const warnings: string[] = [];
  if (!persistentEnvConfigured) {
    warnings.push(
      'AUTH_SECRET is missing from Railway environment variables. Active sessions will reset across redeployments unless AUTH_SECRET is set.'
    );
  }
  return {
    persistentEnvConfigured,
    authSecretConfigured: authSecret || betterAuthSecret,
    encryptionKeyConfigured: fortressKey || authSecret || betterAuthSecret,
    dedicatedEncryptionKeyConfigured: fortressKey,
    source,
    warnings,
  };
}

export function validateUsernameFormat(raw: string): { valid: boolean; reason?: string } {
  const value = raw.trim();
  if (!value) {
    return { valid: false, reason: 'Username is required.' };
  }
  if (/\s/.test(value)) {
    return { valid: false, reason: 'Username cannot contain spaces.' };
  }
  if (value.length < 3 || value.length > 20) {
    return { valid: false, reason: 'Username must be 3 to 20 characters.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(value)) {
    return { valid: false, reason: 'Only letters, numbers, and underscores are allowed.' };
  }
  if (RESERVED_USERNAMES.has(value.toLowerCase())) {
    return { valid: false, reason: 'This username is reserved.' };
  }
  return { valid: true };
}

export function validateEmailFormat(raw: string): boolean {
  const value = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

export function evaluatePasswordStrength(password: string, userInputs: string[] = []) {
  const result = zxcvbn(password, userInputs);
  return {
    score: result.score, // 0..4
    warning: result.feedback.warning || '',
    suggestions: result.feedback.suggestions || [],
  };
}

export function validatePasswordPolicy(
  password: string,
  userInputs: string[] = []
): { valid: boolean; error?: string; score: number } {
  if (password.length < 8 || password.length > 128) {
    return {
      valid: false,
      score: 0,
      error: 'Password must be 8 to 128 characters long.',
    };
  }

  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[\d\W_]/.test(password);
  const strength = evaluatePasswordStrength(password, userInputs);

  if (strength.score >= 2) {
    return { valid: true, score: strength.score };
  }

  if (hasLetter && hasNumberOrSymbol && strength.score >= 1 && password.length >= 8) {
    return { valid: true, score: strength.score };
  }

  if (password.length >= 12 && hasLetter && strength.score >= 1) {
    return { valid: true, score: strength.score };
  }

  return {
    valid: false,
    score: strength.score,
    error:
      strength.warning ||
      (!hasLetter || !hasNumberOrSymbol
        ? 'Mix letters with numbers or symbols so your password is harder to guess.'
        : 'Password is too easy to guess. Add a couple more characters or mix in a symbol.'),
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash || !/^[0-9a-f]+$/i.test(hexHash) || hexHash.length % 2 !== 0) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    if (expected.length === 0) return false;
    const actual = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, expected.length, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(email: string, code: string): string {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(`${email.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', getAuthSecret()).update(rawToken).digest('hex');
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function isCrossSiteRequest(req?: Request): boolean {
  if (!req) return false;
  return String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return true;
  const forwarded = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (forwarded.includes('https')) return true;
  const cfVisitor = String(req.headers['cf-visitor'] || '').toLowerCase();
  if (cfVisitor.includes('"https"') || cfVisitor.includes('https')) return true;
  if (req.secure) return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  const referer = String(req.headers.referer || '').toLowerCase();
  if (referer.startsWith('https://')) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0')) {
    return false;
  }
  if (forwarded === 'http' || origin.startsWith('http://') || referer.startsWith('http://')) {
    return false;
  }
  if (isCrossSiteRequest(req)) return true;
  const configuredUrl = (process.env['BETTER_AUTH_URL'] || process.env['APP_URL'] || '').trim().toLowerCase();
  if (configuredUrl.startsWith('http://')) {
    return false;
  }
  return true;
}

export function getAuthBaseUrl(req?: Request): string {
  const explicit =
    process.env['BETTER_AUTH_URL']?.trim() ||
    process.env['APP_URL']?.trim();
  if (explicit) {
    const withScheme = /^https?:\/\//i.test(explicit) ? explicit : `https://${explicit}`;
    return withScheme.replace(/\/+$/, '');
  }
  if (req) {
    const fwdHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') || req.headers.host;
    if (fwdHost) {
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      return `${proto}://${fwdHost}`.replace(/\/+$/, '');
    }
  }
  const railwayDomain = process.env['RAILWAY_PUBLIC_DOMAIN']?.trim();
  if (railwayDomain) {
    return `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  return 'http://localhost:3000';
}

export function getTrustedOrigins(req?: Request): Set<string> {
  const origins = new Set<string>();
  const addUrl = (raw?: string | null, includeWwwVariant = false) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = new URL(withScheme);
      origins.add(parsed.origin.toLowerCase());
      if (includeWwwVariant && parsed.hostname && parsed.hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname)) {
        const altHost = parsed.hostname.startsWith('www.')
          ? parsed.hostname.slice(4)
          : `www.${parsed.hostname}`;
        origins.add(`${parsed.protocol}//${altHost}${parsed.port ? `:${parsed.port}` : ''}`.toLowerCase());
      }
    } catch {
      // ignore invalid URL entry
    }
  };

  addUrl(process.env['APP_URL'], true);
  addUrl(process.env['BETTER_AUTH_URL'], true);
  addUrl(process.env['RAILWAY_PUBLIC_DOMAIN'], true);

  const extra = process.env['CORS_ALLOWED_ORIGINS']?.trim();
  if (extra) {
    for (const part of extra.split(',')) {
      addUrl(part, false);
    }
  }

  if (req) {
    const hosts = [
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '',
      typeof req.headers.host === 'string' ? req.headers.host.trim() : '',
    ].filter(Boolean);

    for (const h of hosts) {
      const lowerHost = h.toLowerCase();
      origins.add(`https://${lowerHost}`);
      origins.add(`http://${lowerHost}`);
      const hostOnly = lowerHost.split(':')[0];
      if (hostOnly && hostOnly !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(hostOnly)) {
        const portSuffix = lowerHost.includes(':') ? `:${lowerHost.split(':')[1]}` : '';
        const altHost = hostOnly.startsWith('www.') ? hostOnly.slice(4) : `www.${hostOnly}`;
        origins.add(`https://${altHost}${portSuffix}`);
        origins.add(`http://${altHost}${portSuffix}`);
      }
    }
  }

  return origins;
}

export function setAuthCookie(
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number,
  req?: Request
): void {
  const secure = isHttpsRequest(req);
  const crossSite = isCrossSiteRequest(req);
  const sameSite: 'none' | 'lax' = secure && crossSite ? 'none' : 'lax';
  res.cookie(name, value, {
    httpOnly: true,
    secure,
    sameSite,
    ...(secure && crossSite ? { partitioned: true } : {}),
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearAuthCookie(res: Response, name: string, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(name, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
  if (secure) {
    res.clearCookie(name, { httpOnly: true, secure: true, sameSite: 'none', path: '/' });
    res.clearCookie(name, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export interface AuthenticatedRequest extends Request {
  currentUser?: UserRecord | null;
  sessionId?: string | null;
  rawSessionToken?: string | null;
  sessionTokenHash?: string | null;
  sessionAuthProvider?: 'discord' | 'email' | null;
  adminRole?: AdminRoleRecord | null;
  isAdmin?: boolean;
}

export function isEmailConfiguredAdmin(email: string): boolean {
  const configured = process.env['NAERO_ADMIN_EMAILS']?.trim();
  if (!configured) return false;
  const list = configured
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

export async function attachSessionMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const rawToken = cookieToken || bearerToken || null;
    if (!rawToken) {
      req.currentUser = null;
      req.sessionId = null;
      req.rawSessionToken = null;
      req.sessionTokenHash = null;
      req.sessionAuthProvider = null;
      req.adminRole = null;
      req.isAdmin = false;
      next();
      return;
    }
    const tokenHash = hashSessionToken(rawToken);
    const found = await dbStore.findActiveSession(tokenHash);
    if (!found || found.user.status === 'suspended') {
      req.currentUser = null;
      req.sessionId = null;
      req.rawSessionToken = null;
      req.sessionTokenHash = null;
      req.sessionAuthProvider = null;
      req.adminRole = null;
      req.isAdmin = false;
      next();
      return;
    }

    req.currentUser = found.user;
    req.sessionId = found.session.id;
    req.rawSessionToken = rawToken;
    req.sessionTokenHash = tokenHash;
    req.sessionAuthProvider =
      found.session.authProvider === 'discord' || found.session.authProvider === 'email'
        ? found.session.authProvider
        : null;

    // Sliding session expiration refresh & throttled user activity stamp
    try {
      const appCfg = await fortressStore.getAppSettings();
      const ttlMs = Math.max(1, appCfg.sessionTtlHours || 720) * 60 * 60 * 1000;
      const remainingMs = found.session.expiresAt.getTime() - Date.now();
      if (remainingMs > 0 && remainingMs < ttlMs * 0.65) {
        const nextExpiry = new Date(Date.now() + ttlMs);
        await dbStore.refreshSessionExpiry(found.session.id, nextExpiry);
        setAuthCookie(res, SESSION_COOKIE_NAME, rawToken, ttlMs, req);
        const rawCookieProvider = cookies[SESSION_PROVIDER_COOKIE_NAME];
        const providerToRefresh =
          req.sessionAuthProvider ??
          (rawCookieProvider === 'discord' || rawCookieProvider === 'email'
            ? rawCookieProvider
            : null);
        if (providerToRefresh) {
          setAuthCookie(res, SESSION_PROVIDER_COOKIE_NAME, providerToRefresh, ttlMs, req);
        }
      }
      if (!found.user.lastActiveAt || Date.now() - found.user.lastActiveAt.getTime() > 5 * 60 * 1000) {
        void dbStore.touchUserLastActive(found.user.id).catch(() => {});
      }
    } catch {
      // keep authenticated session alive even if refresh check fails
    }

    let adminRole = await fortressStore.getAdminRoleForUser(found.user.id);
    if (!adminRole && found.user.emailVerified && isEmailConfiguredAdmin(found.user.email)) {
      adminRole = await fortressStore.grantAdminRole({
        userId: found.user.id,
        role: 'super_admin',
        permissions: ['*'],
        grantedBy: 'env:NAERO_ADMIN_EMAILS',
      });
    }
    req.adminRole = adminRole;
    req.isAdmin = Boolean(
      adminRole?.active || found.user.role === 'admin' || found.user.role === 'super_admin'
    );
    next();
  } catch (err) {
    console.error('Session verification error:', err);
    req.currentUser = null;
    req.sessionId = null;
    req.rawSessionToken = null;
    req.adminRole = null;
    req.isAdmin = false;
    next();
  }
}

export function requireAuthMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.currentUser.status === 'suspended') {
    res.status(403).json({ error: 'Account has been suspended.' });
    return;
  }
  next();
}

export function requireAdminMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser) {
    res.status(401).json({ error: 'Administrator sign-in required.' });
    return;
  }
  if (req.currentUser.status === 'suspended') {
    res.status(403).json({ error: 'Administrator account is suspended.' });
    return;
  }
  if (!req.isAdmin) {
    res.status(403).json({ error: 'Forbidden: Fortress administrator clearance required.' });
    return;
  }
  next();
}

export function apiCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/loader' || req.path === '/loader.lua') {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const trusted = getTrustedOrigins(req);
    if (trusted.has(origin.toLowerCase())) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Naero-Key, X-Naero-Executor'
      );
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export function verifyMutationOrigin(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  // External programmatic Lua client & S2S webhook endpoints (authenticated via key/postback secret, not cookies)
  if (
    req.path === '/keys/validate' ||
    req.path === '/keys/verify' ||
    req.path === '/lootlabs/postback' ||
    req.path.startsWith('/lootlabs/postback/') ||
    req.path === '/mcp' ||
    req.path.startsWith('/mcp/') ||
    req.path.startsWith('/rbx-bridge/')
  ) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      const trusted = getTrustedOrigins(req);
      if (trusted.has(parsedOrigin.origin.toLowerCase())) {
        next();
        return;
      }
      const fwdHost = (
        (typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0].trim()
          : '') ||
        req.headers.host ||
        ''
      ).toLowerCase();
      if (fwdHost && parsedOrigin.host.toLowerCase() === fwdHost) {
        next();
        return;
      }
    } catch {
      // fall through to reject invalid origin
    }
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'NaeroClient') {
    next();
    return;
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const parsedRef = new URL(referer);
      if (getTrustedOrigins(req).has(parsedRef.origin.toLowerCase())) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }

  // Allow direct same-server CLI/curl calls only when no browser Origin/Referer is present
  if (!origin && !referer) {
    next();
    return;
  }

  res.status(403).json({ error: 'Cross-origin request blocked.' });
}

// Simple sliding-window rate limiter in memory
const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const existing = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (existing.length >= options.max) {
      const retryAfterSec = Math.ceil((existing[0] + options.windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({
        error: `Too many requests. Please wait ${Math.max(1, retryAfterSec)} seconds and try again.`,
      });
      return;
    }
    existing.push(now);
    rateBuckets.set(key, existing);
    next();
  };
}

export function sanitizePublicUser(user: UserRecord, isAdmin = false) {
  return {
    id: user.id,
    username: user.displayUsername,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role,
    status: user.status || 'active',
    isAdmin: isAdmin || user.role === 'admin' || user.role === 'super_admin',
    createdAt: user.createdAt,
    ...(user.profileCustomization
      ? { profileCustomization: user.profileCustomization }
      : {}),
  };
}
