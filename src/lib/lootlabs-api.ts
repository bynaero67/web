import { isUrlAllowed } from './fortress-security.ts';

// Hardcoded official LootLabs API endpoints (prevents SSRF against arbitrary hosts)
const LOOTLABS_CONTENT_LOCKER_API = 'https://creators.lootlabs.gg/api/public/content_locker';
const LOOTLABS_URL_ENCRYPTOR_API = 'https://creators.lootlabs.gg/api/public/url_encryptor';

export const LOOTLABS_AD_TIERS = [
  { value: 1, label: 'Trending & Recommended' },
  { value: 2, label: 'Gaming Offers & Recommendations' },
  { value: 3, label: 'Profit Maximization' },
  { value: 4, label: 'Max Profit & Software Products' },
] as const;

export const LOOTLABS_THEMES = [
  { value: 1, label: 'Classic' },
  { value: 2, label: 'Sims' },
  { value: 3, label: 'Minecraft' },
  { value: 4, label: 'GTA' },
  { value: 5, label: 'Space' },
] as const;

export interface CreateFreshLootlabsLinkInput {
  apiToken: string;
  title: string;
  destinationUrl: string;
  tierId?: number;
  numberOfTasks?: number;
  theme?: number;
  thumbnail?: string | null;
  allowedDomains?: string[];
}

export interface CreateFreshLootlabsLinkResult {
  ok: boolean;
  lootUrl?: string;
  shortCode?: string;
  tierId: number;
  numberOfTasks: number;
  theme: number;
  thumbnail?: string;
  error?: string;
  latencyMs: number;
}

export interface EncryptLootlabsUrlInput {
  apiToken: string;
  destinationUrl: string;
}

export interface EncryptLootlabsUrlResult {
  ok: boolean;
  encryptedData?: string;
  error?: string;
  latencyMs: number;
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function sanitizeThumbnailUrl(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function extractLootlabsUrlFromResponse(parsed: unknown): { lootUrl?: string; shortCode?: string } {
  if (!parsed || typeof parsed !== 'object') return {};
  const record = parsed as Record<string, unknown>;
  const msg = record.message;

  const readCandidate = (obj: Record<string, unknown>): { lootUrl?: string; shortCode?: string } => {
    const urlCandidate =
      (typeof obj.loot_url === 'string' && obj.loot_url.trim()) ||
      (typeof obj.url === 'string' && obj.url.trim()) ||
      (typeof obj.link === 'string' && obj.link.trim()) ||
      '';
    const shortCode = typeof obj.short === 'string' && obj.short.trim() ? obj.short.trim() : undefined;
    return urlCandidate ? { lootUrl: urlCandidate, shortCode } : {};
  };

  if (Array.isArray(msg) && msg.length > 0 && msg[0] && typeof msg[0] === 'object') {
    const found = readCandidate(msg[0] as Record<string, unknown>);
    if (found.lootUrl) return found;
  }
  if (msg && typeof msg === 'object' && !Array.isArray(msg)) {
    const found = readCandidate(msg as Record<string, unknown>);
    if (found.lootUrl) return found;
  }
  if (typeof record.loot_url === 'string' && record.loot_url.trim()) {
    return { lootUrl: record.loot_url.trim() };
  }
  if (typeof record.url === 'string' && record.url.trim()) {
    return { lootUrl: record.url.trim() };
  }
  return {};
}

export async function createFreshLootlabsLink(
  input: CreateFreshLootlabsLinkInput
): Promise<CreateFreshLootlabsLinkResult> {
  const started = Date.now();
  const token = input.apiToken.trim();
  const tierId = clampInt(input.tierId, 1, 4, 1);
  const numberOfTasks = clampInt(input.numberOfTasks, 1, 5, 3);
  const theme = clampInt(input.theme, 1, 5, 1);
  const thumbnail = sanitizeThumbnailUrl(input.thumbnail);

  if (!token) {
    return {
      ok: false,
      tierId,
      numberOfTasks,
      theme,
      thumbnail,
      error: 'LootLabs API token is empty.',
      latencyMs: 0,
    };
  }

  // LootLabs content locker strictly caps title at 30 characters
  const safeTitle = (input.title.trim() || 'Naero Access').slice(0, 30);

  const payload: Record<string, unknown> = {
    title: safeTitle,
    url: input.destinationUrl,
    tier_id: tierId,
    number_of_tasks: numberOfTasks,
    theme,
  };
  if (thumbnail) {
    payload.thumbnail = thumbnail;
  }

  try {
    const response = await fetch(LOOTLABS_CONTENT_LOCKER_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const latencyMs = Date.now() - started;
    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};

    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        tierId,
        numberOfTasks,
        theme,
        thumbnail,
        error: `LootLabs returned non-JSON status ${response.status}.`,
        latencyMs,
      };
    }

    if (!response.ok || parsed.type === 'error') {
      const errMsg =
        typeof parsed.message === 'string'
          ? parsed.message
          : typeof parsed.error === 'string'
            ? parsed.error
            : `LootLabs API failed (HTTP ${response.status}).`;
      return { ok: false, tierId, numberOfTasks, theme, thumbnail, error: errMsg, latencyMs };
    }

    const extracted = extractLootlabsUrlFromResponse(parsed);
    if (!extracted.lootUrl) {
      return {
        ok: false,
        tierId,
        numberOfTasks,
        theme,
        thumbnail,
        error: 'LootLabs API succeeded without returning a loot_url.',
        latencyMs,
      };
    }

    const domainCheck = isUrlAllowed(
      extracted.lootUrl,
      input.allowedDomains?.length ? input.allowedDomains : undefined,
      { allowLocalhost: false }
    );
    if (!domainCheck.valid || !domainCheck.normalized) {
      return {
        ok: false,
        tierId,
        numberOfTasks,
        theme,
        thumbnail,
        error: `Returned LootLabs URL failed allowlist check: ${domainCheck.reason || 'untrusted domain'}`,
        latencyMs,
      };
    }

    return {
      ok: true,
      lootUrl: domainCheck.normalized,
      shortCode: extracted.shortCode,
      tierId,
      numberOfTasks,
      theme,
      thumbnail,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'LootLabs API request timed out.';
    return { ok: false, tierId, numberOfTasks, theme, thumbnail, error: message, latencyMs };
  }
}

/**
 * Calls LootLabs' official Anti-Bypass URL Encryptor API (`url_encryptor`).
 * Returns the encrypted `data` token to append as `&data=<encryptedData>` on a base LootLabs link,
 * ensuring dynamic per-user redirect destinations cannot be spoofed or skipped.
 */
export async function encryptLootlabsAntiBypassUrl(
  input: EncryptLootlabsUrlInput
): Promise<EncryptLootlabsUrlResult> {
  const started = Date.now();
  const token = input.apiToken.trim();
  const destinationUrl = input.destinationUrl.trim();
  if (!token) {
    return { ok: false, error: 'LootLabs API token is empty.', latencyMs: 0 };
  }
  if (!destinationUrl) {
    return { ok: false, error: 'Destination URL is empty.', latencyMs: 0 };
  }

  try {
    const response = await fetch(LOOTLABS_URL_ENCRYPTOR_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ destination_url: destinationUrl }),
      signal: AbortSignal.timeout(8000),
    });

    const latencyMs = Date.now() - started;
    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: `LootLabs URL Encryptor returned non-JSON status ${response.status}.`,
        latencyMs,
      };
    }

    if (!response.ok || parsed.type === 'error') {
      const errMsg =
        typeof parsed.message === 'string'
          ? parsed.message
          : typeof parsed.error === 'string'
            ? parsed.error
            : `LootLabs URL Encryptor failed (HTTP ${response.status}).`;
      return { ok: false, error: errMsg, latencyMs };
    }

    const encrypted =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : typeof parsed.data === 'string' && parsed.data.trim()
          ? parsed.data.trim()
          : '';

    if (!encrypted) {
      return {
        ok: false,
        error: 'LootLabs URL Encryptor did not return encrypted data.',
        latencyMs,
      };
    }

    return { ok: true, encryptedData: encrypted, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'LootLabs URL Encryptor request timed out.';
    return { ok: false, error: message, latencyMs };
  }
}

export function attachEncryptedDataToLootlabsLink(baseLootUrl: string, encryptedData: string): string {
  const url = new URL(baseLootUrl);
  const encoded = encodeURIComponent(encryptedData);
  const hash = url.hash;
  const rawSearch = url.search.startsWith('?') ? url.search.slice(1) : '';
  const parts = rawSearch
    ? rawSearch.split('&').filter((part) => part && part !== 'data' && !part.startsWith('data='))
    : [];
  parts.push(`data=${encoded}`);
  return `${url.origin}${url.pathname}?${parts.join('&')}${hash}`;
}
