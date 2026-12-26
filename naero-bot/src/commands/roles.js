const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('../utils/embeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('roles')
    .setDescription('Display configured Naero server roles and hierarchy.'),

  async execute(interaction) {
    const cfg = configRepo.getServerConfig(interaction.guild.id);
    const lines = Object.entries(cfg.roles || {}).map(([name, id]) => `**${name}** — <@&${id}> (\`${id}\`)`);

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `${BRAND.name} · Roles`,
          description: lines.length ? lines.join('\n') : 'No roles mapped yet. Run `/setup` to initialize roles.',
          color: BRAND.accentColor,
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
