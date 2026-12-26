const { MessageFlags, Routes } = require('discord.js');
const { BRAND, BUTTON_IDS, ROLES } = require('../config/constants');
const { parseHexColor, readRebuilderConfig } = require('../config/rebuilderConfig');
const { configRepo } = require('../database/repositories');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const logger = require('../utils/logger');

function getOnboardingConfig() {
  const cfg = readRebuilderConfig();
  return cfg.onboarding || {
    enabled: false,
    title: 'Customize Your Pings',
    description: 'Select what you want to be pinged for.',
    footerNote: 'Change preferences anytime.',
    channelMode: 'select',
    requireVerified: false,
    roles: [],
  };
}

function parseDiscordEmoji(rawEmoji) {
  if (!rawEmoji || typeof rawEmoji !== 'string') return null;
  const trimmed = rawEmoji.trim();
  if (!trimmed) return null;
  const customMatch = trimmed.match(/^<(a)?:([A-Za-z0-9_]+):(\d+)>$/);
  if (customMatch) {
    return {
      id: customMatch[3],
      name: customMatch[2],
      animated: Boolean(customMatch[1]),
    };
  }
  return { name: trimmed };
}

async function ensureOnboardingRoles(guild, onboardingCfg) {
  const roleMap = {};
  if (!Array.isArray(onboardingCfg?.roles)) return roleMap;

  await guild.roles.fetch().catch(() => null);
  const botTop = guild.members.me?.roles?.highest?.position ?? 0;

  for (const opt of onboardingCfg.roles) {
    const roleName = opt.roleName || `Ping · ${opt.label}`;
    let existing = guild.roles.cache.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
    if (!existing) {
      try {
        existing = await guild.roles.create({
          name: roleName,
          color: parseHexColor(opt.colorHex, BRAND.accentColor),
          hoist: false,
          mentionable: true,
          permissions: [],
          reason: 'Naero Community Onboarding ping role',
        });
      } catch (err) {
        logger.warn('Onboarding', `Could not create ping role "${roleName}": ${err.message}`);
        continue;
      }
    } else if (existing.editable && (botTop === 0 || existing.position < botTop)) {
      await existing
        .edit({
          color: parseHexColor(opt.colorHex, existing.color),
          mentionable: true,
        })
        .catch(() => null);
    }
    roleMap[opt.id] = existing.id;
  }

  const saved = configRepo.getServerConfig(guild.id);
  const nextRoles = { ...saved.roles };
  for (const [optId, roleId] of Object.entries(roleMap)) {
    nextRoles[`onboarding:${optId}`] = roleId;
  }
  configRepo.saveServerConfig(guild.id, { roles: nextRoles });
  return roleMap;
}

/**
 * Syncs configured ping roles directly to Discord's native Community Onboarding
 * (Server Settings -> Onboarding), without creating a #onboarding channel.
 */
async function syncGuildOnboarding(guild, { onboarding } = {}) {
  const onboardingCfg = onboarding || getOnboardingConfig();

  if (!guild.features?.includes('COMMUNITY')) {
    return {
      synced: false,
      error:
        'Community is not enabled on this Discord server yet. Go to Server Settings → Enable Community first, then sync again.',
    };
  }

  const roleMap = onboardingCfg.enabled
    ? await ensureOnboardingRoles(guild, onboardingCfg)
    : {};

  let existing = null;
  try {
    existing = await guild.client.rest.get(Routes.guildOnboarding(guild.id));
  } catch (err) {
    logger.warn('Onboarding', `Could not read existing guild onboarding: ${err.message}`);
  }

  const existingPrompts = Array.isArray(existing?.prompts) ? existing.prompts : [];
  const defaultChannelIds = Array.isArray(existing?.default_channel_ids)
    ? existing.default_channel_ids
    : [];

  const promptTitle = (onboardingCfg.title || 'Customize Your Pings').slice(0, 100);
  const existingNaeroPrompt = existingPrompts.find(
    (p) =>
      p &&
      typeof p.title === 'string' &&
      (p.title.toLowerCase() === promptTitle.toLowerCase() ||
        p.title.toLowerCase().includes('ping'))
  );

  const options = onboardingCfg.roles
    .slice(0, 50)
    .map((opt) => {
      const roleId = roleMap[opt.id];
      if (!roleId) return null;
      const emoji = parseDiscordEmoji(opt.emoji);
      return {
        title: (opt.label || opt.roleName || 'Ping').slice(0, 100),
        description: (opt.description || '').slice(0, 100) || null,
        emoji: emoji || undefined,
        role_ids: [roleId],
        channel_ids: [],
      };
    })
    .filter(Boolean);

  const otherPrompts = existingPrompts.filter((p) => p?.id !== existingNaeroPrompt?.id);
  const naeroPrompt =
    onboardingCfg.enabled && options.length > 0
      ? {
          id: existingNaeroPrompt?.id || '0',
          type: 0, // Multiple Choice
          title: promptTitle,
          single_select: false,
          required: false,
          in_onboarding: true,
          options,
        }
      : null;

  const prompts = naeroPrompt ? [naeroPrompt, ...otherPrompts] : otherPrompts;

  try {
    await guild.client.rest.put(Routes.guildOnboarding(guild.id), {
      body: {
        prompts,
        default_channel_ids: defaultChannelIds,
        enabled: Boolean(onboardingCfg.enabled),
        mode: existing?.mode ?? 0,
      },
    });
    return {
      synced: true,
      enabled: Boolean(onboardingCfg.enabled),
      roleCount: options.length,
    };
  } catch (err) {
    const rawMsg = err?.rawError?.message || err?.message || 'Discord rejected the onboarding update.';
    logger.warn('Onboarding', `Failed to sync Community Onboarding: ${rawMsg}`);
    return {
      synced: false,
      error: `Discord Community Onboarding rejected this update: ${rawMsg}. If enabling Onboarding for the first time, finish setting up Default Channels in Server Settings → Onboarding first, then click Sync again.`,
    };
  }
}

async function resolveOnboardingRoleId(guild, opt) {
  const saved = configRepo.getServerConfig(guild.id);
  const savedId = saved.roles[`onboarding:${opt.id}`];
  if (savedId) {
    const role = guild.roles.cache.get(savedId) || (await guild.roles.fetch(savedId).catch(() => null));
    if (role) return role;
  }
  const roleName = opt.roleName || `Ping · ${opt.label}`;
  let existing = guild.roles.cache.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
  if (!existing) {
    existing = await guild.roles
      .create({
        name: roleName,
        color: parseHexColor(opt.colorHex, BRAND.accentColor),
        hoist: false,
        mentionable: true,
        permissions: [],
        reason: 'Naero Community Onboarding auto-create role',
      })
      .catch(() => null);
  }
  if (existing) {
    configRepo.saveServerConfig(guild.id, { roles: { [`onboarding:${opt.id}`]: existing.id } });
  }
  return existing;
}

// Legacy interaction handlers preserved so any pre-existing messages still work safely.
async function handleOnboardingSelect(interaction) {
  const onboardingCfg = getOnboardingConfig();
  if (!onboardingCfg.enabled) {
    await interaction.reply({
      embeds: [errorEmbed('Onboarding Disabled', 'Community onboarding ping roles are currently disabled by staff.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (onboardingCfg.requireVerified) {
    const saved = configRepo.getServerConfig(interaction.guild.id);
    const verifiedRoleId = saved.roles[ROLES.VERIFIED];
    if (verifiedRoleId && !interaction.member.roles.cache.has(verifiedRoleId)) {
      await interaction.reply({
        embeds: [errorEmbed('Verification Required', 'Complete verification first before selecting notification pings.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const selectedIds = new Set(interaction.values || []);
  const added = [];
  const removed = [];

  for (const opt of onboardingCfg.roles) {
    const role = await resolveOnboardingRoleId(interaction.guild, opt);
    if (!role) continue;
    const hasRole = interaction.member.roles.cache.has(role.id);
    const wantsRole = selectedIds.has(opt.id);

    if (wantsRole && !hasRole) {
      await interaction.member.roles.add(role.id, 'Community onboarding ping preference').catch(() => null);
      added.push(`${opt.emoji || '🔔'} ${opt.label}`);
    } else if (!wantsRole && hasRole) {
      await interaction.member.roles.remove(role.id, 'Community onboarding ping preference').catch(() => null);
      removed.push(`${opt.emoji || '🔔'} ${opt.label}`);
    }
  }

  const lines = [];
  if (added.length > 0) lines.push(`**Added:** ${added.join(', ')}`);
  if (removed.length > 0) lines.push(`**Removed:** ${removed.join(', ')}`);
  if (lines.length === 0) {
    lines.push(
      selectedIds.size > 0
        ? 'Your notification preferences are already up to date.'
        : 'All optional ping roles have been cleared.'
    );
  }

  await interaction.editReply({
    embeds: [successEmbed('Notification Preferences Updated', lines.join('\n'))],
  });
}

async function handleOnboardingToggleButton(interaction) {
  const onboardingCfg = getOnboardingConfig();
  if (!onboardingCfg.enabled) {
    await interaction.reply({
      embeds: [errorEmbed('Onboarding Disabled', 'Community onboarding ping roles are currently disabled by staff.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (onboardingCfg.requireVerified) {
    const saved = configRepo.getServerConfig(interaction.guild.id);
    const verifiedRoleId = saved.roles[ROLES.VERIFIED];
    if (verifiedRoleId && !interaction.member.roles.cache.has(verifiedRoleId)) {
      await interaction.reply({
        embeds: [errorEmbed('Verification Required', 'Complete verification first before selecting notification pings.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  const optId = interaction.customId.slice(BUTTON_IDS.ONBOARDING_TOGGLE_PREFIX.length);
  const opt = onboardingCfg.roles.find((r) => r.id === optId);
  if (!opt) {
    await interaction.reply({
      embeds: [errorEmbed('Option Unavailable', 'This notification role is no longer configured.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const role = await resolveOnboardingRoleId(interaction.guild, opt);
  if (!role) {
    await interaction.editReply({
      embeds: [errorEmbed('Role Error', 'Could not locate or create this ping role. Ask an admin to check bot permissions.')],
    });
    return;
  }

  const hasRole = interaction.member.roles.cache.has(role.id);
  if (hasRole) {
    await interaction.member.roles.remove(role.id, 'Community onboarding toggle').catch(() => null);
    await interaction.editReply({
      embeds: [successEmbed('Ping Disabled', `Removed ${opt.emoji || '🔔'} **${opt.label}** from your roles.`)],
    });
  } else {
    await interaction.member.roles.add(role.id, 'Community onboarding toggle').catch(() => null);
    await interaction.editReply({
      embeds: [successEmbed('Ping Enabled', `Added ${opt.emoji || '🔔'} **${opt.label}** — you'll now be notified for these updates.`)],
    });
  }
}

module.exports = {
  ensureOnboardingRoles,
  syncGuildOnboarding,
  publishOnboardingPanel: syncGuildOnboarding,
  handleOnboardingSelect,
  handleOnboardingToggleButton,
};
