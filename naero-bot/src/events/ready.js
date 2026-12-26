const { ActivityType, Events } = require('discord.js');
const { readRebuilderConfig } = require('../config/rebuilderConfig');
const { getMaintenanceState } = require('../systems/maintenanceSystem');
const { applyNameStyleToGuild } = require('../systems/nameStyleSystem');
const { startStatsInterval, updateServerStats } = require('../systems/statsSystem');
const { startYoutubeInterval } = require('../systems/youtubeSystem');
const logger = require('../utils/logger');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client, { config }) {
    const maintenance = getMaintenanceState();
    const rc = readRebuilderConfig();

    const status = maintenance.enabled ? 'dnd' : rc.presenceStatus || 'online';
    const cleanText = typeof rc.presenceText === 'string' ? rc.presenceText.trim() : '';
    const activities = maintenance.enabled
      ? [{ name: 'Maintenance Mode', type: ActivityType.Watching }]
      : cleanText
        ? [{ name: cleanText, type: ActivityType.Custom, state: cleanText }]
        : [];

    client.user.setPresence({
      status,
      activities,
    });

    const guild = client.guilds.cache.get(config.guildId);
    if (!guild) {
      const joined = [...client.guilds.cache.values()]
        .map((g) => `"${g.name}" (${g.id})`)
        .join(', ');
      logger.warn(
        'Gateway',
        joined
          ? `Configured GUILD_ID (${config.guildId}) was not found. Bot is actually in: ${joined}. Update GUILD_ID in Raw .env.`
          : `Configured GUILD_ID (${config.guildId}) was not found and the bot is not in any server yet. Invite the bot to your server.`
      );
    }
    if (guild) {
      void updateServerStats(guild, { force: true }).catch(() => null);
      startStatsInterval(client, guild.id);
      startYoutubeInterval(client, guild.id);
    }

    if (guild && rc.nameStyle && (rc.nameStyle.syncRoleColor || rc.nameStyle.applyUnicodeFont)) {
      const colors = Array.isArray(rc.nameStyle.colors) ? rc.nameStyle.colors : [];
      void applyNameStyleToGuild(guild, client, {
        primaryColorHex: colors[0] || '#F2F1ED',
        secondaryColorHex: colors[1] || colors[0] || '#B51F32',
        effectId: rc.nameStyle.effectId || 1,
        syncRoleColor: Boolean(rc.nameStyle.syncRoleColor),
        applyUnicodeFont: Boolean(rc.nameStyle.applyUnicodeFont),
        fontId: rc.nameStyle.fontId || 1,
      })
        .then((res) => {
          if (res.note) logger.info('NameStyle', res.note);
          for (const w of res.warnings || []) logger.warn('NameStyle', w);
        })
        .catch((err) => logger.warn('NameStyle', `Startup sync skipped: ${err.message}`));
    }

    if (typeof process.send === 'function') {
      process.send({
        type: 'ready',
        user: {
          id: client.user.id,
          tag: client.user.tag,
          username: client.user.username,
          avatarUrl: client.user.displayAvatarURL({ size: 256 }),
        },
        guild: guild ? { id: guild.id, name: guild.name, memberCount: guild.memberCount } : null,
      });
    }

    logger.info('Gateway', `Logged in as ${client.user.tag} (Guild: ${config.guildId}, Owner: ${config.ownerId})`);
  },
};
