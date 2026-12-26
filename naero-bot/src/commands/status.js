const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { keyRepo, verifyRepo } = require('../database/repositories');
const { getMaintenanceState } = require('../systems/maintenanceSystem');
const { createNaeroEmbed } = require('../utils/embeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription('Check live Naero bot health, latency, uptime, and system counts.'),

  async execute(interaction, { client }) {
    const uptimeSec = Math.floor(process.uptime());
    const hrs = Math.floor(uptimeSec / 3600);
    const mins = Math.floor((uptimeSec % 3600) / 60);
    const secs = uptimeSec % 60;
    const keys = keyRepo.getCounts();
    const verifiedCount = verifyRepo.countVerified();
    const maint = getMaintenanceState();

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `${BRAND.name} · System Status`,
          color: maint.enabled ? BRAND.warningColor : BRAND.successColor,
          fields: [
            { name: 'State', value: maint.enabled ? 'Maintenance' : 'Operational', inline: true },
            { name: 'Latency', value: `\`${client.ws.ping}ms\``, inline: true },
            { name: 'Uptime', value: `\`${hrs}h ${mins}m ${secs}s\``, inline: true },
            { name: 'Verified Members', value: `\`${verifiedCount}\``, inline: true },
            { name: 'Keys Tracked', value: `\`${keys.total}\` (${keys.available} open)`, inline: true },
            { name: 'Commands Loaded', value: `\`${client.commands.size}\``, inline: true },
          ],
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
