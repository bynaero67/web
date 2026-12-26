import { fortressStore } from '../db/fortress-store.ts';
import type { BotCustomInviteLink } from '../db/schema.ts';
import { discordApiRequest, loadDecryptedBotEnv, pushLog } from './bot-host.ts';

interface DiscordGuildRaw {
  id: string;
  name: string;
  icon?: string | null;
  banner?: string | null;
  vanity_url_code?: string | null;
}

interface DiscordChannelRaw {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
  position?: number;
}

interface DiscordInviteRaw {
  code: string;
  guild?: { id: string; name: string };
  channel?: { id: string; name: string; type?: number };
  inviter?: { id: string; username: string; global_name?: string | null };
  uses?: number;
  max_uses?: number;
  max_age?: number;
  temporary?: boolean;
  created_at?: string;
  expires_at?: string | null;
}

export interface ManagedInviteItem {
  code: string;
  discordUrl: string;
  channelId: string;
  channelName: string;
  inviterName: string;
  uses: number;
  maxUses: number;
  maxAge: number;
  temporary: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  clean: {
    slug: string;
    title: string;
    description: string;
    imageUrl: string;
  } | null;
}

export interface GuildInviteOverview {
  guildId: string;
  guildName: string;
  guildIconUrl: string | null;
  vanityUrlCode: string | null;
  channels: Array<{ id: string; name: string; parentName: string | null; type: number }>;
  invites: ManagedInviteItem[];
}

export function sanitizeInviteSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function sanitizeInviteCode(raw: string): string {
  const cleaned = raw.trim();
  if (!/^[A-Za-z0-9_-]{2,32}$/.test(cleaned)) {
    throw new Error('Invalid Discord invite code.');
  }
  return cleaned;
}

export function sanitizeInviteImageUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // reject invalid URL
  }
  return '';
}

function buildGuildIconUrl(guild: DiscordGuildRaw): string | null {
  if (!guild.icon) return null;
  const ext = guild.icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=256`;
}

function getSafeMaxAge(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(604800, Math.round(n)));
}

function getSafeMaxUses(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export async function listGuildInvites(): Promise<GuildInviteOverview> {
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const token = vars['DISCORD_TOKEN'];
  const guildId = vars['GUILD_ID'];

  const [guild, rawChannels, rawInvites, settings] = await Promise.all([
    discordApiRequest<DiscordGuildRaw>(token, 'GET', `/guilds/${guildId}`),
    discordApiRequest<DiscordChannelRaw[]>(token, 'GET', `/guilds/${guildId}/channels`),
    discordApiRequest<DiscordInviteRaw[]>(token, 'GET', `/guilds/${guildId}/invites`).catch(() => [] as DiscordInviteRaw[]),
    fortressStore.getBotHostSettings(),
  ]);

  const categoryMap = new Map<string, string>();
  for (const ch of rawChannels) {
    if (ch.type === 4) categoryMap.set(ch.id, ch.name);
  }

  const channels = rawChannels
    .filter((ch) => ch.type === 0 || ch.type === 5 || ch.type === 2)
    .map((ch) => ({
      id: ch.id,
      name: ch.name,
      parentName: ch.parent_id ? categoryMap.get(ch.parent_id) ?? null : null,
      type: ch.type,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const savedByCode = new Map<string, BotCustomInviteLink>();
  for (const entry of settings.rebuilderConfig.customInvites ?? []) {
    savedByCode.set(entry.code, entry);
  }

  const invites: ManagedInviteItem[] = rawInvites.map((inv) => {
    const cleanEntry = savedByCode.get(inv.code);
    return {
      code: inv.code,
      discordUrl: `https://discord.gg/${inv.code}`,
      channelId: inv.channel?.id || cleanEntry?.channelId || '',
      channelName: inv.channel?.name || cleanEntry?.channelName || 'unknown',
      inviterName: inv.inviter?.global_name || inv.inviter?.username || 'Server',
      uses: inv.uses ?? 0,
      maxUses: inv.max_uses ?? 0,
      maxAge: inv.max_age ?? 0,
      temporary: Boolean(inv.temporary),
      createdAt: inv.created_at || cleanEntry?.createdAt || null,
      expiresAt: inv.expires_at ?? null,
      clean: cleanEntry
        ? {
            slug: cleanEntry.slug,
            title: cleanEntry.title,
            description: cleanEntry.description,
            imageUrl: cleanEntry.imageUrl || '',
          }
        : null,
    };
  });

  // Sort newest first
  invites.sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
    return tB - tA;
  });

  return {
    guildId: guild.id,
    guildName: guild.name,
    guildIconUrl: buildGuildIconUrl(guild),
    vanityUrlCode: guild.vanity_url_code || null,
    channels,
    invites,
  };
}

export async function createGuildInvite(input: {
  adminId: string;
  channelId: string;
  maxAge?: number;
  maxUses?: number;
  temporary?: boolean;
  slug?: string;
  title?: string;
  description?: string;
  imageUrl?: string;
}): Promise<ManagedInviteItem> {
  const channelId = input.channelId.trim();
  if (!/^\d{17,22}$/.test(channelId)) {
    throw new Error('Select a valid Discord channel.');
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const token = vars['DISCORD_TOKEN'];
  const guildId = vars['GUILD_ID'];

  const maxAge = getSafeMaxAge(input.maxAge);
  const maxUses = getSafeMaxUses(input.maxUses);
  const temporary = Boolean(input.temporary);

  const [guild, created] = await Promise.all([
    discordApiRequest<DiscordGuildRaw>(token, 'GET', `/guilds/${guildId}`),
    discordApiRequest<DiscordInviteRaw>(token, 'POST', `/channels/${channelId}/invites`, {
      max_age: maxAge,
      max_uses: maxUses,
      temporary,
      unique: true,
    }),
  ]);

  const code = sanitizeInviteCode(created.code);
  const settings = await fortressStore.getBotHostSettings();
  const existing = [...(settings.rebuilderConfig.customInvites ?? [])];

  let slug = sanitizeInviteSlug(input.slug || '');
  if (!slug) {
    slug = code.toLowerCase();
  }
  // Ensure slug uniqueness by appending short suffix if colliding with another code
  if (existing.some((e) => e.slug === slug && e.code !== code)) {
    slug = `${slug}-${code.toLowerCase().slice(0, 4)}`.slice(0, 48);
  }

  const title = (input.title || '').trim().slice(0, 80) || guild.name;
  const description = (input.description || '').trim().slice(0, 220);
  const imageUrl =
    sanitizeInviteImageUrl(input.imageUrl) ||
    buildGuildIconUrl(guild) ||
    '/assets/aistudio/naero-logo-transparent_d60e3527.png';

  const record: BotCustomInviteLink = {
    code,
    slug,
    channelId: created.channel?.id || channelId,
    channelName: created.channel?.name || 'channel',
    title,
    description,
    imageUrl,
    maxAge,
    maxUses,
    temporary,
    createdAt: created.created_at || new Date().toISOString(),
  };

  const nextInvites = [record, ...existing.filter((e) => e.code !== code)].slice(0, 50);
  await fortressStore.updateBotHostSettings(
    { rebuilderConfig: { customInvites: nextInvites } },
    input.adminId
  );

  pushLog('host', `Created server invite ${code} (clean slug: /invite/${slug}) in #${record.channelName}.`);

  return {
    code,
    discordUrl: `https://discord.gg/${code}`,
    channelId: record.channelId,
    channelName: record.channelName,
    inviterName: created.inviter?.global_name || created.inviter?.username || 'Bot',
    uses: created.uses ?? 0,
    maxUses,
    maxAge,
    temporary,
    createdAt: record.createdAt,
    expiresAt: created.expires_at ?? null,
    clean: {
      slug: record.slug,
      title: record.title,
      description: record.description,
      imageUrl: record.imageUrl || '',
    },
  };
}

export async function updateCleanInviteLink(input: {
  adminId: string;
  code: string;
  slug: string;
  title?: string;
  description?: string;
  imageUrl?: string;
}): Promise<BotCustomInviteLink> {
  const code = sanitizeInviteCode(input.code);
  const slug = sanitizeInviteSlug(input.slug || code.toLowerCase());
  if (!slug) {
    throw new Error('Provide a valid URL slug (letters, numbers, hyphens, or underscores).');
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const token = vars['DISCORD_TOKEN'];
  const guildId = vars['GUILD_ID'];

  const [guild, settings] = await Promise.all([
    discordApiRequest<DiscordGuildRaw>(token, 'GET', `/guilds/${guildId}`),
    fortressStore.getBotHostSettings(),
  ]);

  const existing = [...(settings.rebuilderConfig.customInvites ?? [])];
  if (existing.some((e) => e.slug === slug && e.code !== code)) {
    throw new Error(`Slug "/invite/${slug}" is already assigned to another invite.`);
  }

  const prev = existing.find((e) => e.code === code);
  const record: BotCustomInviteLink = {
    code,
    slug,
    channelId: prev?.channelId || '',
    channelName: prev?.channelName || 'server',
    title: (input.title ?? prev?.title ?? guild.name).trim().slice(0, 80) || guild.name,
    description: (input.description ?? prev?.description ?? '').trim().slice(0, 220),
    imageUrl:
      input.imageUrl !== undefined
        ? sanitizeInviteImageUrl(input.imageUrl) || buildGuildIconUrl(guild) || '/assets/aistudio/naero-logo-transparent_d60e3527.png'
        : prev?.imageUrl || buildGuildIconUrl(guild) || '/assets/aistudio/naero-logo-transparent_d60e3527.png',
    maxAge: prev?.maxAge ?? 0,
    maxUses: prev?.maxUses ?? 0,
    temporary: prev?.temporary ?? false,
    createdAt: prev?.createdAt || new Date().toISOString(),
  };

  const nextInvites = [record, ...existing.filter((e) => e.code !== code)].slice(0, 50);
  await fortressStore.updateBotHostSettings(
    { rebuilderConfig: { customInvites: nextInvites } },
    input.adminId
  );
  return record;
}

export async function deleteGuildInvite(input: { adminId: string; code: string }): Promise<void> {
  const code = sanitizeInviteCode(input.code);
  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) throw new Error(validationError);
  const token = vars['DISCORD_TOKEN'];

  await discordApiRequest(token, 'DELETE', `/invites/${code}`);

  const settings = await fortressStore.getBotHostSettings();
  const nextInvites = (settings.rebuilderConfig.customInvites ?? []).filter((e) => e.code !== code);
  await fortressStore.updateBotHostSettings(
    { rebuilderConfig: { customInvites: nextInvites } },
    input.adminId
  );
  pushLog('host', `Revoked Discord invite ${code}.`);
}

export async function resolveCleanInvite(slugOrCode: string): Promise<{
  code: string;
  inviteUrl: string;
  title: string;
  description: string;
  imageUrl: string;
} | null> {
  const raw = slugOrCode.trim();
  if (!raw || raw.length > 64) return null;
  const lowered = raw.toLowerCase();

  const settings = await fortressStore.getBotHostSettings();
  const list = settings.rebuilderConfig.customInvites ?? [];
  const match =
    list.find((e) => e.slug.toLowerCase() === lowered) ||
    list.find((e) => e.code.toLowerCase() === lowered);

  if (!match) return null;
  if (!/^[A-Za-z0-9_-]{2,32}$/.test(match.code)) return null;

  return {
    code: match.code,
    inviteUrl: `https://discord.gg/${match.code}`,
    title: match.title || settings.rebuilderConfig.brandName || 'Discord Server',
    description: match.description || '',
    imageUrl: sanitizeInviteImageUrl(match.imageUrl) || '/assets/aistudio/naero-logo-transparent_d60e3527.png',
  };
}
