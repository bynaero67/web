const { Events } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { scheduleServerStatsUpdate } = require('../systems/statsSystem');
const { buildBannerPanel } = require('../utils/embeds');
const logger = require('../utils/logger');

module.exports = {
  name: Events.GuildMemberRemove,
  once: false,
  async execute(member, { config }) {
    if (!member?.guild || member.guild.id !== config.guildId) return;
    scheduleServerStatsUpdate(member.guild, 15000);

    if (member.user?.bot) return;

    const cfg = configRepo.getServerConfig(member.guild.id);
    let channel = cfg.channels[CHANNELS.GOODBYE]
      ? await member.guild.channels.fetch(cfg.channels[CHANNELS.GOODBYE]).catch(() => null)
      : null;
    if (!channel || !channel.isTextBased()) {
      await member.guild.channels.fetch().catch(() => null);
      channel =
        member.guild.channels.cache.find(
          (c) => c.isTextBased() && !c.isVoiceBased() && c.name.toLowerCase().includes('goodbye')
        ) || null;
      if (channel && cfg.channels[CHANNELS.GOODBYE] !== channel.id) {
        configRepo.saveServerConfig(member.guild.id, { channels: { [CHANNELS.GOODBYE]: channel.id } });
      }
    }
    if (!channel || !channel.isTextBased()) return;

    try {

      const resolvedUser =
        member.user?.partial && typeof member.user.fetch === 'function'
          ? await member.user.fetch().catch(() => member.user)
          : member.user;
      const username = resolvedUser?.username || resolvedUser?.globalName || member.displayName || member.id;
      const displayName = member.displayName || resolvedUser?.globalName || username;
      const avatarUrl = resolvedUser?.displayAvatarURL?.({ size: 256, extension: 'png' }) || null;

      const { embeds, files } = buildBannerPanel({
        bannerKey: 'goodbye',
        title: `🚪 Goodbye, ${displayName}`,
        description: `**${displayName}** (\`@${username}\`) left the server.`,
        thumbnail: avatarUrl,
      });

      await channel.send({ embeds, files });
    } catch (err) {
      logger.warn('GuildMemberRemove', `Failed to send goodbye message for ${member.id}: ${err.message}`);
    }
  },
};
