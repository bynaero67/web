const { ChannelType, PermissionsBitField } = require('discord.js');
const { CATEGORIES, CATEGORY_DISPLAY, CHANNELS, ROLES } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { getMaintenanceState } = require('./maintenanceSystem');
const logger = require('../utils/logger');

const STATS_RENAME_COOLDOWN_MS = 5 * 60 * 1000; // Discord allows 2 channel renames per 10 minutes
const STATS_INTERVAL_MS = 10 * 60 * 1000;

const lastRenameAt = new Map();
const pendingTimers = new Map();
let activeInterval = null;

function formatStatCount(value) {
  const num = Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
  return num.toLocaleString('en-US');
}

function getStatsChannelNames(guild, { hubStatusOverride = null } = {}) {
  let isOnline = true;
  if (hubStatusOverride !== null) {
    isOnline = Boolean(hubStatusOverride);
  } else {
    try {
      isOnline = !getMaintenanceState().enabled;
    } catch {
      isOnline = true;
    }
  }

  const memberCount = guild.memberCount ?? guild.members?.cache?.size ?? 0;
  const boostCount = guild.premiumSubscriptionCount ?? 0;
  const onlineCount = guild.members?.cache
    ? guild.members.cache.filter(
        (m) => !m.user?.bot && m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)
      ).size
    : 0;

  return {
    [CHANNELS.STATS_HUB_STATUS]: isOnline ? '🟢┃Hub: Online' : '🟠┃Hub: Maintenance',
    [CHANNELS.STATS_MEMBERS]: `👥┃Members: ${formatStatCount(memberCount)}`,
    ...(CHANNELS.STATS_ONLINE
      ? { [CHANNELS.STATS_ONLINE]: `🌐┃Online: ${formatStatCount(onlineCount)}` }
      : {}),
    [CHANNELS.STATS_BOOSTS]: `💎┃Boosts: ${formatStatCount(boostCount)}`,
  };
}

function buildStatsOverwrites(guild, rolesMap = {}) {
  const everyoneId = guild.roles.everyone.id;
  const botId = guild.members.me ? guild.members.me.id : guild.client.user.id;
  const deniedMemberActions = [
    PermissionsBitField.Flags.Connect,
    PermissionsBitField.Flags.Speak,
    PermissionsBitField.Flags.Stream,
    PermissionsBitField.Flags.UseVAD,
    PermissionsBitField.Flags.SendMessages,
    PermissionsBitField.Flags.AddReactions,
    PermissionsBitField.Flags.CreatePublicThreads,
    PermissionsBitField.Flags.CreatePrivateThreads,
  ];

  const overwrites = [
    {
      id: everyoneId,
      deny: [PermissionsBitField.Flags.ViewChannel, ...deniedMemberActions],
    },
    {
      id: botId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.Connect,
        PermissionsBitField.Flags.ManageChannels,
      ],
    },
  ];

  const unverifiedId = rolesMap[ROLES.UNVERIFIED];
  if (unverifiedId) {
    overwrites.push({
      id: unverifiedId,
      deny: [PermissionsBitField.Flags.ViewChannel, ...deniedMemberActions],
    });
  }

  for (const roleName of [ROLES.VERIFIED, ROLES.VIP, ROLES.MODERATOR, ROLES.ADMIN, ROLES.OWNER]) {
    const roleId = rolesMap[roleName];
    if (roleId) {
      overwrites.push({
        id: roleId,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
        deny: deniedMemberActions,
      });
    }
  }

  return overwrites.filter((ow) => ow && typeof ow.id === 'string' && /^\d{15,22}$/.test(ow.id));
}

function matchStatsChannel(guild, slug, savedId) {
  if (savedId) {
    const byId = guild.channels.cache.get(savedId);
    if (byId && byId.type === ChannelType.GuildVoice) return byId;
  }

  return (
    guild.channels.cache.find((c) => {
      if (c.type !== ChannelType.GuildVoice) return false;
      const lower = c.name.toLowerCase();
      if (slug === CHANNELS.STATS_HUB_STATUS) {
        return lower.includes('naero hub') || lower.includes('hub status') || lower.includes('hub:');
      }
      if (slug === CHANNELS.STATS_MEMBERS) {
        return lower.includes('members:');
      }
      if (CHANNELS.STATS_ONLINE && slug === CHANNELS.STATS_ONLINE) {
        return lower.includes('online:');
      }
      if (slug === CHANNELS.STATS_BOOSTS) {
        return lower.includes('boosts:');
      }
      return false;
    }) || null
  );
}

async function ensureStatsVoiceChannels(
  guild,
  { addMissingOnly = false, syncAppearance = true, rolesMap = null, warnings = [] } = {}
) {
  await guild.channels.fetch().catch(() => null);
  const savedCfg = configRepo.getServerConfig(guild.id);
  const overwrites = buildStatsOverwrites(guild, rolesMap || savedCfg.roles || {});
  const targetNames = getStatsChannelNames(guild);
  const categoryName = CATEGORY_DISPLAY[CATEGORIES.SERVER_STATS] || '▸ 📊  SERVER STATS';

  const createdItems = [];
  const upgradedItems = [];
  const syncedItems = [];
  const channelsMap = {};

  let category = guild.channels.cache.find((c) => {
    if (c.type !== ChannelType.GuildCategory) return false;
    const lower = c.name.toLowerCase();
    return (
      lower === categoryName.toLowerCase() ||
      lower.includes('server stats') ||
      lower.includes('server status')
    );
  });

  if (!category) {
    try {
      category = await guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites,
        reason: 'Naero Server Rebuilder: top server stats voice category',
      });
    } catch (err) {
      logger.warn('StatsSystem', `Stats category create failed with overwrites (${err.message}); retrying without overwrites.`);
      category = await guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        reason: 'Naero Server Rebuilder: top server stats voice category (fallback)',
      });
      warnings.push(`Created "${categoryName}" with default permissions (${err.message}).`);
      if (overwrites.length > 0) {
        await category.permissionOverwrites.set(overwrites).catch(() => null);
      }
    }
    createdItems.push(category.name);
  } else if (addMissingOnly) {
    // Still keep the stats category anchored at the very top when possible
    if (category.position !== 0) {
      await category.setPosition(0).catch(() => null);
    }
    syncedItems.push(category.name);
  } else {
    let changed = false;
    if (syncAppearance && category.name !== categoryName) {
      await category.setName(categoryName, 'Naero Server Rebuilder: stats category name').catch(() => null);
      changed = true;
    }
    if (category.position !== 0) {
      await category.setPosition(0).catch(() => null);
      changed = true;
    }
    await category.permissionOverwrites
      .set(overwrites, 'Naero Server Rebuilder: lock stats category voice permissions')
      .catch((err) => logger.warn('StatsSystem', `Could not update stats category permissions: ${err.message}`));
    if (changed) upgradedItems.push(category.name);
    else syncedItems.push(category.name);
  }

  const orderedSlugs = [
    CHANNELS.STATS_HUB_STATUS,
    CHANNELS.STATS_MEMBERS,
    ...(CHANNELS.STATS_ONLINE ? [CHANNELS.STATS_ONLINE] : []),
    CHANNELS.STATS_BOOSTS,
  ];

  for (let i = 0; i < orderedSlugs.length; i += 1) {
    const slug = orderedSlugs[i];
    const desiredName = targetNames[slug];
    const existing = matchStatsChannel(guild, slug, savedCfg.channels[slug]);

    if (!existing) {
      try {
        let created;
        try {
          created = await guild.channels.create({
            name: desiredName,
            type: ChannelType.GuildVoice,
            parent: category.id,
            userLimit: 0,
            permissionOverwrites: overwrites,
            reason: 'Naero Server Rebuilder: locked server stat voice channel',
          });
        } catch (owErr) {
          logger.warn('StatsSystem', `Stats voice create failed for "${desiredName}" (${owErr.message}); retrying without overwrites.`);
          created = await guild.channels.create({
            name: desiredName,
            type: ChannelType.GuildVoice,
            parent: category.id,
            userLimit: 0,
            reason: 'Naero Server Rebuilder: locked server stat voice channel (fallback)',
          });
          warnings.push(`Created "${desiredName}" with default permissions (${owErr.message}).`);
          if (overwrites.length > 0) {
            await created.permissionOverwrites.set(overwrites).catch(() => null);
          }
        }
        channelsMap[slug] = created.id;
        lastRenameAt.set(created.id, Date.now());
        createdItems.push(`<#${created.id}>`);
      } catch (err) {
        logger.error('StatsSystem', `Could not create stats channel "${desiredName}"`, err);
        warnings.push(`Could not create stats channel "${desiredName}": ${err.message}`);
      }
      continue;
    }

    channelsMap[slug] = existing.id;

    if (addMissingOnly) {
      syncedItems.push(`<#${existing.id}>`);
      continue;
    }

    let changed = false;
    const patch = {};
    if (existing.parentId !== category.id) {
      patch.parent = category.id;
      patch.lockPermissions = false;
      changed = true;
    }
    if (existing.name !== desiredName) {
      patch.name = desiredName;
      changed = true;
    }
    if (Object.keys(patch).length > 0) {
      await existing
        .edit({ ...patch, reason: 'Naero Server Rebuilder: sync stats voice channel' })
        .catch((err) => logger.warn('StatsSystem', `Could not edit stats channel ${existing.name}: ${err.message}`));
      if (patch.name) lastRenameAt.set(existing.id, Date.now());
    }

    await existing.permissionOverwrites
      .set(overwrites, 'Naero Server Rebuilder: lock stats voice channel (@everyone cannot connect/speak)')
      .catch((err) => logger.warn('StatsSystem', `Could not lock stats channel ${existing.name}: ${err.message}`));

    if (changed) upgradedItems.push(`<#${existing.id}>`);
    else syncedItems.push(`<#${existing.id}>`);
  }

  configRepo.saveServerConfig(guild.id, { channels: channelsMap });

  return {
    category,
    channelsMap,
    createdItems,
    upgradedItems,
    syncedItems,
  };
}

async function updateServerStats(guild, { force = false, hubStatusOverride = null } = {}) {
  if (!guild) return { updated: 0 };
  const savedCfg = configRepo.getServerConfig(guild.id);
  const targetNames = getStatsChannelNames(guild, { hubStatusOverride });
  const now = Date.now();
  let updated = 0;

  for (const [slug, desiredName] of Object.entries(targetNames)) {
    const channel = matchStatsChannel(guild, slug, savedCfg.channels[slug]);
    if (!channel) continue;
    if (channel.name === desiredName) continue;

    const prevTs = lastRenameAt.get(channel.id) || 0;
    if (!force && now - prevTs < STATS_RENAME_COOLDOWN_MS) {
      continue;
    }

    try {
      await channel.setName(desiredName, 'Naero live server stats refresh');
      lastRenameAt.set(channel.id, now);
      updated += 1;
    } catch (err) {
      logger.warn('StatsSystem', `Skipped rename for ${slug}: ${err.message}`);
    }
  }

  return { updated };
}

function scheduleServerStatsUpdate(guild, delayMs = 15000) {
  if (!guild?.id) return;
  if (pendingTimers.has(guild.id)) {
    clearTimeout(pendingTimers.get(guild.id));
  }
  const timer = setTimeout(() => {
    pendingTimers.delete(guild.id);
    void updateServerStats(guild).catch(() => null);
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
  pendingTimers.set(guild.id, timer);
}

function startStatsInterval(client, guildId) {
  if (activeInterval) {
    clearInterval(activeInterval);
    activeInterval = null;
  }
  activeInterval = setInterval(async () => {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;
    await guild.fetch().catch(() => null);
    await updateServerStats(guild).catch(() => null);
  }, STATS_INTERVAL_MS);
  if (typeof activeInterval.unref === 'function') activeInterval.unref();
}

module.exports = {
  ensureStatsVoiceChannels,
  getStatsChannelNames,
  scheduleServerStatsUpdate,
  startStatsInterval,
  updateServerStats,
};
