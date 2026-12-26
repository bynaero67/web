import type { AuthProvider, NaeroUser } from '../types/naero';

const LEGACY_SESSION_TOKEN_KEY = 'naero_session_token';
const LEGACY_SAVED_USER_KEY = 'naero_saved_user';
const SAVED_IDENTIFIER_STORAGE_KEY = 'naero_saved_identifier';
const LAST_AUTH_PROVIDER_STORAGE_KEY = 'naero_last_auth_provider';

export interface SavedAuthMethodPreference {
  provider: AuthProvider;
  displayName?: string;
  username?: string | null;
  avatarUrl?: string | null;
  highestRole?: { name: string; colorHex: string } | null;
  updatedAt: string;
}

// Ephemeral RAM-only fallback for embedded cross-site iframes where third-party cookies may be blocked.
// Never stored in localStorage, sessionStorage, or any Web Storage API.
let memoryTabSessionToken: string | null = null;

// Remove any legacy tokens/user objects from localStorage on module load.
// Authentication relies strictly on HttpOnly server cookies + /api/auth/session.
export function scrubLegacyLocalStorageAuth(): void {
  try {
    window.localStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_SAVED_USER_KEY);
  } catch {
    // ignore storage access errors
  }
}

scrubLegacyLocalStorageAuth();

export function setMemorySessionToken(token?: string | null): void {
  memoryTabSessionToken = typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getSavedSessionToken(): string | null {
  return null;
}

export function saveSessionAuth(_sessionToken?: string, _user?: NaeroUser): void {
  // No-op: never store authentication tokens or user credentials in localStorage.
  scrubLegacyLocalStorageAuth();
}

export function getSavedUser(): NaeroUser | null {
  return null;
}

export function clearSavedSessionAuth(): void {
  memoryTabSessionToken = null;
  scrubLegacyLocalStorageAuth();
}

export function getSavedLoginIdentifier(): string {
  try {
    return window.localStorage.getItem(SAVED_IDENTIFIER_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLoginIdentifier(identifier: string, remember: boolean): void {
  try {
    if (remember && identifier.trim()) {
      window.localStorage.setItem(SAVED_IDENTIFIER_STORAGE_KEY, identifier.trim());
    } else {
      window.localStorage.removeItem(SAVED_IDENTIFIER_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

const SAFE_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function sanitizeSavedRole(
  raw: unknown
): { name: string; colorHex: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { name?: unknown; colorHex?: unknown };
  const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 64) : '';
  if (!name) return null;
  const colorHex =
    typeof candidate.colorHex === 'string' && SAFE_HEX_COLOR.test(candidate.colorHex.trim())
      ? candidate.colorHex.trim()
      : '#99AAB5';
  return { name, colorHex };
}

export function getLastAuthMethod(): SavedAuthMethodPreference | null {
  try {
    const raw = window.localStorage.getItem(LAST_AUTH_PROVIDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedAuthMethodPreference>;
    if (parsed.provider !== 'discord' && parsed.provider !== 'email') return null;
    return {
      provider: parsed.provider,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName.slice(0, 64) : undefined,
      username: typeof parsed.username === 'string' ? parsed.username.slice(0, 64) : null,
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : null,
      highestRole: sanitizeSavedRole(parsed.highestRole),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function saveLastAuthMethod(
  provider: AuthProvider,
  meta?: {
    displayName?: string;
    username?: string | null;
    avatarUrl?: string | null;
    highestRole?: { name: string; colorHex: string } | null;
  }
): void {
  try {
    const payload: SavedAuthMethodPreference = {
      provider,
      displayName: meta?.displayName?.slice(0, 64),
      username: typeof meta?.username === 'string' ? meta.username.slice(0, 64) : null,
      avatarUrl: meta?.avatarUrl ?? null,
      highestRole: sanitizeSavedRole(meta?.highestRole),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(LAST_AUTH_PROVIDER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function getAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'NaeroClient');
  if (memoryTabSessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryTabSessionToken}`);
  }
  return headers;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const { timeoutMs = 25_000, ...fetchOptions } = options;
  const headers = getAuthHeaders(fetchOptions.headers);
  if (fetchOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const externalSignal = fetchOptions.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });

    let data: T;
    try {
      data = (await response.json()) as T;
    } catch {
      data = {} as T;
    }

    return {
      ok: response.ok,
      status: response.status,
      data,
    };
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'AbortError' && !externalSignal?.aborted;
    return {
      ok: false,
      status: 0,
      data: {
        error: timedOut
          ? 'The server took too long to respond. Please try again.'
          : 'Unable to reach the server. Check your connection and try again.',
      } as T,
    };
  } finally {
    window.clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
