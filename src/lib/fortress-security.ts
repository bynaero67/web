import crypto from 'node:crypto';

const PROCESS_FALLBACK_KEY = crypto.randomBytes(32);

function getConfiguredSecretsInOrder(): Array<{ name: string; value: string }> {
  const candidates: Array<{ name: string; value: string | undefined }> = [
    { name: 'FORTRESS_ENCRYPTION_KEY', value: process.env['FORTRESS_ENCRYPTION_KEY']?.trim() },
    { name: 'AUTH_SECRET', value: process.env['AUTH_SECRET']?.trim() },
    { name: 'BETTER_AUTH_SECRET', value: process.env['BETTER_AUTH_SECRET']?.trim() },
  ];
  return candidates.filter((item): item is { name: string; value: string } => Boolean(item.value));
}

function getSecretMaterial(): Buffer {
  const configured = getConfiguredSecretsInOrder();
  if (configured.length > 0) {
    return crypto.createHash('sha256').update(configured[0].value).digest();
  }
  return PROCESS_FALLBACK_KEY;
}

function getEncryptionKeyCandidates(): Buffer[] {
  const configured = getConfiguredSecretsInOrder();
  const seen = new Set<string>();
  const buffers: Buffer[] = [];
  for (const item of configured) {
    if (seen.has(item.value)) continue;
    seen.add(item.value);
    buffers.push(crypto.createHash('sha256').update(item.value).digest());
  }
  if (buffers.length === 0) {
    buffers.push(PROCESS_FALLBACK_KEY);
  }
  return buffers;
}

export function getEncryptionStatus() {
  const configured = getConfiguredSecretsInOrder();
  return {
    configured: configured.length > 0,
    dedicatedEncryptionKey: Boolean(process.env['FORTRESS_ENCRYPTION_KEY']?.trim()),
    primaryKeySource: configured[0]?.name || 'ephemeral_memory_fallback',
    fallbackCandidates: configured.slice(1).map((c) => c.name),
  };
}

export function isMaskedOrPlaceholderSecret(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed === '__KEEP_SAVED_SECRET__') return true;
  if (trimmed.includes('••••')) return true;
  if (trimmed.startsWith('***')) return true;
  if (/^PASTE_YOUR_/i.test(trimmed)) return true;
  return false;
}

export function hmacKeyHash(rawKey: string): string {
  const normalized = rawKey.trim().toUpperCase();
  return crypto
    .createHmac('sha256', getSecretMaterial())
    .update(`naero:key:${normalized}`)
    .digest('hex');
}

export function hmacTokenHash(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSecretMaterial())
    .update(`naero:token:${rawToken.trim()}`)
    .digest('hex');
}

const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomKeySegment(length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += KEY_ALPHABET[crypto.randomInt(0, KEY_ALPHABET.length)];
  }
  return out;
}

export function generateSecureAccessKey(prefix = 'NR'): string {
  const safePrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10) || 'NR';
  return `${safePrefix}-${randomKeySegment(2)}-${randomKeySegment(3)}-${randomKeySegment(2)}`;
}

export function maskAccessKey(rawKey: string): string {
  const clean = rawKey.trim().toUpperCase();
  const parts = clean.split('-');
  if (parts.length >= 4) {
    const seg1 = parts[1].length > 1 ? `${parts[1][0]}${'•'.repeat(parts[1].length - 1)}` : '•';
    const mid = parts
      .slice(2, -1)
      .map((seg) => '•'.repeat(Math.max(1, seg.length)))
      .join('-');
    const last = parts[parts.length - 1];
    const reveal = last.length >= 4 ? 2 : 1;
    const lastMasked =
      last.length > reveal ? `${'•'.repeat(last.length - reveal)}${last.slice(-reveal)}` : '•';
    return `${parts[0]}-${seg1}-${mid}-${lastMasked}`;
  }
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}••••`;
  }
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function computeChecksum(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

export function sealSecretText(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getSecretMaterial();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function unsealSecretText(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const parts = sealed.split('.');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) return null;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');

  for (const key of getEncryptionKeyCandidates()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // try next key candidate (supports transitioning AUTH_SECRET -> FORTRESS_ENCRYPTION_KEY)
    }
  }
  return null;
}

export function maskSecretPreview(secret: string): string {
  const clean = secret.trim();
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

const DEFAULT_ALLOWED_REDIRECT_DOMAINS = [
  'lootlabs.gg',
  'loot-link.com',
  'lootdest.org',
  'lootdest.info',
  'lootdest.net',
  'loot-links.com',
  'linkvertise.com',
  'naero.cyou',
];

export function isUrlAllowed(
  rawUrl: string,
  allowedDomains: string[] = DEFAULT_ALLOWED_REDIRECT_DOMAINS,
  options?: { allowRelative?: boolean; allowLocalhost?: boolean }
): { valid: boolean; reason?: string; normalized?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'URL cannot be empty.' };
  }
  if (options?.allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { valid: true, normalized: trimmed };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL syntax.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only http/https protocols are permitted.' };
  }
  if (
    parsed.protocol === 'http:' &&
    !(options?.allowLocalhost && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
  ) {
    return { valid: false, reason: 'HTTPS is required for external destinations.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    options?.allowLocalhost &&
    (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.run.app'))
  ) {
    return { valid: true, normalized: parsed.toString() };
  }
  const normalizedList = allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  const matchesDomain = normalizedList.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );
  if (!matchesDomain) {
    return {
      valid: false,
      reason: `Domain "${hostname}" is not in the Fortress redirect allowlist.`,
    };
  }
  return { valid: true, normalized: parsed.toString() };
}

export function buildLootlabsCheckpointUrl(
  baseUrl: string,
  clickToken: string,
  checkpointIndex: number,
  returnUrl?: string
): string {
  const url = new URL(baseUrl);
  const hash = url.hash;
  const rawSearch = url.search.startsWith('?') ? url.search.slice(1) : '';
  const kept = rawSearch
    ? rawSearch.split('&').filter((part) => {
        if (!part) return false;
        const eqIdx = part.indexOf('=');
        const key = eqIdx === -1 ? part : part.slice(0, eqIdx);
        return key !== 'puid' && key !== 'cp' && key !== 'r';
      })
    : [];
  // Documented LootLabs parameter: &puid=UNIQUE_SESSION_CLICK_ID (returned as click_id on S2S postback)
  kept.push(`puid=${encodeURIComponent(clickToken)}`);
  kept.push(`cp=${encodeURIComponent(String(checkpointIndex))}`);
  if (returnUrl) {
    kept.push(`r=${encodeURIComponent(returnUrl)}`);
  }
  return `${url.origin}${url.pathname}?${kept.join('&')}${hash}`;
}

export interface AntiBypassTokenPayload {
  s: string; // sessionId
  u: string; // userId or ''
  cp: number; // checkpointIndex
  c: string; // clickToken
  n: string; // single-use nonce
  exp: number; // epoch ms expiration
}

function getAntiBypassSigningKey(customToken?: string | null): Buffer {
  const custom = customToken?.trim() || 'naero-default-ab-salt';
  return crypto
    .createHmac('sha256', getSecretMaterial())
    .update(`naero:anti-bypass:key:${custom}`)
    .digest();
}

export function issueAntiBypassToken(
  payload: AntiBypassTokenPayload,
  customAntiBypassToken?: string | null
): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getAntiBypassSigningKey(customAntiBypassToken))
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyAntiBypassToken(
  rawToken: string,
  customAntiBypassToken?: string | null
): { valid: boolean; reason?: string; payload?: AntiBypassTokenPayload } {
  const clean = rawToken.trim();
  const dotIdx = clean.indexOf('.');
  if (dotIdx <= 0 || dotIdx === clean.length - 1) {
    return { valid: false, reason: 'Malformed anti-bypass token.' };
  }
  const payloadB64 = clean.slice(0, dotIdx);
  const sigB64 = clean.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) {
    return { valid: false, reason: 'Invalid anti-bypass token structure.' };
  }

  const expectedSigB64 = crypto
    .createHmac('sha256', getAntiBypassSigningKey(customAntiBypassToken))
    .update(payloadB64)
    .digest('base64url');

  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  const actualBuf = Buffer.from(sigB64, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { valid: false, reason: 'Anti-bypass token signature mismatch.' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Partial<AntiBypassTokenPayload>;
    if (
      typeof parsed.s !== 'string' ||
      typeof parsed.u !== 'string' ||
      typeof parsed.cp !== 'number' ||
      typeof parsed.c !== 'string' ||
      typeof parsed.n !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return { valid: false, reason: 'Incomplete anti-bypass token payload.' };
    }
    if (parsed.exp <= Date.now()) {
      return { valid: false, reason: 'Anti-bypass token has expired.' };
    }
    return { valid: true, payload: parsed as AntiBypassTokenPayload };
  } catch {
    return { valid: false, reason: 'Unreadable anti-bypass token payload.' };
  }
}

export function buildPerUserReturnUrl(
  baseReturnUrl: string,
  checkpointIndex: number,
  clickToken: string,
  antiBypassToken?: string | null
): string {
  const url = new URL(baseReturnUrl);
  url.searchParams.set('cp', String(checkpointIndex));
  url.searchParams.set('click_id', clickToken);
  if (antiBypassToken) {
    url.searchParams.set('ab', antiBypassToken);
  }
  return url.toString();
}

const SENSITIVE_KEY_PATTERN = /(password|secret|token|hash|otp|keyValue|rawKey|cookie|authorization)/i;

export function sanitizeAuditMetadata(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(k) && !k.toLowerCase().includes('preview') && !k.toLowerCase().includes('prefix')) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string' && v.length > 240) {
      out[k] = `${v.slice(0, 240)}…`;
    } else {
      out[k] = v;
    }
  }
  return out;
}
