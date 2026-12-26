import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fortressStore } from '../db/fortress-store.ts';
import type { DiscordClaimedKey, DiscordProfileSummary, DiscordRoleBadge } from '../types/naero.ts';
import { getActiveDiscordBotCredentials } from './bot-host.ts';

export const DEFAULT_DISCORD_CLIENT_ID = '1583121698671304776';
export const DEFAULT_SUPABASE_URL = 'https://bwzqshlvgvbmyhoawquh.supabase.co';
export const SUPABASE_DISCORD_CALLBACK_URL = `${DEFAULT_SUPABASE_URL}/auth/v1/callback`;
export const DISCORD_STATE_COOKIE_NAME = 'naero_discord_oauth_nonce';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const ROLE_CACHE_TTL_MS = 60 * 1000;

interface PendingDiscordState {
  nonceHash: string;
  mode: 'login' | 'register' | 'link';
  linkUserId?: string;
  expiresAt: number;
}

interface StoredDiscordLinks {
  byUserId: Record<string, DiscordProfileSummary>;
  userIdByDiscordId: Record<string, string>;
  lastAuthProviderByUserId: Record<string, 'discord' | 'email'>;
  lastAuthProviderBySessionHash?: Record<string, 'discord' | 'email'>;
}

interface CachedGuildMeta {
  guildName: string;
  rolesById: Map<string, DiscordRoleBadge>;
  fetchedAt: number;
}

const gStore = globalThis as typeof globalThis & {
  __naeroDiscordPendingStates?: Map<string, PendingDiscordState>;
  __naeroDiscordGuildCache?: Map<string, CachedGuildMeta>;
};

const pendingStates = (gStore.__naeroDiscordPendingStates ??= new Map());
const guildCache = (gStore.__naeroDiscordGuildCache ??= new Map());

const LINKS_FILE_PATH = path.resolve('data', 'discord-profiles.json');
const BOT_JSON_DB_PATH = path.resolve('naero-bot', 'data', 'naero.json');

let memoryLinks: StoredDiscordLinks | null = null;

function loadLinksStore(): StoredDiscordLinks {
  if (memoryLinks) return memoryLinks;
  try {
    if (fs.existsSync(LINKS_FILE_PATH)) {
      const raw = fs.readFileSync(LINKS_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredDiscordLinks>;
      memoryLinks = {
        byUserId: parsed.byUserId && typeof parsed.byUserId === 'object' ? parsed.byUserId : {},
        userIdByDiscordId:
          parsed.userIdByDiscordId && typeof parsed.userIdByDiscordId === 'object'
            ? parsed.userIdByDiscordId
            : {},
        lastAuthProviderByUserId:
          parsed.lastAuthProviderByUserId && typeof parsed.lastAuthProviderByUserId === 'object'
            ? parsed.lastAuthProviderByUserId
            : {},
        lastAuthProviderBySessionHash:
          parsed.lastAuthProviderBySessionHash &&
          typeof parsed.lastAuthProviderBySessionHash === 'object'
            ? parsed.lastAuthProviderBySessionHash
            : {},
      };
      return memoryLinks;
    }
  } catch {
    // ignore malformed file and initialize cleanly
  }
  memoryLinks = {
    byUserId: {},
    userIdByDiscordId: {},
    lastAuthProviderByUserId: {},
    lastAuthProviderBySessionHash: {},
  };
  return memoryLinks;
}

function saveLinksStore(data: StoredDiscordLinks): void {
  memoryLinks = data;
  try {
    fs.mkdirSync(path.dirname(LINKS_FILE_PATH), { recursive: true });
    const tmp = `${LINKS_FILE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, LINKS_FILE_PATH);
  } catch {
    // non-fatal on read-only filesystems
  }
}

export function getDiscordProfileForUser(userId: string): DiscordProfileSummary | null {
  if (!userId) return null;
  const store = loadLinksStore();
  return store.byUserId[userId] ?? null;
}

export function findUserIdByDiscordId(discordId: string): string | null {
  if (!discordId) return null;
  const store = loadLinksStore();
  return store.userIdByDiscordId[discordId] ?? null;
}

export function saveDiscordProfileLink(userId: string, profile: DiscordProfileSummary): void {
  const store = loadLinksStore();
  const prevUserForDiscord = store.userIdByDiscordId[profile.discordId];
  if (prevUserForDiscord && prevUserForDiscord !== userId) {
    delete store.byUserId[prevUserForDiscord];
  }
  const prevProfileForUser = store.byUserId[userId];
  if (prevProfileForUser && prevProfileForUser.discordId !== profile.discordId) {
    delete store.userIdByDiscordId[prevProfileForUser.discordId];
  }
  store.byUserId[userId] = profile;
  store.userIdByDiscordId[profile.discordId] = userId;
  saveLinksStore(store);
}

export function getLastAuthProviderForUser(userId: string): 'discord' | 'email' | null {
  if (!userId) return null;
  const store = loadLinksStore();
  const provider = store.lastAuthProviderByUserId[userId];
  return provider === 'discord' || provider === 'email' ? provider : null;
}

export function setLastAuthProviderForUser(userId: string, provider: 'discord' | 'email'): void {
  if (!userId) return;
  const store = loadLinksStore();
  store.lastAuthProviderByUserId[userId] = provider;
  saveLinksStore(store);
}

const MAX_SESSION_PROVIDERS = 1000;

export function getAuthProviderForSession(sessionTokenHash: string | null | undefined): 'discord' | 'email' | null {
  if (!sessionTokenHash) return null;
  const store = loadLinksStore();
  const map = store.lastAuthProviderBySessionHash;
  const provider = map ? map[sessionTokenHash] : undefined;
  return provider === 'discord' || provider === 'email' ? provider : null;
}

export function setAuthProviderForSession(sessionTokenHash: string, provider: 'discord' | 'email'): void {
  if (!sessionTokenHash) return;
  const store = loadLinksStore();
  const map = (store.lastAuthProviderBySessionHash ??= {});
  map[sessionTokenHash] = provider;
  const keys = Object.keys(map);
  if (keys.length > MAX_SESSION_PROVIDERS) {
    for (const oldKey of keys.slice(0, keys.length - MAX_SESSION_PROVIDERS)) {
      delete map[oldKey];
    }
  }
  saveLinksStore(store);
}

export function deleteAuthProviderForSession(sessionTokenHash: string | null | undefined): void {
  if (!sessionTokenHash) return;
  const store = loadLinksStore();
  if (store.lastAuthProviderBySessionHash && store.lastAuthProviderBySessionHash[sessionTokenHash]) {
    delete store.lastAuthProviderBySessionHash[sessionTokenHash];
    saveLinksStore(store);
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createDiscordOAuthState(
  mode: 'login' | 'register' | 'link',
  linkUserId?: string
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    mode,
    linkUserId,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeDiscordOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; mode: 'login' | 'register' | 'link'; linkUserId?: string } {
  if (!incomingState || !cookieNonce) {
    return { valid: false, mode: 'login' };
  }
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, mode: 'login' };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) {
    return { valid: false, mode: 'login' };
  }
  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  return { valid: ok, mode: entry.mode, linkUserId: entry.linkUserId };
}

export function getDiscordOAuthConfig() {
  const clientId =
    process.env['DISCORD_CLIENT_ID']?.trim() ||
    process.env['CLIENT_ID']?.trim() ||
    DEFAULT_DISCORD_CLIENT_ID;
  const clientSecret = process.env['DISCORD_CLIENT_SECRET']?.trim() || '';
  const supabaseUrl = (process.env['SUPABASE_URL']?.trim() || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const supabaseCallbackUrl = `${supabaseUrl}/auth/v1/callback`;
  const authorizeUrl =
    `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}` +
    `&response_type=code&redirect_uri=${encodeURIComponent(supabaseCallbackUrl)}` +
    `&scope=identify+guilds`;
  const mode: 'direct' | 'supabase' = clientSecret ? 'direct' : 'supabase';
  return {
    clientId,
    clientSecret,
    hasClientSecret: Boolean(clientSecret),
    supabaseUrl,
    supabaseCallbackUrl,
    authorizeUrl,
    mode,
  };
}

export function buildDiscordAvatarUrl(
  userId: string,
  avatarHash: string | null | undefined,
  guildId?: string,
  memberAvatarHash?: string | null
): string {
  if (guildId && memberAvatarHash) {
    const ext = memberAvatarHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/guilds/${encodeURIComponent(guildId)}/users/${encodeURIComponent(userId)}/avatars/${encodeURIComponent(memberAvatarHash)}.${ext}?size=256`;
  }
  if (avatarHash) {
    const ext = avatarHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(userId)}/${encodeURIComponent(avatarHash)}.${ext}?size=256`;
  }
  try {
    const index = Number((BigInt(userId) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return 'https://cdn.discordapp.com/embed/avatars/0.png';
  }
}

function intColorToHex(colorInt: number | undefined): string {
  if (!colorInt || colorInt <= 0) return '#99AAB5';
  return `#${colorInt.toString(16).padStart(6, '0').toUpperCase()}`;
}

export interface DiscordUserIdentity {
  id: string;
  username: string;
  globalName?: string | null;
  avatar?: string | null;
  email?: string | null;
}

export async function fetchDiscordIdentityWithToken(accessToken: string): Promise<DiscordUserIdentity> {
  const resp = await fetch('https://discord.com/api/v10/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) {
    throw new Error('Could not verify your Discord account with Discord API.');
  }
  const data = (await resp.json()) as {
    id?: string;
    username?: string;
    global_name?: string | null;
    avatar?: string | null;
    email?: string | null;
  };
  if (!data.id || !data.username) {
    throw new Error('Discord returned an incomplete user profile.');
  }
  return {
    id: String(data.id),
    username: String(data.username),
    globalName: data.global_name ?? null,
    avatar: data.avatar ?? null,
    email: data.email ?? null,
  };
}

export async function fetchDiscordIdentityWithSupabase(
  supabaseAccessToken: string,
  supabaseUrl: string
): Promise<DiscordUserIdentity | null> {
  const anonKey = process.env['SUPABASE_ANON_KEY']?.trim() || process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim() || '';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${supabaseAccessToken}`,
  };
  if (anonKey) headers['apikey'] = anonKey;

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return null;
  const user = (await resp.json()) as {
    email?: string;
    user_metadata?: Record<string, unknown>;
    identities?: Array<{ provider?: string; id?: string; identity_data?: Record<string, unknown> }>;
  };
  const discordIdentity = user.identities?.find((i) => i.provider === 'discord');
  const meta = (discordIdentity?.identity_data ?? user.user_metadata ?? {}) as Record<string, unknown>;
  const providerId = String(meta['provider_id'] || meta['sub'] || discordIdentity?.id || '').trim();
  if (!/^\d{15,22}$/.test(providerId)) return null;

  const fullName = String(meta['full_name'] || meta['custom_claims']?.toString() || meta['name'] || '').trim();
  const preferred = String(
    meta['preferred_username'] || meta['user_name'] || fullName || `discord_${providerId.slice(-4)}`
  ).trim();
  const avatarUrlRaw = String(meta['avatar_url'] || meta['picture'] || '').trim();
  const hashMatch = avatarUrlRaw.match(/\/avatars\/\d+\/([a-zA-Z0-9_]+)\./);

  return {
    id: providerId,
    username: preferred,
    globalName: fullName || preferred,
    avatar: hashMatch ? hashMatch[1] : null,
    email: user.email || (typeof meta['email'] === 'string' ? meta['email'] : null),
  };
}

async function fetchGuildMetaWithBot(botToken: string, guildId: string): Promise<CachedGuildMeta | null> {
  const cached = guildCache.get(guildId);
  if (cached && Date.now() - cached.fetchedAt < ROLE_CACHE_TTL_MS) {
    return cached;
  }

  try {
    const [guildResp, rolesResp] = await Promise.all([
      fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}`, {
        headers: { Authorization: `Bot ${botToken}` },
        signal: AbortSignal.timeout(10_000),
      }),
      fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles`, {
        headers: { Authorization: `Bot ${botToken}` },
        signal: AbortSignal.timeout(10_000),
      }),
    ]);

    const guildName = guildResp.ok
      ? String(((await guildResp.json()) as { name?: string }).name || 'Naero Server')
      : 'Naero Server';
    const rolesById = new Map<string, DiscordRoleBadge>();
    if (rolesResp.ok) {
      const roles = (await rolesResp.json()) as Array<{
        id: string;
        name: string;
        color?: number;
        position?: number;
      }>;
      for (const r of roles) {
        if (!r.id || r.name === '@everyone') continue;
        rolesById.set(r.id, {
          id: r.id,
          name: r.name,
          colorHex: intColorToHex(r.color),
          position: Number(r.position ?? 0),
        });
      }
    }

    const meta: CachedGuildMeta = { guildName, rolesById, fetchedAt: Date.now() };
    guildCache.set(guildId, meta);
    return meta;
  } catch {
    return null;
  }
}

export async function verifyDiscordMemberWithBot(
  identity: DiscordUserIdentity,
  userAccessToken?: string | null
): Promise<{
  allowed: boolean;
  reason?: string;
  profile: DiscordProfileSummary;
}> {
  const { token: botToken, guildId, ownerId } = await getActiveDiscordBotCredentials();
  const baseProfile: DiscordProfileSummary = {
    discordId: identity.id,
    username: identity.username,
    displayName: identity.globalName || identity.username,
    avatarUrl: buildDiscordAvatarUrl(identity.id, identity.avatar),
    inServer: false,
    serverName: null,
    highestRole: null,
    roles: [],
    verifiedByBot: false,
    isOwner: Boolean(ownerId && ownerId === identity.id),
    joinedAt: null,
    syncedAt: new Date().toISOString(),
  };

  // Primary: Use the Naero Discord bot token to verify server membership, exact roles, server nickname, and PFP
  if (botToken && guildId) {
    try {
      const memberResp = await fetch(
        `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(identity.id)}`,
        {
          headers: { Authorization: `Bot ${botToken}` },
          signal: AbortSignal.timeout(10_000),
        }
      );

      if (memberResp.status === 404) {
        return {
          allowed: false,
          reason: 'You are not in the Naero Discord server yet. Join the server first, then sign in with Discord.',
          profile: { ...baseProfile, inServer: false, verifiedByBot: true },
        };
      }

      if (memberResp.ok) {
        const member = (await memberResp.json()) as {
          nick?: string | null;
          avatar?: string | null;
          roles?: string[];
          joined_at?: string | null;
          user?: {
            username?: string;
            global_name?: string | null;
            avatar?: string | null;
          };
        };

        const meta = await fetchGuildMetaWithBot(botToken, guildId);
        const mappedRoles: DiscordRoleBadge[] = [];
        for (const roleId of member.roles || []) {
          const found = meta?.rolesById.get(roleId);
          if (found) mappedRoles.push(found);
        }
        mappedRoles.sort((a, b) => b.position - a.position);

        const resolvedUsername = member.user?.username || identity.username;
        const resolvedDisplay =
          member.nick || member.user?.global_name || identity.globalName || resolvedUsername;
        const resolvedAvatar = buildDiscordAvatarUrl(
          identity.id,
          member.user?.avatar ?? identity.avatar,
          guildId,
          member.avatar ?? null
        );

        return {
          allowed: true,
          profile: {
            discordId: identity.id,
            username: resolvedUsername,
            displayName: resolvedDisplay,
            avatarUrl: resolvedAvatar,
            inServer: true,
            serverName: meta?.guildName || 'Naero Server',
            highestRole: mappedRoles[0] ?? null,
            roles: mappedRoles,
            verifiedByBot: true,
            isOwner: Boolean(ownerId && ownerId === identity.id),
            joinedAt: member.joined_at ?? null,
            syncedAt: new Date().toISOString(),
          },
        };
      }
    } catch {
      // Fall through to OAuth guilds check if Discord REST temporarily times out
    }
  }

  // Fallback: Verify membership using the user's OAuth guilds scope
  if (userAccessToken && guildId) {
    try {
      const guildsResp = await fetch('https://discord.com/api/v10/users/@me/guilds', {
        headers: { Authorization: `Bearer ${userAccessToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (guildsResp.ok) {
        const guilds = (await guildsResp.json()) as Array<{ id: string; name: string }>;
        const match = guilds.find((g) => g.id === guildId);
        if (!match) {
          return {
            allowed: false,
            reason: 'You are not in the Naero Discord server yet. Join the server first, then sign in with Discord.',
            profile: { ...baseProfile, inServer: false, verifiedByBot: false },
          };
        }
        return {
          allowed: true,
          profile: {
            ...baseProfile,
            inServer: true,
            serverName: match.name,
            verifiedByBot: false,
          },
        };
      }
    } catch {
      // ignore transient network error
    }
  }

  // If guildId / bot token is not yet configured in the environment, still allow verified Discord sign-in
  return {
    allowed: true,
    profile: {
      ...baseProfile,
      inServer: !guildId,
      serverName: guildId ? null : 'Server check pending bot config',
      verifiedByBot: false,
    },
  };
}

export async function getClaimedDiscordKeys(discordId: string): Promise<DiscordClaimedKey[]> {
  const cleanId = String(discordId || '').trim();
  if (!cleanId) return [];

  const seen = new Set<string>();
  const results: DiscordClaimedKey[] = [];

  // 1. Keys claimed via Fortress Bot Key Bridge (discord:<id>)
  try {
    const bridgeKeys = await fortressStore.listAllKeysForBotOwner(`discord:${cleanId}`);
    for (const k of bridgeKeys) {
      const keyVal = k.key || k.keyPreview;
      if (!keyVal || seen.has(keyVal)) continue;
      seen.add(keyVal);
      results.push({
        keyValue: keyVal,
        keyPreview: k.keyPreview,
        tier: k.tier,
        status: k.status,
        source: 'fortress_bridge',
        claimedAt: k.createdAt.toISOString(),
        expiresAt: k.expiresAt.toISOString(),
      });
    }
  } catch {
    // non-fatal
  }

  // 2. Keys claimed inside the embedded naero-bot JSON fallback DB
  try {
    if (fs.existsSync(BOT_JSON_DB_PATH)) {
      const raw = fs.readFileSync(BOT_JSON_DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as {
        keys?: Array<{
          key_value?: string;
          tier?: string;
          status?: string;
          claimed_by?: string | null;
          claimed_at?: string | null;
        }>;
      };
      const rows = Array.isArray(parsed.keys) ? parsed.keys : [];
      for (const r of rows) {
        if (String(r.claimed_by || '') !== cleanId || !r.key_value) continue;
        const val = String(r.key_value);
        if (seen.has(val)) continue;
        seen.add(val);
        results.push({
          keyValue: val,
          keyPreview: val.length > 10 ? `${val.slice(0, 6)}...${val.slice(-4)}` : val,
          tier: String(r.tier || 'Standard'),
          status: String(r.status || 'claimed'),
          source: 'discord_bot',
          claimedAt: r.claimed_at || null,
          expiresAt: null,
        });
      }
    }
  } catch {
    // non-fatal
  }

  results.sort((a, b) => {
    const ta = a.claimedAt ? new Date(a.claimedAt).getTime() : 0;
    const tb = b.claimedAt ? new Date(b.claimedAt).getTime() : 0;
    return tb - ta;
  });

  return results;
}

export function renderDiscordPopupCallbackHtml(payload: Record<string, unknown>, targetOrigin?: string): string {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const safeOriginExpr = targetOrigin ? JSON.stringify(targetOrigin) : 'window.location.origin';
  const ok = payload['status'] !== 'error' && payload['status'] !== 'not-in-server';
  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Naero · Discord Sign-In</title></head>
  <body style="background:#0d0d0d;color:#ededed;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <p style="font-size:14px;color:${ok ? '#ededed' : '#fca5a5'};margin:0 0 8px;">${
        ok ? 'Finishing Discord verification...' : 'Unable to complete Discord sign-in.'
      }</p>
      <p style="font-size:12px;color:#71717a;margin:0;">This window will close automatically.</p>
    </div>
    <script>
      (function () {
        var msg = Object.assign({ type: 'naero-discord-auth' }, ${safeJson});
        var origin = ${safeOriginExpr};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, origin);
            window.close();
            return;
          }
        } catch (e) {}
        if (msg.status === 'error' || msg.status === 'not-in-server') {
          window.location.replace('/login?discordError=' + encodeURIComponent(msg.error || 'Discord sign-in failed.'));
        } else {
          window.location.replace('/keys');
        }
      })();
    </script>
  </body>
</html>`;
}

export function renderSupabaseDiscordHashCallbackHtml(): string {
  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Naero · Verifying Discord</title></head>
  <body style="background:#0d0d0d;color:#ededed;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <p style="font-size:14px;color:#ededed;margin:0 0 8px;">Verifying your Discord account with Naero Bot...</p>
      <p style="font-size:12px;color:#71717a;margin:0;">This window will close automatically.</p>
    </div>
    <script>
      (function () {
        var hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
        var query = new URLSearchParams(window.location.search || '');
        var err = hash.get('error_description') || hash.get('error') || query.get('error_description') || query.get('error');
        var supabaseAccessToken = hash.get('access_token') || '';
        var providerToken = hash.get('provider_token') || '';
        var payload = err
          ? { type: 'naero-discord-auth', status: 'error', error: err }
          : (supabaseAccessToken || providerToken)
            ? {
                type: 'naero-discord-auth',
                status: 'supabase-tokens',
                supabaseAccessToken: supabaseAccessToken,
                providerToken: providerToken,
              }
            : { type: 'naero-discord-auth', status: 'error', error: 'No Discord verification token returned.' };
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, window.location.origin);
            window.close();
            return;
          }
        } catch (e) {}
        if (payload.status === 'supabase-tokens') {
          var params = new URLSearchParams();
          if (providerToken) params.set('discordProviderToken', providerToken);
          if (supabaseAccessToken) params.set('discordSupabaseToken', supabaseAccessToken);
          window.location.replace('/login?' + params.toString());
        } else {
          window.location.replace('/login?discordError=' + encodeURIComponent(payload.error || 'Discord sign-in failed.'));
        }
      })();
    </script>
  </body>
</html>`;
}
