const { ChannelType, PermissionsBitField } = require('discord.js');
const {
  BRAND,
  CATEGORIES,
  CATEGORY_DISPLAY,
  CATEGORY_LEGACY_NAMES,
  CHANNELS,
  CHANNEL_META,
  ROLES,
} = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { ensureStatsVoiceChannels } = require('./statsSystem');
const logger = require('../utils/logger');

// Ordered bottom-to-top so newly created roles build an accurate hierarchy (Owner highest, Unverified lowest).
// Built dynamically so runtime ownerRoleName overrides (default: "The Whale himself") always apply.
function buildRoleDefsAscending(ownerRoleName) {
  const resolvedOwnerName =
    typeof ownerRoleName === 'string' && ownerRoleName.trim()
      ? ownerRoleName.trim().slice(0, 64)
      : ROLES.OWNER || 'The Whale himself';

  return [
    {
      key: 'UNVERIFIED',
      name: ROLES.UNVERIFIED,
      color: 0x6f6f6f,
      hoist: false,
      mentionable: false,
      permissions: [],
    },
    {
      key: 'VERIFIED',
      name: ROLES.VERIFIED,
      color: 0x3fdc9a,
      hoist: false,
      mentionable: false,
      permissions: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.UseApplicationCommands,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
      ],
    },
    {
      key: 'VIP',
      name: ROLES.VIP,
      color: 0xa855f7,
      hoist: true,
      mentionable: false,
      permissions: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.UseExternalEmojis,
        PermissionsBitField.Flags.UseExternalStickers,
        PermissionsBitField.Flags.UseApplicationCommands,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.Stream,
      ],
    },
    {
      key: 'MODERATOR',
      name: ROLES.MODERATOR,
      color: 0x3b82f6,
      hoist: true,
      mentionable: false,
      permissions: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
        PermissionsBitField.Flags.KickMembers,
        PermissionsBitField.Flags.ModerateMembers,
        PermissionsBitField.Flags.ManageNicknames,
        PermissionsBitField.Flags.ViewAuditLog,
      ],
    },
    {
      key: 'ADMIN',
      name: ROLES.ADMIN,
      color: 0x7c3aed,
      hoist: true,
      mentionable: true,
      permissions: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageGuild,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ManageRoles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
        PermissionsBitField.Flags.KickMembers,
        PermissionsBitField.Flags.BanMembers,
        PermissionsBitField.Flags.ModerateMembers,
        PermissionsBitField.Flags.MentionEveryone,
        PermissionsBitField.Flags.ViewAuditLog,
      ],
    },
    {
      key: 'OWNER',
      name: resolvedOwnerName,
      legacyNames: ['Owner', 'The Whale himself'],
      color: 0x818cf8,
      hoist: true,
      mentionable: true,
      permissions: [PermissionsBitField.Flags.Administrator],
    },
  ];
}

function stripChannelDecoration(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^[▸╔═╭╰─•·・│┃|\-\s]+/u, '')
    .replace(/[═╮╯─・│┃|\s]+$/u, '')
    .replace(/^[^a-z0-9]*[・│┃|\-]+\s*/u, '')
    .replace(/^[^a-z0-9]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidSnowflake(id) {
  return typeof id === 'string' && /^\d{15,22}$/.test(id.trim());
}

function getBotMember(guild) {
  return guild.members?.me || null;
}

function getExplicitBotRolePermissions(botMember, guild) {
  if (!botMember || !guild?.roles?.everyone) return new PermissionsBitField();
  const everyoneId = guild.roles.everyone.id;
  let bits = 0n;
  for (const role of botMember.roles.cache.values()) {
    if (!role || role.id === everyoneId) continue;
    bits |= BigInt(role.permissions?.bitfield ?? 0n);
  }
  return new PermissionsBitField(bits);
}

function filterAllowedPermissions(permsList, botMember) {
  const list = Array.isArray(permsList) ? permsList : [];
  if (!botMember || botMember.permissions?.has(PermissionsBitField.Flags.Administrator)) {
    return list;
  }
  const held = botMember.permissions;
  return list.filter((flag) => {
    try {
      return held?.has(flag);
    } catch {
      return false;
    }
  });
}

function sanitizeOverwrites(overwrites, botMember) {
  if (!Array.isArray(overwrites)) return [];
  const isAdmin = Boolean(botMember?.permissions?.has(PermissionsBitField.Flags.Administrator));
  const byId = new Map();
  for (const ow of overwrites) {
    if (!ow || !isValidSnowflake(ow.id)) continue;
    const allow = Array.isArray(ow.allow)
      ? isAdmin
        ? ow.allow
        : filterAllowedPermissions(ow.allow, botMember)
      : undefined;
    const deny = Array.isArray(ow.deny) ? ow.deny : undefined;
    const entry = { id: String(ow.id).trim() };
    if (allow && allow.length > 0) entry.allow = allow;
    if (deny && deny.length > 0) entry.deny = deny;
    if (entry.allow || entry.deny) {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()];
}

async function createChannelResilient(guild, options, botMember, warnings = []) {
  const safeOverwrites = sanitizeOverwrites(options.permissionOverwrites, botMember);
  const primaryOptions = {
    ...options,
    ...(safeOverwrites.length > 0 ? { permissionOverwrites: safeOverwrites } : {}),
  };
  if (safeOverwrites.length === 0) {
    delete primaryOptions.permissionOverwrites;
  }

  try {
    return await guild.channels.create(primaryOptions);
  } catch (err) {
    logger.warn(
      'SetupSystem',
      `Primary channel create failed for "${options.name}" (${err.message}); retrying without permission overwrites.`
    );
    const fallbackOptions = {
      name: options.name,
      type: options.type,
      ...(options.parent ? { parent: options.parent } : {}),
      reason: options.reason || 'Naero automated server builder (fallback)',
    };
    const created = await guild.channels.create(fallbackOptions);
    warnings.push(
      `Created "${options.name}" with default permissions (Discord rejected overwrites: ${err.message}).`
    );
    if (safeOverwrites.length > 0) {
      await created.permissionOverwrites
        .set(safeOverwrites, 'Naero server rebuilder deferred permissions')
        .catch((owErr) =>
          logger.warn('SetupSystem', `Deferred overwrites skipped for "${options.name}": ${owErr.message}`)
        );
    }
    return created;
  }
}

async function runInBatches(items, batchSize, worker) {
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    await Promise.all(slice.map((item) => worker(item)));
  }
}

async function wipeGuildChannelsAndRoles(guild) {
  const deletedChannelNames = [];
  const skippedChannels = [];
  const deletedRoleNames = [];
  const skippedRoles = [];

  await guild.channels.fetch();
  await guild.roles.fetch();

  const allChannels = [...guild.channels.cache.values()];
  // Delete leaf channels (text, voice, announcement, forum, stage) before categories
  const nonCategoryChannels = allChannels.filter((c) => c.type !== ChannelType.GuildCategory);
  const categories = allChannels.filter((c) => c.type === ChannelType.GuildCategory);

  logger.info(
    'SetupSystem',
    `Clean wipe starting on "${guild.name}": ${nonCategoryChannels.length} channels, ${categories.length} categories.`
  );

  await runInBatches(nonCategoryChannels, 4, async (channel) => {
    try {
      const label = channel.name;
      await channel.delete('Naero Server Rebuilder: clean wipe');
      deletedChannelNames.push(label);
    } catch (err) {
      logger.warn('SetupSystem', `Skipped deleting channel #${channel.name}: ${err.message}`);
      skippedChannels.push(`#${channel.name} (${err.message})`);
    }
  });

  await runInBatches(categories, 4, async (category) => {
    try {
      const label = category.name;
      await category.delete('Naero Server Rebuilder: clean wipe');
      deletedChannelNames.push(label);
    } catch (err) {
      logger.warn('SetupSystem', `Skipped deleting category "${category.name}": ${err.message}`);
      skippedChannels.push(`${category.name} (${err.message})`);
    }
  });

  // Delete all deletable roles below bot's highest role (keep @everyone and managed integrations)
  // NOTE: Do NOT strip @everyone permissions here — doing that before creation can lock out a non-Admin bot!
  const everyoneId = guild.roles.everyone.id;
  const botMember = getBotMember(guild);
  const botTopPos = botMember?.roles?.highest?.position ?? 0;

  const rolesToDelete = [...guild.roles.cache.values()]
    .filter((r) => r.id !== everyoneId && !r.managed)
    .sort((a, b) => a.position - b.position);

  for (const role of rolesToDelete) {
    if (!role.editable || (botTopPos > 0 && role.position >= botTopPos)) {
      skippedRoles.push(`${role.name} (above bot role)`);
      continue;
    }
    try {
      const roleName = role.name;
      await role.delete('Naero Server Rebuilder: clean wipe');
      deletedRoleNames.push(roleName);
    } catch (err) {
      logger.warn('SetupSystem', `Skipped deleting role @${role.name}: ${err.message}`);
      skippedRoles.push(`${role.name} (${err.message})`);
    }
  }

  configRepo.resetServerConfig(guild.id);

  await guild.roles.fetch();
  await guild.channels.fetch();

  return {
    deletedChannelNames,
    deletedRoleNames,
    skippedChannels,
    skippedRoles,
  };
}

async function ensureRole(guild, def, savedRoleId, { addMissingOnly = false, botMember = null, warnings = [] } = {}) {
  let existing = savedRoleId ? guild.roles.cache.get(savedRoleId) : null;
  if (!existing) {
    existing = guild.roles.cache.find((r) => r.name.toLowerCase() === def.name.toLowerCase());
  }
  if (!existing && Array.isArray(def.legacyNames) && def.legacyNames.length > 0) {
    const legacyLower = def.legacyNames.map((n) => n.toLowerCase());
    existing = guild.roles.cache.find((r) => legacyLower.includes(r.name.toLowerCase()) && !r.managed);
  }

  const safePermissions = filterAllowedPermissions(def.permissions, botMember);

  if (existing) {
    if (!addMissingOnly && existing.editable) {
      await existing
        .edit({
          name: def.name,
          color: def.color,
          hoist: def.hoist,
          mentionable: Boolean(def.mentionable),
          permissions: safePermissions,
          reason: 'Naero automated server rebuilder role & permission sync',
        })
        .catch((err) => logger.warn('SetupSystem', `Role edit skipped for ${def.name}: ${err.message}`));
    }
    return { role: existing, status: 'synced' };
  }

  try {
    const created = await guild.roles.create({
      name: def.name,
      color: def.color,
      hoist: def.hoist,
      mentionable: Boolean(def.mentionable),
      permissions: safePermissions,
      reason: 'Naero automated server rebuilder',
    });
    return { role: created, status: 'created' };
  } catch (err) {
    logger.warn('SetupSystem', `Role create failed for "${def.name}" (${err.message}); retrying with base permissions.`);
    const created = await guild.roles.create({
      name: def.name,
      color: def.color,
      hoist: def.hoist,
      mentionable: Boolean(def.mentionable),
      permissions: [],
      reason: 'Naero automated server rebuilder (fallback)',
    });
    warnings.push(`Created role "${def.name}" without elevated permissions (${err.message}).`);
    return { role: created, status: 'created' };
  }
}

async function ensureCategory(
  guild,
  key,
  permissionOverwrites,
  { syncAppearance = true, addMissingOnly = false, botMember = null, warnings = [] } = {}
) {
  const desiredName = CATEGORY_DISPLAY[key] || key;
  const targetClean = stripChannelDecoration(key);
  const legacyNames = (CATEGORY_LEGACY_NAMES && CATEGORY_LEGACY_NAMES[key]) || [];
  const matchSet = new Set([
    desiredName.toLowerCase(),
    key.toLowerCase(),
    targetClean,
    ...legacyNames.map((n) => stripChannelDecoration(n)),
  ]);

  const existing = guild.channels.cache.find((c) => {
    if (c.type !== ChannelType.GuildCategory) return false;
    const raw = c.name.toLowerCase();
    return matchSet.has(raw) || matchSet.has(stripChannelDecoration(raw));
  });

  const safeOverwrites = sanitizeOverwrites(permissionOverwrites, botMember);

  if (existing) {
    if (addMissingOnly) {
      return { channel: existing, status: 'synced' };
    }
    let status = 'synced';
    if (syncAppearance && existing.name !== desiredName) {
      await existing.setName(desiredName, 'Naero server rebuilder styling').catch(() => null);
      status = 'upgraded';
    }
    if (safeOverwrites.length > 0) {
      await existing.permissionOverwrites
        .set(safeOverwrites, 'Naero server rebuilder permissions')
        .catch((err) =>
          logger.warn('SetupSystem', `Category overwrite skipped for "${desiredName}": ${err.message}`)
        );
    }
    return { channel: existing, status };
  }

  const created = await createChannelResilient(
    guild,
    {
      name: desiredName,
      type: ChannelType.GuildCategory,
      permissionOverwrites: safeOverwrites,
      reason: 'Naero automated server builder',
    },
    botMember,
    warnings
  );
  return { channel: created, status: 'created' };
}

async function ensureTextChannel(
  guild,
  slug,
  parent,
  permissionOverwrites,
  savedChannelId,
  { syncAppearance = true, addMissingOnly = false, botMember = null, warnings = [] } = {}
) {
  const meta = CHANNEL_META[slug] || { displayName: slug, topic: '' };
  const desiredName = meta.displayName;
  const desiredLower = desiredName.toLowerCase();
  const slugLower = slug.toLowerCase();
  const safeOverwrites = sanitizeOverwrites(permissionOverwrites, botMember);

  let existing = savedChannelId ? guild.channels.cache.get(savedChannelId) : null;
  if (existing && existing.type !== ChannelType.GuildText) {
    existing = null;
  }

  if (!existing) {
    const candidates = guild.channels.cache.filter((c) => {
      if (c.type !== ChannelType.GuildText) return false;
      const lower = c.name.toLowerCase();
      return (
        lower === desiredLower ||
        lower === slugLower ||
        stripChannelDecoration(lower) === slugLower
      );
    });
    existing =
      candidates.find((c) => parent && c.parentId === parent.id) ||
      candidates.first() ||
      null;
  }

  if (existing) {
    if (addMissingOnly) {
      return { channel: existing, status: 'synced' };
    }
    let upgraded = false;
    const patch = {};

    if (parent && existing.parentId !== parent.id) {
      patch.parent = parent.id;
      patch.lockPermissions = false;
      upgraded = true;
    }
    if (syncAppearance && existing.name !== desiredName) {
      patch.name = desiredName;
      upgraded = true;
    }
    if (syncAppearance && meta.topic && existing.topic !== meta.topic) {
      patch.topic = meta.topic;
      upgraded = true;
    }
    if (
      syncAppearance &&
      typeof meta.slowmodeSeconds === 'number' &&
      existing.rateLimitPerUser !== meta.slowmodeSeconds
    ) {
      patch.rateLimitPerUser = meta.slowmodeSeconds;
      upgraded = true;
    }

    if (Object.keys(patch).length > 0) {
      await existing
        .edit({ ...patch, reason: 'Naero server rebuilder sync' })
        .catch((err) => logger.warn('SetupSystem', `Channel edit skipped for "${desiredName}": ${err.message}`));
    }

    if (safeOverwrites.length > 0) {
      await existing.permissionOverwrites
        .set(safeOverwrites, 'Naero server rebuilder permissions')
        .catch((err) =>
          logger.warn('SetupSystem', `Channel overwrite skipped for "${desiredName}": ${err.message}`)
        );
    }
    return { channel: existing, status: upgraded ? 'upgraded' : 'synced' };
  }

  const created = await createChannelResilient(
    guild,
    {
      name: desiredName,
      type: ChannelType.GuildText,
      ...(parent ? { parent: parent.id } : {}),
      topic: meta.topic || undefined,
      rateLimitPerUser: meta.slowmodeSeconds || 0,
      permissionOverwrites: safeOverwrites,
      reason: 'Naero automated server builder',
    },
    botMember,
    warnings
  );
  return { channel: created, status: 'created' };
}

async function ensureForumChannel(
  guild,
  slug,
  parent,
  permissionOverwrites,
  savedChannelId,
  { syncAppearance = true, addMissingOnly = false, botMember = null, warnings = [] } = {}
) {
  const meta = CHANNEL_META[slug] || { displayName: slug, topic: '' };
  const desiredName = meta.displayName;
  const desiredLower = desiredName.toLowerCase();
  const slugLower = slug.toLowerCase();
  const safeOverwrites = sanitizeOverwrites(permissionOverwrites, botMember);
  const availableTags = Array.isArray(meta.availableTags)
    ? meta.availableTags.slice(0, 20).map((name) => ({ name: String(name).slice(0, 20) }))
    : [];

  let existing = savedChannelId ? guild.channels.cache.get(savedChannelId) : null;
  if (existing && existing.type !== ChannelType.GuildForum) {
    existing = null;
  }

  if (!existing) {
    const candidates = guild.channels.cache.filter((c) => {
      if (c.type !== ChannelType.GuildForum) return false;
      const lower = c.name.toLowerCase();
      return (
        lower === desiredLower ||
        lower === slugLower ||
        stripChannelDecoration(lower) === slugLower
      );
    });
    existing =
      candidates.find((c) => parent && c.parentId === parent.id) ||
      candidates.first() ||
      null;
  }

  if (existing) {
    if (addMissingOnly) {
      return { channel: existing, status: 'synced' };
    }
    let upgraded = false;
    const patch = {};
    if (parent && existing.parentId !== parent.id) {
      patch.parent = parent.id;
      patch.lockPermissions = false;
      upgraded = true;
    }
    if (syncAppearance && existing.name !== desiredName) {
      patch.name = desiredName;
      upgraded = true;
    }
    if (syncAppearance && meta.topic && existing.topic !== meta.topic) {
      patch.topic = meta.topic;
      upgraded = true;
    }
    if (Object.keys(patch).length > 0) {
      await existing
        .edit({ ...patch, reason: 'Naero server rebuilder sync' })
        .catch((err) => logger.warn('SetupSystem', `Forum edit skipped for "${desiredName}": ${err.message}`));
    }
    if (safeOverwrites.length > 0) {
      await existing.permissionOverwrites
        .set(safeOverwrites, 'Naero server rebuilder permissions')
        .catch((err) =>
          logger.warn('SetupSystem', `Forum overwrite skipped for "${desiredName}": ${err.message}`)
        );
    }
    return { channel: existing, status: upgraded ? 'upgraded' : 'synced' };
  }

  try {
    const created = await createChannelResilient(
      guild,
      {
        name: desiredName,
        type: ChannelType.GuildForum,
        ...(parent ? { parent: parent.id } : {}),
        topic: meta.topic || undefined,
        rateLimitPerUser: meta.slowmodeSeconds || 0,
        ...(availableTags.length > 0 ? { availableTags } : {}),
        permissionOverwrites: safeOverwrites,
        reason: 'Naero automated server builder (forum)',
      },
      botMember,
      warnings
    );
    return { channel: created, status: 'created' };
  } catch (err) {
    logger.warn(
      'SetupSystem',
      `Could not create "${desiredName}" as a Forum channel (${err.message}); falling back to text channel.`
    );
    warnings.push(
      `Created "${desiredName}" as a text channel because Discord requires Community mode for Forum channels (${err.message}).`
    );
    return ensureTextChannel(guild, slug, parent, permissionOverwrites, null, {
      syncAppearance,
      addMissingOnly,
      botMember,
      warnings,
    });
  }
}

async function ensureVoiceChannel(
  guild,
  slug,
  parent,
  permissionOverwrites,
  savedChannelId,
  { syncAppearance = true, addMissingOnly = false, botMember = null, warnings = [] } = {}
) {
  const meta = CHANNEL_META[slug] || { displayName: slug, userLimit: 0 };
  const desiredName = meta.displayName;
  const desiredLower = desiredName.toLowerCase();
  const slugLower = slug.toLowerCase();
  const safeOverwrites = sanitizeOverwrites(permissionOverwrites, botMember);

  let existing = savedChannelId ? guild.channels.cache.get(savedChannelId) : null;
  if (existing && existing.type !== ChannelType.GuildVoice) {
    existing = null;
  }

  if (!existing) {
    const candidates = guild.channels.cache.filter((c) => {
      if (c.type !== ChannelType.GuildVoice) return false;
      const lower = c.name.toLowerCase();
      return (
        lower === desiredLower ||
        lower === slugLower ||
        stripChannelDecoration(lower) === stripChannelDecoration(desiredLower)
      );
    });
    existing = candidates.find((c) => parent && c.parentId === parent.id) || candidates.first() || null;
  }

  if (existing) {
    if (addMissingOnly) {
      return { channel: existing, status: 'synced' };
    }
    let upgraded = false;
    const patch = {};
    if (parent && existing.parentId !== parent.id) {
      patch.parent = parent.id;
      patch.lockPermissions = false;
      upgraded = true;
    }
    if (syncAppearance && existing.name !== desiredName) {
      patch.name = desiredName;
      upgraded = true;
    }
    if (syncAppearance && typeof meta.userLimit === 'number' && existing.userLimit !== meta.userLimit) {
      patch.userLimit = meta.userLimit;
      upgraded = true;
    }
    if (Object.keys(patch).length > 0) {
      await existing
        .edit({ ...patch, reason: 'Naero server rebuilder voice channel sync' })
        .catch((err) => logger.warn('SetupSystem', `Voice edit skipped for "${desiredName}": ${err.message}`));
    }
    if (safeOverwrites.length > 0) {
      await existing.permissionOverwrites
        .set(safeOverwrites, 'Naero server rebuilder voice permissions')
        .catch((err) =>
          logger.warn('SetupSystem', `Voice overwrite skipped for "${desiredName}": ${err.message}`)
        );
    }
    return { channel: existing, status: upgraded ? 'upgraded' : 'synced' };
  }

  const created = await createChannelResilient(
    guild,
    {
      name: desiredName,
      type: ChannelType.GuildVoice,
      ...(parent ? { parent: parent.id } : {}),
      userLimit: typeof meta.userLimit === 'number' ? meta.userLimit : 0,
      permissionOverwrites: safeOverwrites,
      reason: 'Naero automated server builder: voice channel',
    },
    botMember,
    warnings
  );
  return { channel: created, status: 'created' };
}

function getHierarchyWarnings(guild, rolesMap) {
  const botMember = guild.members.me;
  if (!botMember) return [];
  const botTop = botMember.roles.highest?.position ?? 0;
  const warnings = [];
  for (const [roleName, roleId] of Object.entries(rolesMap)) {
    const role = guild.roles.cache.get(roleId);
    if (role && role.position >= botTop) {
      warnings.push(roleName);
    }
  }
  return warnings;
}

async function assignOwnerRoleToTargets(guild, ownerRoleId, { ownerId, ownerUsername } = {}) {
  const assigned = [];
  const warnings = [];
  const ownerRole = ownerRoleId ? guild.roles.cache.get(ownerRoleId) : null;
  if (!ownerRole) return { assigned, warnings };

  const botMember = guild.members.me;
  const botTopPos = botMember?.roles?.highest?.position ?? 0;
  if (botTopPos > 0 && ownerRole.position >= botTopPos) {
    warnings.push(
      `Move the bot role above "${ownerRole.name}" so Naero can auto-assign it.`
    );
    return { assigned, warnings };
  }

  const targetName = (
    typeof ownerUsername === 'string'
      ? ownerUsername
      : typeof BRAND.ownerUsername === 'string'
        ? BRAND.ownerUsername
        : 'Felix'
  )
    .trim()
    .toLowerCase();
  const seenIds = new Set();
  const candidates = [];

  // 1) Explicit numeric OWNER_ID from .env
  if (ownerId && /^\d{15,22}$/.test(String(ownerId).trim())) {
    const explicit = await guild.members.fetch(String(ownerId).trim()).catch(() => null);
    if (explicit && !explicit.user?.bot) {
      seenIds.add(explicit.id);
      candidates.push({ member: explicit, reason: 'OWNER_ID' });
    }
  }

  // 2) Username / globalName / displayName match (default: Felix)
  if (targetName) {
    let members = null;
    try {
      members = await guild.members.fetch({ limit: 1000 });
    } catch {
      members = guild.members.cache;
    }

    for (const member of members.values()) {
      if (!member || member.user?.bot || seenIds.has(member.id)) continue;
      const uname = String(member.user?.username || '').toLowerCase();
      const gname = String(member.user?.globalName || '').toLowerCase();
      const dname = String(member.displayName || '').toLowerCase();
      if (uname === targetName || gname === targetName || dname === targetName) {
        seenIds.add(member.id);
        candidates.push({ member, reason: `username:${ownerUsername || BRAND.ownerUsername || 'Felix'}` });
      }
    }
  }

  for (const { member, reason } of candidates) {
    try {
      if (!member.roles.cache.has(ownerRole.id)) {
        await member.roles.add(ownerRole, `Naero Server Rebuilder: promote owner (${reason})`);
      }
      const entry = {
        id: member.id,
        username: member.user?.username || member.displayName,
        tag: member.user?.tag || member.displayName,
        roleName: ownerRole.name,
        reason,
      };
      assigned.push(entry);
      logger.info(
        'SetupSystem',
        `Owner role "${ownerRole.name}" ensured on ${entry.tag} (ID: ${entry.id}, reason: ${reason}). Paste this ID into OWNER_ID in Raw .env to lock owner-only slash commands.`
      );
    } catch (err) {
      warnings.push(`Could not assign "${ownerRole.name}" to ${member.user?.tag || member.id}: ${err.message}`);
      logger.warn('SetupSystem', `Failed assigning owner role to ${member.id}: ${err.message}`);
    }
  }

  if (candidates.length === 0 && targetName) {
    warnings.push(
      `No member matching "${ownerUsername || BRAND.ownerUsername || 'Felix'}" was found in the server (if Server Members Intent is disabled, assign "${ownerRole.name}" manually or enable Server Members Intent in Discord Developer Portal).`
    );
  }

  return { assigned, warnings };
}

async function runAutomatedSetup(guild, options = {}) {
  const addMissingOnly = Boolean(options.addMissingOnly);
  const includeStatsChannels = options.includeStatsChannels !== false;
  const includeVoiceChannels = options.includeVoiceChannels !== false;
  const includeSupportCategory = options.includeSupportCategory !== false;
  const includeCreationsCategory = options.includeCreationsCategory !== false;
  const includeYoutubeCategory = options.includeYoutubeCategory !== false;
  const syncAppearance = options.syncAppearance !== false;
  const wipeBeforeRebuild = addMissingOnly ? false : options.wipeBeforeRebuild !== false;
  const ownerRoleName =
    typeof options.ownerRoleName === 'string' && options.ownerRoleName.trim()
      ? options.ownerRoleName.trim().slice(0, 64)
      : ROLES.OWNER || 'The Whale himself';
  const ownerUsername =
    typeof options.ownerUsername === 'string'
      ? options.ownerUsername.trim().slice(0, 64)
      : typeof BRAND.ownerUsername === 'string'
        ? BRAND.ownerUsername.trim().slice(0, 64)
        : 'Felix';
  const ownerId = options.ownerId || null;

  ROLES.OWNER = ownerRoleName;

  // Pre-flight check BEFORE wiping: ensure bot explicitly holds Administrator or ManageChannels+ManageRoles
  // (independent of @everyone permissions so we never delete everything and then lose access!)
  const botMember = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  const explicitPerms = getExplicitBotRolePermissions(botMember, guild);
  const canAdmin = explicitPerms.has(PermissionsBitField.Flags.Administrator);
  const canManageChannels = canAdmin || explicitPerms.has(PermissionsBitField.Flags.ManageChannels);
  const canManageRoles = canAdmin || explicitPerms.has(PermissionsBitField.Flags.ManageRoles);
  if (!canManageChannels || !canManageRoles) {
    throw new Error(
      'Bot role needs explicit Administrator (or Manage Channels + Manage Roles) on its own role before running the Server Rebuilder. No channels or roles were deleted.'
    );
  }

  const creationWarnings = [];

  let wipeStats = {
    deletedChannelNames: [],
    deletedRoleNames: [],
    skippedChannels: [],
    skippedRoles: [],
  };

  if (wipeBeforeRebuild) {
    wipeStats = await wipeGuildChannelsAndRoles(guild);
    logger.info(
      'SetupSystem',
      `Clean wipe finished: removed ${wipeStats.deletedChannelNames.length} channels, ${wipeStats.deletedRoleNames.length} roles. Creating roles & channels now...`
    );
  } else {
    await guild.roles.fetch();
    await guild.channels.fetch();
  }

  const savedConfig = configRepo.getServerConfig(guild.id);
  const everyoneId = guild.roles.everyone.id;
  const botId = botMember ? botMember.id : guild.client.user.id;

  const roleDefs = buildRoleDefsAscending(ownerRoleName);
  const rolesMap = {};
  const createdRoles = [];
  const syncedRoles = [];
  for (const def of roleDefs) {
    const legacySavedId =
      def.key === 'OWNER'
        ? savedConfig.roles[def.name] || savedConfig.roles['The Whale himself'] || savedConfig.roles.Owner
        : savedConfig.roles[def.name];
    try {
      const { role, status } = await ensureRole(guild, def, legacySavedId, {
        addMissingOnly,
        botMember,
        warnings: creationWarnings,
      });
      rolesMap[def.name] = role.id;
      if (status === 'created') createdRoles.push(role.name);
      else syncedRoles.push(role.name);
    } catch (err) {
      logger.error('SetupSystem', `Failed creating role "${def.name}"`, err);
      creationWarnings.push(`Could not create role "${def.name}": ${err.message}`);
    }
  }

  const publicReadOnly = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
        PermissionsBitField.Flags.AddReactions,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
        PermissionsBitField.Flags.AddReactions,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
        PermissionsBitField.Flags.AddReactions,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const verifyOverwrites = [
    {
      id: everyoneId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
      ],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AddReactions],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VIP],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const communityBaseOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.UseExternalEmojis,
        PermissionsBitField.Flags.UseExternalStickers,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  // Non-community channels are strictly read-only for normal members (only staff & bot can type).
  const supportReadOnlyOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
        PermissionsBitField.Flags.AddReactions,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.SendMessagesInThreads,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
        PermissionsBitField.Flags.AddReactions,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const supportChannelOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.SendMessagesInThreads,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.SendMessagesInThreads,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ManageThreads,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const naeroAccessOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
      deny: [
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.AddReactions,
        PermissionsBitField.Flags.CreatePublicThreads,
        PermissionsBitField.Flags.CreatePrivateThreads,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
      deny: [PermissionsBitField.Flags.SendMessages],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const staffOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VIP],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const keyManagementOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.VIP],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.UseApplicationCommands,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
      ],
    },
  ];

  const voiceCommunityOverwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.Connect],
    },
    {
      id: rolesMap[ROLES.UNVERIFIED],
      deny: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.Connect],
    },
    {
      id: rolesMap[ROLES.VERIFIED],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.UseVAD,
      ],
    },
    {
      id: rolesMap[ROLES.VIP],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.Stream,
        PermissionsBitField.Flags.UseVAD,
      ],
    },
    {
      id: rolesMap[ROLES.MODERATOR],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.Stream,
        PermissionsBitField.Flags.MuteMembers,
        PermissionsBitField.Flags.DeafenMembers,
        PermissionsBitField.Flags.MoveMembers,
      ],
    },
    {
      id: rolesMap[ROLES.ADMIN],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.Stream,
        PermissionsBitField.Flags.MuteMembers,
        PermissionsBitField.Flags.DeafenMembers,
        PermissionsBitField.Flags.MoveMembers,
      ],
    },
    {
      id: rolesMap[ROLES.OWNER],
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.Speak,
        PermissionsBitField.Flags.Stream,
        PermissionsBitField.Flags.MuteMembers,
        PermissionsBitField.Flags.DeafenMembers,
        PermissionsBitField.Flags.MoveMembers,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.MoveMembers,
      ],
    },
  ];

  const structure = [
    {
      category: CATEGORIES.INFORMATION,
      overwrites: publicReadOnly,
      channels: [
        { slug: CHANNELS.WELCOME, overwrites: publicReadOnly },
        { slug: CHANNELS.RULES, overwrites: publicReadOnly },
        { slug: CHANNELS.ANNOUNCEMENTS, overwrites: publicReadOnly },
        { slug: CHANNELS.FAQ, overwrites: publicReadOnly },
        { slug: CHANNELS.GOODBYE, overwrites: publicReadOnly },
      ],
    },
    {
      category: CATEGORIES.VERIFICATION,
      overwrites: verifyOverwrites,
      channels: [{ slug: CHANNELS.VERIFY, overwrites: verifyOverwrites }],
    },
    {
      category: CATEGORIES.NAERO_ACCESS,
      overwrites: naeroAccessOverwrites,
      channels: [
        { slug: CHANNELS.GET_KEY, overwrites: naeroAccessOverwrites },
        { slug: CHANNELS.CLAIM_KEY, overwrites: naeroAccessOverwrites },
        { slug: CHANNELS.LOADER_SCRIPTS, overwrites: naeroAccessOverwrites },
        { slug: CHANNELS.SUPPORTED_GAMES, overwrites: naeroAccessOverwrites },
        { slug: CHANNELS.UPDATES, overwrites: naeroAccessOverwrites },
      ],
    },
    {
      category: CATEGORIES.COMMUNITY,
      overwrites: communityBaseOverwrites,
      channels: [
        { slug: CHANNELS.GENERAL, overwrites: communityBaseOverwrites },
        { slug: CHANNELS.ENGLISH, overwrites: communityBaseOverwrites },
        { slug: CHANNELS.SPANISH, overwrites: communityBaseOverwrites },
        { slug: CHANNELS.RUSSIAN, overwrites: communityBaseOverwrites },
        { slug: CHANNELS.SHOWCASE, overwrites: communityBaseOverwrites },
      ],
    },
    ...(includeCreationsCategory
      ? [
          {
            category: CATEGORIES.CREATIONS,
            overwrites: communityBaseOverwrites,
            channels: [
              { slug: CHANNELS.MEDIA, type: 'forum', overwrites: communityBaseOverwrites },
              { slug: CHANNELS.SUGGESTIONS, overwrites: communityBaseOverwrites },
            ],
          },
        ]
      : []),
    ...(includeYoutubeCategory
      ? [
          {
            category: CATEGORIES.YOUTUBE,
            overwrites: publicReadOnly,
            channels: [
              { slug: CHANNELS.YOUTUBE_UPLOADS, overwrites: publicReadOnly },
            ],
          },
        ]
      : []),
    ...(includeSupportCategory
      ? [
          {
            category: CATEGORIES.SUPPORT_DESK,
            overwrites: supportReadOnlyOverwrites,
            channels: [
              { slug: CHANNELS.SUPPORT, overwrites: supportReadOnlyOverwrites },
              { slug: CHANNELS.KEY_HELP, overwrites: supportReadOnlyOverwrites },
              { slug: CHANNELS.SCRIPT_SUPPORT, overwrites: supportReadOnlyOverwrites },
              { slug: CHANNELS.BUG_REPORTS, overwrites: supportReadOnlyOverwrites },
              { slug: CHANNELS.GAME_REQUESTS, overwrites: supportReadOnlyOverwrites },
            ],
          },
          {
            category: CATEGORIES.OPEN_TICKETS,
            overwrites: staffOverwrites,
            saveCategoryKey: 'tickets-category',
            channels: [
              { slug: CHANNELS.OPEN_TICKETS_QUEUE, overwrites: staffOverwrites },
            ],
          },
        ]
      : []),
    ...(includeVoiceChannels
      ? [
          {
            category: CATEGORIES.VOICE_CHANNELS,
            overwrites: voiceCommunityOverwrites,
            channels: [
              { slug: CHANNELS.VC_GENERAL, type: 'voice', overwrites: voiceCommunityOverwrites },
              { slug: CHANNELS.VC_SCRIPTING, type: 'voice', overwrites: voiceCommunityOverwrites },
              { slug: CHANNELS.VC_GAMING, type: 'voice', overwrites: voiceCommunityOverwrites },
              { slug: CHANNELS.VC_SUPPORT_WAITING, type: 'voice', overwrites: voiceCommunityOverwrites },
            ],
          },
        ]
      : []),
    {
      category: CATEGORIES.STAFF_ONLY,
      overwrites: staffOverwrites,
      channels: [
        { slug: CHANNELS.STAFF_CHAT, overwrites: staffOverwrites },
        { slug: CHANNELS.BOT_COMMANDS, overwrites: staffOverwrites },
        { slug: CHANNELS.KEY_MANAGEMENT, overwrites: keyManagementOverwrites },
        { slug: CHANNELS.VERIFICATION_LOGS, overwrites: staffOverwrites },
        { slug: CHANNELS.MOD_LOGS, overwrites: staffOverwrites },
        { slug: CHANNELS.TICKET_TRANSCRIPTS, overwrites: staffOverwrites },
      ],
    },
  ];

  const channelsMap = {};
  const createdItems = [];
  const upgradedItems = [];
  const syncedItems = [];

  if (includeStatsChannels) {
    try {
      const statsRes = await ensureStatsVoiceChannels(guild, {
        addMissingOnly,
        syncAppearance,
        rolesMap,
        warnings: creationWarnings,
      });
      Object.assign(channelsMap, statsRes.channelsMap);
      createdItems.push(...statsRes.createdItems);
      upgradedItems.push(...statsRes.upgradedItems);
      syncedItems.push(...statsRes.syncedItems);
    } catch (err) {
      logger.error('SetupSystem', 'Stats voice channels setup failed; continuing main server build', err);
      creationWarnings.push(`Could not create SERVER STATS channels: ${err.message}`);
    }
  }

  let nextCategoryPos = includeStatsChannels ? 1 : 0;

  for (const section of structure) {
    let cat = null;
    try {
      const catRes = await ensureCategory(
        guild,
        section.category,
        section.overwrites,
        { syncAppearance, addMissingOnly, botMember, warnings: creationWarnings }
      );
      cat = catRes.channel;

      if (section.saveCategoryKey && cat?.id) {
        channelsMap[section.saveCategoryKey] = cat.id;
      }

      if (!addMissingOnly && catRes.status !== 'created' && cat.position !== nextCategoryPos) {
        await cat.setPosition(nextCategoryPos).catch(() => null);
      }
      nextCategoryPos += 1;

      if (catRes.status === 'created') createdItems.push(cat.name);
      else if (catRes.status === 'upgraded') upgradedItems.push(cat.name);
      else syncedItems.push(cat.name);
    } catch (err) {
      logger.error('SetupSystem', `Failed creating category "${section.category}"`, err);
      creationWarnings.push(`Could not create category "${section.category}": ${err.message}`);
      // Continue creating channels even if category failed (they will be created at root level)
    }

    for (let idx = 0; idx < section.channels.length; idx += 1) {
      const chDef = section.channels[idx];
      const isVoice = chDef.type === 'voice' || CHANNEL_META[chDef.slug]?.type === 'voice';
      const isForum = chDef.type === 'forum' || CHANNEL_META[chDef.slug]?.type === 'forum';
      try {
        const { channel, status } = isVoice
          ? await ensureVoiceChannel(
              guild,
              chDef.slug,
              cat,
              chDef.overwrites,
              savedConfig.channels[chDef.slug],
              { syncAppearance, addMissingOnly, botMember, warnings: creationWarnings }
            )
          : isForum
            ? await ensureForumChannel(
                guild,
                chDef.slug,
                cat,
                chDef.overwrites,
                savedConfig.channels[chDef.slug],
                { syncAppearance, addMissingOnly, botMember, warnings: creationWarnings }
              )
            : await ensureTextChannel(
                guild,
                chDef.slug,
                cat,
                chDef.overwrites,
                savedConfig.channels[chDef.slug],
                { syncAppearance, addMissingOnly, botMember, warnings: creationWarnings }
              );
        if (!addMissingOnly && channel.position !== idx) {
          await channel.setPosition(idx).catch(() => null);
        }
        channelsMap[chDef.slug] = channel.id;
        if (status === 'created') createdItems.push(`<#${channel.id}>`);
        else if (status === 'upgraded') upgradedItems.push(`<#${channel.id}>`);
        else syncedItems.push(`<#${channel.id}>`);
      } catch (err) {
        logger.error('SetupSystem', `Failed creating channel "${chDef.slug}"`, err);
        creationWarnings.push(`Could not create channel "${chDef.slug}": ${err.message}`);
      }
    }
  }

  // Re-home any stray open ticket-* text channels (including status-emoji-prefixed ones) into the dedicated OPEN TICKETS category
  if (!wipeBeforeRebuild && includeSupportCategory && channelsMap['tickets-category']) {
    const ticketsCatId = channelsMap['tickets-category'];
    const managedIds = new Set(Object.values(channelsMap));
    for (const ch of guild.channels.cache.values()) {
      if (ch.type !== ChannelType.GuildText || managedIds.has(ch.id)) continue;
      const cleanName = stripChannelDecoration(ch.name);
      if (/^ticket-/i.test(cleanName) && ch.parentId !== ticketsCatId) {
        await ch
          .setParent(ticketsCatId, { lockPermissions: false, reason: 'Naero server rebuilder: organize open ticket' })
          .catch(() => null);
        upgradedItems.push(`<#${ch.id}>`);
      }
    }
  }

  // Safely lock down @everyone base permissions AFTER roles & channels are created (only if bot holds explicit Admin)
  if (wipeBeforeRebuild && canAdmin) {
    try {
      await guild.roles.everyone.setPermissions(
        [],
        'Naero Server Rebuilder: strict channel-based baseline'
      );
    } catch (err) {
      logger.warn('SetupSystem', `Could not update @everyone base permissions: ${err.message}`);
    }
  }

  // Always keep the SERVER STATUS / STATS category anchored at the very top (position 0)
  if (includeStatsChannels) {
    const statsCat = guild.channels.cache.find((c) => {
      if (c.type !== ChannelType.GuildCategory) return false;
      const lower = c.name.toLowerCase();
      return lower.includes('server status') || lower.includes('server stats');
    });
    if (statsCat && statsCat.position !== 0) {
      await statsCat.setPosition(0).catch(() => null);
    }
  }

  configRepo.saveServerConfig(guild.id, {
    channels: channelsMap,
    roles: rolesMap,
    ...(wipeBeforeRebuild
      ? {
          panels: {
            welcomeMessageId: null,
            rulesMessageId: null,
            faqMessageId: null,
            onboardingMessageId: null,
            verifyMessageId: null,
            claimKeyMessageId: null,
            loaderScriptsMessageId: null,
            youtubeMessageId: null,
            gameRequestsMessageId: null,
            scriptSupportMessageId: null,
            bugReportsMessageId: null,
            supportMessageId: null,
            keyHelpMessageId: null,
          },
        }
      : {}),
  });

  const ownerResult = await assignOwnerRoleToTargets(guild, rolesMap[ROLES.OWNER], {
    ownerId,
    ownerUsername,
  });

  const hierarchyWarnings = [
    ...getHierarchyWarnings(guild, rolesMap),
    ...ownerResult.warnings,
    ...creationWarnings,
  ];

  logger.info(
    'SetupSystem',
    `Rebuild complete on "${guild.name}": created ${createdItems.length} items, ${createdRoles.length} roles, ${creationWarnings.length} warnings.`
  );

  return {
    wiped: wipeBeforeRebuild,
    addMissingOnly,
    includeStatsChannels,
    ownerRoleName: ROLES.OWNER,
    ownerUsername,
    ownerAssigned: ownerResult.assigned,
    deletedChannelsCount: wipeStats.deletedChannelNames.length,
    deletedChannels: wipeStats.deletedChannelNames,
    deletedRoles: wipeStats.deletedRoleNames,
    skippedChannels: wipeStats.skippedChannels,
    skippedRoles: wipeStats.skippedRoles,
    channelsMap,
    rolesMap,
    createdRoles,
    syncedRoles,
    createdItems,
    upgradedItems,
    syncedItems,
    hierarchyWarnings,
  };
}

module.exports = { runAutomatedSetup };
