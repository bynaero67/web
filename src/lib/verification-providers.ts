import type { VerificationProvider, VerificationProviderSummary } from '../types/naero.ts';
import { isUrlAllowed } from './fortress-security.ts';

export const LINKVERTISE_ALLOWED_DOMAINS = [
  'linkvertise.com',
  'www.linkvertise.com',
  'link-to.net',
  'link-hub.net',
  'link-target.net',
  'link-center.net',
  'direct-link.net',
  'file-link.net',
] as const;

export const WORKINK_ALLOWED_DOMAINS = [
  'work.ink',
  'www.work.ink',
  'workink.net',
  'www.workink.net',
] as const;

export const PROVIDER_META: Record<
  VerificationProvider,
  {
    id: VerificationProvider;
    label: string;
    shortLabel: string;
    iconUrl: string;
    description: string;
    accentColor: string;
  }
> = {
  lootlabs: {
    id: 'lootlabs',
    label: 'LootLabs',
    shortLabel: 'LootLabs',
    iconUrl: '/assets/providers/lootlabs.png',
    description: 'Dynamic content locker tasks with anti-bypass verification.',
    accentColor: '#9A4DFF',
  },
  linkvertise: {
    id: 'linkvertise',
    label: 'Linkvertise',
    shortLabel: 'Linkvertise',
    iconUrl: '/assets/providers/linkvertise.png',
    description: 'Full Script API dynamic redirects with anti-bypass key token.',
    accentColor: '#FF9900',
  },
  workink: {
    id: 'workink',
    label: 'Work.ink',
    shortLabel: 'Work.ink',
    iconUrl: '/assets/providers/workink.png',
    description: 'Fast checkpoint link with Work.ink API & anti-bypass protection.',
    accentColor: '#008F6B',
  },
};

export const ALL_VERIFICATION_PROVIDERS: VerificationProvider[] = [
  'lootlabs',
  'linkvertise',
  'workink',
];

export function normalizeVerificationProvider(raw: unknown): VerificationProvider {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'linkvertise') return 'linkvertise';
  if (val === 'workink' || val === 'work.ink') return 'workink';
  return 'lootlabs';
}

export function buildProviderSummary(
  id: VerificationProvider,
  enabled: boolean,
  configured: boolean
): VerificationProviderSummary {
  const meta = PROVIDER_META[id];
  return {
    id: meta.id,
    label: meta.label,
    iconUrl: meta.iconUrl,
    description: meta.description,
    enabled,
    configured,
  };
}

export interface ParsedLinkvertiseScript {
  publisherId: string | null;
  whitelistDomains: string[];
  valid: boolean;
}

/**
 * Safely parses a Linkvertise Full Script API snippet (or numeric Publisher ID)
 * purely as text—never executes or injects raw HTML/script into any page.
 */
export function parseLinkvertiseFullScript(rawInput: string | null | undefined): ParsedLinkvertiseScript {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!raw) {
    return { publisherId: null, whitelistDomains: [], valid: false };
  }

  let publisherId: string | null = null;

  // Match plain numeric publisher ID (e.g. "123456")
  if (/^\d{4,12}$/.test(raw)) {
    publisherId = raw;
  }

  // Match linkvertise(123456, { ... })
  if (!publisherId) {
    const callMatch = raw.match(/linkvertise\s*\(\s*['"]?(\d{3,12})['"]?/i);
    if (callMatch?.[1]) {
      publisherId = callMatch[1];
    }
  }

  // Match publisher URL such as https://linkvertise.com/123456/... or https://link-to.net/123456/...
  if (!publisherId) {
    const urlMatch = raw.match(/(?:linkvertise\.com|link-to\.net|link-hub\.net|link-target\.net)\/(\d{3,12})(?:[/?#]|$)/i);
    if (urlMatch?.[1]) {
      publisherId = urlMatch[1];
    }
  }

  // Extract optional whitelist: ["example.com", "naero.cyou"]
  const whitelistDomains: string[] = [];
  const wlMatch = raw.match(/whitelist\s*:\s*\[([^\]]*)\]/i);
  if (wlMatch?.[1]) {
    const items = wlMatch[1].match(/['"]([^'"]+)['"]/g) ?? [];
    for (const item of items) {
      const cleaned = item.slice(1, -1).trim().toLowerCase();
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned) && !whitelistDomains.includes(cleaned)) {
        whitelistDomains.push(cleaned);
      }
    }
  }

  return {
    publisherId,
    whitelistDomains,
    valid: Boolean(publisherId),
  };
}

/**
 * Generates an official Linkvertise Full Script dynamic link pointing to the
 * destination URL (defaults to the server-side anti-bypass callback URL).
 */
export function buildLinkvertiseDynamicUrl(
  publisherId: string,
  destinationUrl: string
): string {
  const cleanId = publisherId.trim().replace(/[^0-9]/g, '');
  if (!cleanId) {
    throw new Error('Linkvertise Publisher ID is missing from the Full Script API.');
  }
  const cleanDest = destinationUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(cleanDest);
  } catch {
    throw new Error('Destination URL must be a valid HTTP/HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Destination URL must use https:// or http://.');
  }
  const randomSlot = Math.floor(Math.random() * 1000);
  const encodedDest = Buffer.from(parsed.toString(), 'utf8').toString('base64');
  return `https://link-to.net/${cleanId}/${randomSlot}/dynamic?r=${encodeURIComponent(encodedDest)}`;
}

/**
 * Validates a Work.ink or Linkvertise URL against strict HTTPS + domain allowlist rules.
 */
export function validateProviderLinkUrl(
  rawUrl: string,
  provider: 'linkvertise' | 'workink',
  extraAllowedDomains: string[] = []
): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const baseDomains =
    provider === 'workink' ? [...WORKINK_ALLOWED_DOMAINS] : [...LINKVERTISE_ALLOWED_DOMAINS];
  const merged = Array.from(
    new Set([...baseDomains, ...extraAllowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean)])
  );
  return isUrlAllowed(trimmed, merged).valid;
}

/**
 * Safely appends per-attempt tracking parameters to a Work.ink / Linkvertise URL.
 */
export function buildProviderCheckpointUrl(
  baseUrl: string,
  clickToken: string,
  checkpointIndex: number,
  callbackUrl?: string | null
): string {
  try {
    const parsed = new URL(baseUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return baseUrl.trim();
    }
    parsed.searchParams.set('puid', clickToken);
    parsed.searchParams.set('cp', String(checkpointIndex));
    if (callbackUrl) {
      parsed.searchParams.set('redirect', callbackUrl);
    }
    return parsed.toString();
  } catch {
    return baseUrl.trim();
  }
}

export interface ProviderAntiBypassVerifyResult {
  ok: boolean;
  verifiedByApi: boolean;
  reason?: string;
}

/**
 * Verifies a Linkvertise anti-bypass hash against the hardcoded official endpoint.
 */
export async function verifyLinkvertiseAntiBypassHash(
  antiBypassToken: string,
  hash: string
): Promise<ProviderAntiBypassVerifyResult> {
  const cleanToken = antiBypassToken.trim();
  const cleanHash = hash.trim();
  if (!cleanToken || !cleanHash) {
    return { ok: false, verifiedByApi: false, reason: 'Missing Linkvertise anti-bypass token or hash.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = new URL('https://publisher.linkvertise.com/api/v1/anti_bypassing');
    url.searchParams.set('token', cleanToken);
    url.searchParams.set('hash', cleanHash);
    const res = await fetch(url.toString(), {
      method: 'POST',
      signal: controller.signal,
    });
    const text = (await res.text()).trim();
    if (!res.ok) {
      return {
        ok: false,
        verifiedByApi: true,
        reason: `Linkvertise anti-bypass rejected (HTTP ${res.status}).`,
      };
    }
    // Official API returns literal "TRUE" or JSON { status: true }
    if (text.toUpperCase() === 'TRUE') {
      return { ok: true, verifiedByApi: true };
    }
    try {
      const parsed = JSON.parse(text) as { status?: boolean };
      if (parsed.status === true) {
        return { ok: true, verifiedByApi: true };
      }
    } catch {
      // non-JSON false response
    }
    return {
      ok: false,
      verifiedByApi: true,
      reason: 'Linkvertise anti-bypass hash was rejected as invalid or expired.',
    };
  } catch {
    return {
      ok: false,
      verifiedByApi: false,
      reason: 'Could not reach Linkvertise anti-bypass verification API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies a Work.ink completion token against the hardcoded official v2 API.
 */
export async function verifyWorkinkToken(
  token: string,
  apiKey?: string | null
): Promise<ProviderAntiBypassVerifyResult> {
  const cleanToken = token.trim();
  if (!cleanToken || cleanToken.length > 512) {
    return { ok: false, verifiedByApi: false, reason: 'Missing or invalid Work.ink token.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const endpoint = `https://work.ink/_api/v2/token/isValid/${encodeURIComponent(cleanToken)}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey?.trim()) {
      headers['X-Api-Key'] = apiKey.trim();
    }
    const res = await fetch(endpoint, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) {
      return {
        ok: false,
        verifiedByApi: true,
        reason: `Work.ink token check failed (HTTP ${res.status}).`,
      };
    }
    const data = (await res.json()) as { valid?: boolean; info?: { deleted?: boolean } };
    if (data.valid === true && !data.info?.deleted) {
      return { ok: true, verifiedByApi: true };
    }
    return {
      ok: false,
      verifiedByApi: true,
      reason: 'Work.ink token is invalid, expired, or already used.',
    };
  } catch {
    return {
      ok: false,
      verifiedByApi: false,
      reason: 'Could not reach Work.ink token verification API.',
    };
  } finally {
    clearTimeout(timer);
  }
}
