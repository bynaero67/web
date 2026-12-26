import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 8_000;
const SPENT_TOKEN_TTL_MS = 5 * 60 * 1000;
const MAX_SPENT_TOKENS = 20_000;
const MAX_TOKEN_LENGTH = 2_048;

// Official Cloudflare Turnstile dummy test secret prefix (only accepted in non-production
// or when explicitly matching Cloudflare's testing documentation).
const CF_TEST_SECRET_PREFIX = '1x0000000000000000000000000000000';

export interface TurnstilePublicConfig {
  enabled: boolean;
  siteKey: string;
  mode: 'managed';
}

export interface TurnstileVerifyResult {
  ok: boolean;
  status: number;
  error?: string;
  code?: string;
  skipped?: boolean;
  hostname?: string;
  action?: string;
}

interface SiteverifyPayload {
  success?: boolean;
  challenge_ts?: string;
  hostname?: string;
  'error-codes'?: string[];
  action?: string;
  cdata?: string;
}

const spentTokens = new Map<string, number>();
let warnedUnconfiguredInDev = false;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneSpentTokens(now = Date.now()): void {
  if (spentTokens.size === 0) return;
  for (const [digest, expiresAt] of spentTokens) {
    if (expiresAt <= now) {
      spentTokens.delete(digest);
    }
  }
  if (spentTokens.size > MAX_SPENT_TOKENS) {
    const excess = spentTokens.size - MAX_SPENT_TOKENS;
    let removed = 0;
    for (const digest of spentTokens.keys()) {
      spentTokens.delete(digest);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function isTokenSpent(digest: string): boolean {
  const now = Date.now();
  const expiresAt = spentTokens.get(digest);
  if (!expiresAt) return false;
  if (expiresAt <= now) {
    spentTokens.delete(digest);
    return false;
  }
  return true;
}

function markTokenSpent(digest: string): void {
  const now = Date.now();
  if (spentTokens.size >= MAX_SPENT_TOKENS / 2) {
    pruneSpentTokens(now);
  }
  spentTokens.set(digest, now + SPENT_TOKEN_TTL_MS);
}

function getSecretKey(): string {
  return (process.env['TURNSTILE_SECRET_KEY'] || '').trim();
}

function getSiteKey(): string {
  return (
    (process.env['TURNSTILE_SITE_KEY'] || '').trim() ||
    (process.env['VITE_TURNSTILE_SITE_KEY'] || '').trim()
  );
}

export function getTurnstilePublicConfig(): TurnstilePublicConfig {
  const siteKey = getSiteKey();
  const secretKey = getSecretKey();
  const isProd = process.env['NODE_ENV'] === 'production';
  // Only expose enabled=true when the public site key is available and the backend
  // can actually verify tokens (or is in production where missing secret must fail closed).
  const enabled = Boolean(siteKey && (secretKey || isProd));
  return {
    enabled,
    siteKey: enabled ? siteKey : '',
    mode: 'managed',
  };
}

export function getTurnstileHealthStatus() {
  const secretKeyConfigured = Boolean(getSecretKey());
  const siteKeyConfigured = Boolean(getSiteKey());
  return {
    configured: secretKeyConfigured && siteKeyConfigured,
    secretKeyConfigured,
    siteKeyConfigured,
    mode: 'managed' as const,
  };
}

function extractClientIp(req: Request): string | undefined {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]?.trim() || undefined;
  }
  const remote = req.socket?.remoteAddress;
  if (typeof remote === 'string' && remote.trim()) {
    return remote.trim();
  }
  return undefined;
}

function parseHostname(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function getAllowedHostnames(secretKey: string): Set<string> {
  const explicit = (process.env['TURNSTILE_ALLOWED_HOSTNAMES'] || '').trim();
  if (explicit) {
    const set = new Set<string>();
    for (const part of explicit.split(',')) {
      const host = parseHostname(part);
      if (host) set.add(host);
    }
    return set;
  }

  const hosts = new Set<string>(['naero.cyou', 'www.naero.cyou']);

  const envSources = [
    process.env['APP_URL'],
    process.env['BETTER_AUTH_URL'],
    process.env['RENDER_EXTERNAL_URL'],
    process.env['RENDER_EXTERNAL_HOSTNAME'],
    process.env['RAILWAY_PUBLIC_DOMAIN'],
  ];

  for (const src of envSources) {
    const host = parseHostname(src);
    if (!host) continue;
    hosts.add(host);
    if (
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !/^\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      hosts.add(host.startsWith('www.') ? host.slice(4) : `www.${host}`);
    }
  }

  const corsExtras = (process.env['CORS_ALLOWED_ORIGINS'] || '').trim();
  if (corsExtras) {
    for (const part of corsExtras.split(',')) {
      const host = parseHostname(part);
      if (host) hosts.add(host);
    }
  }

  if (process.env['NODE_ENV'] !== 'production') {
    hosts.add('localhost');
    hosts.add('127.0.0.1');
    if (secretKey.startsWith(CF_TEST_SECRET_PREFIX)) {
      hosts.add('example.com');
      hosts.add('challenges.cloudflare.com');
    }
  }

  return hosts;
}

function mapCloudflareError(errorCodes: string[]): { status: number; code: string; message: string } {
  const codes = new Set(errorCodes.map((c) => c.toLowerCase()));

  if (codes.has('missing-input-secret') || codes.has('invalid-input-secret')) {
    return {
      status: 503,
      code: 'CAPTCHA_MISCONFIGURED',
      message: 'Security verification is misconfigured on the server. Please try again later.',
    };
  }
  if (codes.has('timeout-or-duplicate')) {
    return {
      status: 400,
      code: 'CAPTCHA_EXPIRED_OR_REUSED',
      message: 'Your security check expired or was already used. Please complete it again.',
    };
  }
  if (codes.has('missing-input-response')) {
    return {
      status: 400,
      code: 'CAPTCHA_REQUIRED',
      message: 'Please complete the security check before continuing.',
    };
  }
  if (codes.has('invalid-input-response') || codes.has('bad-request')) {
    return {
      status: 400,
      code: 'CAPTCHA_INVALID',
      message: 'Security check could not be verified. Please try again.',
    };
  }
  if (codes.has('internal-error')) {
    return {
      status: 503,
      code: 'CAPTCHA_UNAVAILABLE',
      message: 'Security verification service is temporarily unavailable. Please try again.',
    };
  }
  return {
    status: 400,
    code: 'CAPTCHA_FAILED',
    message: 'Security check failed. Please complete the challenge again.',
  };
}

export function extractTurnstileToken(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  const candidates = [
    body?.['turnstileToken'],
    body?.['captchaToken'],
    body?.['cf-turnstile-response'],
    req.headers['x-turnstile-token'],
    req.headers['cf-turnstile-response'],
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return '';
}

export function resetTurnstileReplayCacheForTests(): void {
  spentTokens.clear();
}

export async function verifyTurnstileToken(params: {
  token: string;
  req: Request;
  expectedAction?: string | string[];
}): Promise<TurnstileVerifyResult> {
  const secretKey = getSecretKey();
  const siteKey = getSiteKey();
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!secretKey) {
    if (isProd || siteKey) {
      console.error('[Naero Turnstile] TURNSTILE_SECRET_KEY is not configured; blocking request.');
      return {
        ok: false,
        status: 503,
        code: 'CAPTCHA_MISCONFIGURED',
        error: 'Security verification is temporarily unavailable. Please try again shortly.',
      };
    }
    if (!warnedUnconfiguredInDev) {
      warnedUnconfiguredInDev = true;
      console.warn(
        '[Naero Turnstile] TURNSTILE_SECRET_KEY and TURNSTILE_SITE_KEY are not set. Running without CAPTCHA enforcement in non-production mode.'
      );
    }
    return { ok: true, status: 200, skipped: true };
  }

  const token = typeof params.token === 'string' ? params.token.trim() : '';
  if (!token) {
    return {
      ok: false,
      status: 400,
      code: 'CAPTCHA_REQUIRED',
      error: 'Please complete the security check before continuing.',
    };
  }

  if (token.length > MAX_TOKEN_LENGTH || /\s/.test(token)) {
    return {
      ok: false,
      status: 400,
      code: 'CAPTCHA_INVALID',
      error: 'Invalid security verification token. Please refresh the check and try again.',
    };
  }

  const tokenDigest = hashToken(token);
  if (isTokenSpent(tokenDigest)) {
    return {
      ok: false,
      status: 400,
      code: 'CAPTCHA_EXPIRED_OR_REUSED',
      error: 'Your security check was already used. Please complete it again.',
    };
  }

  // Reserve immediately to block concurrent replay races while Siteverify is in flight.
  markTokenSpent(tokenDigest);

  const form = new URLSearchParams();
  form.set('secret', secretKey);
  form.set('response', token);
  const remoteIp = extractClientIp(params.req);
  if (remoteIp) {
    form.set('remoteip', remoteIp);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SITEVERIFY_TIMEOUT_MS);

  let data: SiteverifyPayload;
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      // Allow retry only if Cloudflare returned a transient upstream error (5xx).
      if (response.status >= 500) {
        spentTokens.delete(tokenDigest);
      }
      console.error(`[Naero Turnstile] Siteverify returned HTTP ${response.status}.`);
      return {
        ok: false,
        status: 503,
        code: 'CAPTCHA_UNAVAILABLE',
        error: 'Security verification service is temporarily unavailable. Please try again.',
      };
    }

    data = (await response.json()) as SiteverifyPayload;
  } catch (err) {
    spentTokens.delete(tokenDigest);
    const timedOut = err instanceof Error && err.name === 'AbortError';
    console.error(
      timedOut
        ? '[Naero Turnstile] Siteverify request timed out.'
        : '[Naero Turnstile] Siteverify network failure.'
    );
    return {
      ok: false,
      status: 503,
      code: 'CAPTCHA_UNAVAILABLE',
      error: timedOut
        ? 'Security verification timed out. Please try again.'
        : 'Unable to reach the security verification service. Please check your connection and retry.',
    };
  } finally {
    clearTimeout(timeoutId);
  }

  if (!data || data.success !== true) {
    const errorCodes = Array.isArray(data?.['error-codes'])
      ? data['error-codes'].filter((c): c is string => typeof c === 'string')
      : [];
    const mapped = mapCloudflareError(errorCodes);
    return {
      ok: false,
      status: mapped.status,
      code: mapped.code,
      error: mapped.message,
    };
  }

  // Validate expected hostname when Cloudflare returns one.
  if (typeof data.hostname === 'string' && data.hostname.trim()) {
    const verifiedHost = data.hostname.trim().toLowerCase();
    const allowedHosts = getAllowedHostnames(secretKey);
    if (allowedHosts.size > 0 && !allowedHosts.has(verifiedHost)) {
      console.warn('[Naero Turnstile] Rejected verification with unexpected hostname.');
      return {
        ok: false,
        status: 400,
        code: 'CAPTCHA_HOSTNAME_MISMATCH',
        error: 'Security check domain mismatch. Please reload naero.cyou and try again.',
      };
    }
  }

  // Validate expected action when Cloudflare returns one.
  if (params.expectedAction && typeof data.action === 'string' && data.action.trim()) {
    const allowedActions = Array.isArray(params.expectedAction)
      ? params.expectedAction
      : [params.expectedAction];
    if (!allowedActions.includes(data.action.trim())) {
      console.warn('[Naero Turnstile] Rejected verification with unexpected action.');
      return {
        ok: false,
        status: 400,
        code: 'CAPTCHA_ACTION_MISMATCH',
        error: 'Security check did not match this request. Please complete it again.',
      };
    }
  }

  return {
    ok: true,
    status: 200,
    hostname: typeof data.hostname === 'string' ? data.hostname : undefined,
    action: typeof data.action === 'string' ? data.action : undefined,
  };
}

export function requireTurnstileMiddleware(expectedAction?: string | string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractTurnstileToken(req);
    const result = await verifyTurnstileToken({
      token,
      req,
      expectedAction,
    });
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error || 'Security verification failed. Please try again.',
        captchaRequired: true,
        captchaCode: result.code || 'CAPTCHA_FAILED',
      });
      return;
    }
    next();
  };
}
