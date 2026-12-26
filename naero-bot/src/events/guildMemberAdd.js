const { AttachmentBuilder, Events } = require('discord.js');
const { BRAND, CHANNELS, ROLES } = require('../config/constants');
const { readRebuilderConfig } = require('../config/rebuilderConfig');
const { configRepo } = require('../database/repositories');
const { scheduleServerStatsUpdate } = require('../systems/statsSystem');
const { buildBannerPanel, createNaeroEmbed } = require('../utils/embeds');
const { generateWelcomeCardBuffer } = require('../utils/welcomeCard');
const logger = require('../utils/logger');

module.exports = {
  name: Events.GuildMemberAdd,
  once: false,
  async execute(member, { config }) {
    if (!member || member.user?.bot) return;
    if (member.guild.id !== config.guildId) return;

    scheduleServerStatsUpdate(member.guild, 15000);

    const cfg = configRepo.getServerConfig(member.guild.id);
    const unverifiedRole =
      (cfg.roles[ROLES.UNVERIFIED] && member.guild.roles.cache.get(cfg.roles[ROLES.UNVERIFIED])) ||
      member.guild.roles.cache.find((r) => r.name.toLowerCase() === ROLES.UNVERIFIED.toLowerCase()) ||
      null;
    if (unverifiedRole) {
      if (cfg.roles[ROLES.UNVERIFIED] !== unverifiedRole.id) {
        configRepo.saveServerConfig(member.guild.id, { roles: { [ROLES.UNVERIFIED]: unverifiedRole.id } });
      }
      try {
        await member.roles.add(unverifiedRole.id, 'Naero default unverified role assignment');
      } catch (err) {
        logger.warn('GuildMemberAdd', `Could not assign Unverified role to ${member.id}: ${err.message}`);
      }
    }

    // Post grid-background + frosted blur square avatar welcome card in #welcome
    let channel = cfg.channels[CHANNELS.WELCOME]
      ? await member.guild.channels.fetch(cfg.channels[CHANNELS.WELCOME]).catch(() => null)
      : null;
    if (!channel || !channel.isTextBased()) {
      await member.guild.channels.fetch().catch(() => null);
      channel =
        member.guild.channels.cache.find(
          (c) => c.isTextBased() && !c.isVoiceBased() && c.name.toLowerCase().includes('welcome')
        ) || null;
      if (channel && cfg.channels[CHANNELS.WELCOME] !== channel.id) {
        configRepo.saveServerConfig(member.guild.id, { channels: { [CHANNELS.WELCOME]: channel.id } });
      }
    }
    if (!channel || !channel.isTextBased()) return;

    try {

      const resolvedUser =
        member.user?.partial && typeof member.user.fetch === 'function'
          ? await member.user.fetch().catch(() => member.user)
          : member.user;
      const username =
        resolvedUser?.username || resolvedUser?.globalName || member.displayName || member.id;
      const displayName =
        member.displayName || resolvedUser?.globalName || username || 'Member';
      const avatarUrl =
        resolvedUser?.displayAvatarURL?.({ extension: 'png', size: 256, forceStatic: true }) || '';

      const rebuilderCfg = readRebuilderConfig();
      const joinedDate = member.joinedAt || new Date();
      const createdDate = resolvedUser?.createdAt || new Date();
      const joinedUnix = Math.floor(joinedDate.getTime() / 1000);
      const createdUnix = Math.floor(createdDate.getTime() / 1000);
      const memberCount = member.guild.memberCount ?? 1;

      const cardBuffer = await generateWelcomeCardBuffer({
        displayName,
        username,
        avatarUrl,
        memberCount,
        joinedAt: joinedDate,
        createdAt: createdDate,
        guildName: member.guild.name || BRAND.name,
        accentHex: rebuilderCfg.accentColorHex || '#B51F32',
      });

      const verifyMention = cfg.channels[CHANNELS.VERIFY] ? `<#${cfg.channels[CHANNELS.VERIFY]}>` : '`#verify`';
      const rulesMention = cfg.channels[CHANNELS.RULES] ? `<#${cfg.channels[CHANNELS.RULES]}>` : '`#rules`';
      const welcomeDetails = [
        `Welcome to **${member.guild.name}**, <@${member.id}>!`,
        '',
        `**Name:** ${displayName}`,
        `**Username:** \`@${username}\``,
        `**Member:** \`#${memberCount}\``,
        `**Joined:** <t:${joinedUnix}:R> · **Account Created:** <t:${createdUnix}:D>`,
        '',
        `Start with ${rulesMention} and verify in ${verifyMention}.`,
      ].join('\n');

      if (cardBuffer) {
        const attachment = new AttachmentBuilder(cardBuffer, { name: 'naero-welcome-card.png' });
        const embed = createNaeroEmbed({
          title: `👋 Welcome, ${displayName} (@${username})`,
          description: welcomeDetails,
          color: BRAND.accentColor,
          thumbnail: avatarUrl || undefined,
          image: 'attachment://naero-welcome-card.png',
          footerText: `${member.guild.name} · Member #${memberCount}`,
          showTimestamp: true,
        });
        await channel.send({ content: `<@${member.id}>`, embeds: [embed], files: [attachment] });
      } else {
        const { embeds, files } = buildBannerPanel({
          bannerKey: 'welcome',
          title: `👋 Welcome, ${displayName} (@${username})`,
          description: welcomeDetails,
          thumbnail: avatarUrl || undefined,
        });
        await channel.send({ content: `<@${member.id}>`, embeds, files });
      }
    } catch (err) {
      logger.warn('GuildMemberAdd', `Failed to send welcome card for ${member.id}: ${err.message}`);
    }
  },
};
