const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { createNaeroEmbed } = require('../utils/embeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('server-info')
    .setDescription('Show information about this Discord server.'),

  async execute(interaction) {
    const g = interaction.guild;
    const createdUnix = Math.floor(g.createdTimestamp / 1000);

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: g.name,
          color: BRAND.accentColor,
          thumbnail: g.iconURL({ size: 256 }),
          fields: [
            { name: 'Server ID', value: `\`${g.id}\``, inline: true },
            { name: 'Members', value: `\`${g.memberCount}\``, inline: true },
            { name: 'Boosts', value: `\`${g.premiumSubscriptionCount || 0}\``, inline: true },
            { name: 'Channels', value: `\`${g.channels.cache.size}\``, inline: true },
            { name: 'Roles', value: `\`${g.roles.cache.size}\``, inline: true },
            { name: 'Created', value: `<t:${createdUnix}:R>`, inline: true },
          ],
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
