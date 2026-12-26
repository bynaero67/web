const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('config')
    .setDescription('Inspect stored Naero bot channel, role, and panel mappings.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    const cfg = configRepo.getServerConfig(interaction.guild.id);

    const channelsCount = Object.keys(cfg.channels || {}).length;
    const rolesCount = Object.keys(cfg.roles || {}).length;
    const panelsCount = Object.keys(cfg.panels || {}).length;
    const apiLinked = Boolean(
      (process.env.NAERO_API_URL || process.env.NAERO_SITE_URL || process.env.APP_URL) &&
        (process.env.NAERO_API_SECRET || process.env.NAERO_BOT_API_SECRET)
    );

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `${BRAND.name} · Configuration`,
          color: BRAND.accentColor,
          fields: [
            { name: 'Guild ID', value: `\`${config.guildId}\``, inline: true },
            { name: 'Owner ID', value: `\`${config.ownerId}\``, inline: true },
            { name: 'Website API Bridge', value: apiLinked ? 'Configured' : 'IPC / Standalone', inline: true },
            { name: 'Mapped Channels', value: `\`${channelsCount}\``, inline: true },
            { name: 'Mapped Roles', value: `\`${rolesCount}\``, inline: true },
            { name: 'Tracked Panels', value: `\`${panelsCount}\``, inline: true },
          ],
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
