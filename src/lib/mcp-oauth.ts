import crypto from 'node:crypto';
import express, { Router, type Request, type Response } from 'express';
import { createRateLimiter, getAuthBaseUrl } from './auth.ts';
import { verifyMcpTokenPlain } from './rbx-bridge.ts';

interface OAuthClientRecord {
  clientId: string;
  clientSecretHash: string | null;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_post';
  createdAt: number;
}

interface AuthCodeRecord {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  expiresAt: number;
}

interface AccessTokenRecord {
  tokenHash: string;
  clientId: string;
  scope: string;
  expiresAt: number;
}

interface RefreshTokenRecord {
  tokenHash: string;
  clientId: string;
  scope: string;
  expiresAt: number;
}

const MAX_CLIENTS = 200;
const MAX_CODES = 200;
const MAX_TOKENS = 500;
const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL_SEC = 3600;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_SCOPE = 'rbx:bridge';

const clients = new Map<string, OAuthClientRecord>();
const authCodes = new Map<string, AuthCodeRecord>();
const accessTokens = new Map<string, AccessTokenRecord>();
const refreshTokens = new Map<string, RefreshTokenRecord>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function sha256Base64Url(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('base64url');
}

function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAllowedRedirectUri(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function pruneExpired(): void {
  const now = Date.now();
  for (const [k, v] of authCodes.entries()) {
    if (v.expiresAt <= now) authCodes.delete(k);
  }
  for (const [k, v] of accessTokens.entries()) {
    if (v.expiresAt <= now) accessTokens.delete(k);
  }
  for (const [k, v] of refreshTokens.entries()) {
    if (v.expiresAt <= now) refreshTokens.delete(k);
  }
}

function capMap<T>(map: Map<string, T>, max: number): void {
  if (map.size <= max) return;
  const keys = Array.from(map.keys());
  for (const k of keys.slice(0, map.size - max)) {
    map.delete(k);
  }
}

export function verifyMcpOAuthAccessToken(rawToken: string): boolean {
  pruneExpired();
  const clean = rawToken.trim();
  if (!clean.startsWith('nmcp_at_')) return false;
  const hash = sha256Hex(clean);
  const record = accessTokens.get(hash);
  if (!record || record.expiresAt <= Date.now()) {
    accessTokens.delete(hash);
    return false;
  }
  return true;
}

function issueTokenPair(clientId: string, scope: string) {
  pruneExpired();
  const accessToken = `nmcp_at_${crypto.randomBytes(24).toString('base64url')}`;
  const refreshToken = `nmcp_rt_${crypto.randomBytes(24).toString('base64url')}`;
  const now = Date.now();

  const atHash = sha256Hex(accessToken);
  accessTokens.set(atHash, {
    tokenHash: atHash,
    clientId,
    scope,
    expiresAt: now + ACCESS_TOKEN_TTL_SEC * 1000,
  });
  capMap(accessTokens, MAX_TOKENS);

  const rtHash = sha256Hex(refreshToken);
  refreshTokens.set(rtHash, {
    tokenHash: rtHash,
    clientId,
    scope,
    expiresAt: now + REFRESH_TOKEN_TTL_MS,
  });
  capMap(refreshTokens, MAX_TOKENS);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SEC,
    refresh_token: refreshToken,
    scope,
  };
}

function renderAuthorizePage(params: {
  clientName: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
  error?: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Authorize MCP Access · Naero</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#08090b;color:#f2f1ed;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
    .card{width:100%;max-width:440px;background:#0f1016;border:1px solid #41474c;border-radius:16px;padding:28px;box-shadow:0 24px 64px -24px rgba(0,0,0,.9)}
    .eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#747a87;margin:0 0 8px}
    h1{font-size:22px;margin:0 0 8px;font-weight:600;letter-spacing:-.02em}
    p{font-size:13px;line-height:1.5;color:#a3abb8;margin:0 0 20px}
    .meta{background:#212224;border:1px solid #484a51;border-radius:10px;padding:12px 14px;margin-bottom:18px;font-size:12px;color:#a3abb8}
    .meta strong{color:#f2f1ed;font-weight:500}
    label{display:block;font-size:12px;color:#a3abb8;margin-bottom:6px;font-weight:500}
    input[type="password"]{width:100%;height:42px;padding:0 12px;border-radius:10px;border:1px solid #484a51;background:#212224;color:#f2f1ed;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;outline:none}
    input[type="password"]:focus{border-color:#a3abb8}
    .err{margin:0 0 14px;padding:10px 12px;border-radius:8px;border:1px solid rgba(244,63,94,.45);background:rgba(244,63,94,.12);color:#fda4af;font-size:12px}
    .actions{display:flex;gap:10px;margin-top:18px}
    button{flex:1;height:40px;border-radius:10px;border:1px solid transparent;font-size:13px;font-weight:600;cursor:pointer}
    .primary{background:#f2f1ed;color:#08090b}
    .primary:hover{background:#d8d8d5}
    .secondary{background:#212224;color:#a3abb8;border-color:#484a51}
    .hint{margin-top:14px;font-size:11px;color:#747a87;text-align:center}
  </style>
</head>
<body>
  <div class="card">
    <p class="eyebrow">Naero Fortress · RBX Bridge</p>
    <h1>Authorize MCP Client</h1>
    <p><strong>${escapeHtml(params.clientName)}</strong> is requesting access to your Naero RBX Bridge MCP server (scope: <code>${escapeHtml(params.scope)}</code>).</p>
    <div class="meta">
      <div>Redirect target: <strong>${escapeHtml(new URL(params.redirectUri).host)}</strong></div>
    </div>
    ${params.error ? `<div class="err">${escapeHtml(params.error)}</div>` : ''}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(params.state)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.codeChallengeMethod)}" />
      <input type="hidden" name="scope" value="${escapeHtml(params.scope)}" />
      <label for="mcp_token">Enter your Naero MCP Token (nmcp_...)</label>
      <input id="mcp_token" name="mcp_token" type="password" autocomplete="off" placeholder="nmcp_..." required />
      <div class="actions">
        <button type="submit" name="decision" value="deny" class="secondary" formnovalidate>Deny</button>
        <button type="submit" name="decision" value="approve" class="primary">Authorize</button>
      </div>
    </form>
    <p class="hint">Generate or rotate your token in Fortress → Integrations → Configuration.</p>
  </div>
</body>
</html>`;
}

function getIssuer(req: Request): string {
  return getAuthBaseUrl(req).replace(/\/+$/, '');
}

const oauthLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  keyPrefix: 'mcp-oauth',
});

export function createMcpOAuthRouter(): Router {
  const router = Router();
  const formParser = express.urlencoded({ extended: false });

  // RFC 9728 Protected Resource Metadata (root + path-suffixed variants)
  const handleProtectedResource = (req: Request, res: Response) => {
    const issuer = getIssuer(req);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      resource: `${issuer}/api/mcp`,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
      scopes_supported: [DEFAULT_SCOPE],
    });
  };
  router.get('/.well-known/oauth-protected-resource', handleProtectedResource);
  router.get('/.well-known/oauth-protected-resource/api/mcp', handleProtectedResource);

  // RFC 8414 Authorization Server Metadata (and OpenID alias checked by some MCP clients)
  const handleAuthServerMetadata = (req: Request, res: Response) => {
    const issuer = getIssuer(req);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: [DEFAULT_SCOPE],
    });
  };
  router.get('/.well-known/oauth-authorization-server', handleAuthServerMetadata);
  router.get('/.well-known/openid-configuration', handleAuthServerMetadata);

  // RFC 7591 Dynamic Client Registration (used automatically by ChatGPT / MCP connectors)
  router.post('/oauth/register', oauthLimiter, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const redirectUris = rawUris
      .filter((u): u is string => typeof u === 'string' && isAllowedRedirectUri(u))
      .slice(0, 10);

    if (redirectUris.length === 0) {
      res.status(400).json({
        error: 'invalid_redirect_uri',
        error_description: 'At least one valid https:// (or http://localhost) redirect_uri is required.',
      });
      return;
    }

    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 80)
        : 'MCP Client';
    const wantsSecret = body.token_endpoint_auth_method === 'client_secret_post';
    const clientId = `naero_mcp_${crypto.randomBytes(12).toString('base64url')}`;
    const clientSecret = wantsSecret ? crypto.randomBytes(24).toString('base64url') : null;

    clients.set(clientId, {
      clientId,
      clientSecretHash: clientSecret ? sha256Hex(clientSecret) : null,
      clientName,
      redirectUris,
      tokenEndpointAuthMethod: wantsSecret ? 'client_secret_post' : 'none',
      createdAt: Math.floor(Date.now() / 1000),
    });
    capMap(clients, MAX_CLIENTS);

    res.status(201).json({
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: wantsSecret ? 'client_secret_post' : 'none',
    });
  });

  // Authorization Endpoint (GET shows Naero approval form)
  router.get('/oauth/authorize', oauthLimiter, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const clientId = String(req.query.client_id || '').trim();
    const redirectUri = String(req.query.redirect_uri || '').trim();
    const responseType = String(req.query.response_type || '').trim();
    const state = String(req.query.state || '');
    const codeChallenge = String(req.query.code_challenge || '').trim();
    const codeChallengeMethod = String(req.query.code_challenge_method || '').trim();
    const scope = String(req.query.scope || DEFAULT_SCOPE).trim() || DEFAULT_SCOPE;

    const client = clients.get(clientId);
    if (!client) {
      res.status(400).send('Invalid or unknown client_id. Re-add the connector so it registers automatically.');
      return;
    }
    if (!client.redirectUris.includes(redirectUri)) {
      res.status(400).send('Invalid redirect_uri for this registered client.');
      return;
    }
    if (responseType !== 'code') {
      res.status(400).send('Only response_type=code is supported.');
      return;
    }
    if (!codeChallenge || codeChallengeMethod !== 'S256') {
      res.status(400).send('PKCE with code_challenge_method=S256 is required.');
      return;
    }

    res.type('html').send(
      renderAuthorizePage({
        clientName: client.clientName,
        clientId,
        redirectUri,
        state,
        codeChallenge,
        codeChallengeMethod,
        scope,
      })
    );
  });

  // Authorization Approval POST
  router.post('/oauth/authorize', oauthLimiter, formParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');

    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = String(body.client_id || '').trim();
    const redirectUri = String(body.redirect_uri || '').trim();
    const state = String(body.state || '');
    const codeChallenge = String(body.code_challenge || '').trim();
    const codeChallengeMethod = String(body.code_challenge_method || '').trim();
    const scope = String(body.scope || DEFAULT_SCOPE).trim() || DEFAULT_SCOPE;
    const decision = String(body.decision || '').trim();
    const mcpToken = String(body.mcp_token || '').trim();

    const client = clients.get(clientId);
    if (!client || !client.redirectUris.includes(redirectUri) || !codeChallenge || codeChallengeMethod !== 'S256') {
      res.status(400).send('Invalid OAuth authorization request.');
      return;
    }

    if (decision === 'deny') {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (state) target.searchParams.set('state', state);
      res.redirect(302, target.toString());
      return;
    }

    const valid = await verifyMcpTokenPlain(mcpToken);
    if (!valid) {
      res.status(401).type('html').send(
        renderAuthorizePage({
          clientName: client.clientName,
          clientId,
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod,
          scope,
          error: 'Invalid MCP token. Generate one in Fortress → Integrations → Configuration and try again.',
        })
      );
      return;
    }

    pruneExpired();
    const code = `nc_${crypto.randomBytes(24).toString('base64url')}`;
    const codeHash = sha256Hex(code);
    authCodes.set(codeHash, {
      codeHash,
      clientId,
      redirectUri,
      codeChallenge,
      scope,
      expiresAt: Date.now() + CODE_TTL_MS,
    });
    capMap(authCodes, MAX_CODES);

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', state);
    res.redirect(302, target.toString());
  });

  // Token Endpoint (authorization_code with PKCE S256 + refresh_token)
  router.post('/oauth/token', oauthLimiter, formParser, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    const body = (req.body ?? {}) as Record<string, unknown>;
    const grantType = String(body.grant_type || '').trim();
    const clientId = String(body.client_id || '').trim();
    const clientSecret = String(body.client_secret || '').trim();

    const client = clients.get(clientId);
    if (!client) {
      res.status(401).json({ error: 'invalid_client', error_description: 'Unknown client_id.' });
      return;
    }
    if (client.clientSecretHash) {
      if (!clientSecret || !safeEqualString(sha256Hex(clientSecret), client.clientSecretHash)) {
        res.status(401).json({ error: 'invalid_client', error_description: 'Invalid client_secret.' });
        return;
      }
    }

    if (grantType === 'authorization_code') {
      pruneExpired();
      const code = String(body.code || '').trim();
      const redirectUri = String(body.redirect_uri || '').trim();
      const codeVerifier = String(body.code_verifier || '').trim();
      if (!code || !codeVerifier) {
        res.status(400).json({ error: 'invalid_request', error_description: 'code and code_verifier are required.' });
        return;
      }
      const codeHash = sha256Hex(code);
      const record = authCodes.get(codeHash);
      authCodes.delete(codeHash); // single-use

      if (!record || record.expiresAt <= Date.now()) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code is invalid or expired.' });
        return;
      }
      if (record.clientId !== clientId || record.redirectUri !== redirectUri) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'client_id or redirect_uri mismatch.' });
        return;
      }
      const computedChallenge = sha256Base64Url(codeVerifier);
      if (!safeEqualString(computedChallenge, record.codeChallenge)) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE code_verifier mismatch.' });
        return;
      }

      res.json(issueTokenPair(clientId, record.scope));
      return;
    }

    if (grantType === 'refresh_token') {
      pruneExpired();
      const rt = String(body.refresh_token || '').trim();
      if (!rt) {
        res.status(400).json({ error: 'invalid_request', error_description: 'refresh_token is required.' });
        return;
      }
      const rtHash = sha256Hex(rt);
      const record = refreshTokens.get(rtHash);
      if (!record || record.expiresAt <= Date.now() || record.clientId !== clientId) {
        refreshTokens.delete(rtHash);
        res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' });
        return;
      }
      refreshTokens.delete(rtHash); // rotate
      res.json(issueTokenPair(clientId, record.scope));
      return;
    }

    res.status(400).json({ error: 'unsupported_grant_type', error_description: 'Supported grants: authorization_code, refresh_token.' });
  });

  return router;
}
