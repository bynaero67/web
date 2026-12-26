const fs = require('node:fs');
const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { configRepo, keyRepo, scriptRepo, verifyRepo } = require('../database/repositories');
const { getMaintenanceState } = require('../systems/maintenanceSystem');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

function formatUptime(secondsTotal) {
  const s = Math.floor(secondsTotal);
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${days}d ${hrs}h ${mins}m ${secs}s`;
}

function formatDbSize(dbPath) {
  try {
    const bytes = fs.statSync(dbPath).size;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  } catch {
    return 'Unknown';
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('botinfo')
    .setDescription('Display Naero runtime telemetry, key inventory summary, and system status.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { client, config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const counts = keyRepo.getCounts();
    const scripts = scriptRepo.getAll();
    const verifiedCount = verifyRepo.countVerified();
    const maintenance = getMaintenanceState();
    const cfg = configRepo.getServerConfig(interaction.guild.id);
    const totalExpectedChannels = Object.keys(CHANNELS).length;
    const configuredChannels = Object.keys(cfg.channels || {}).length;
    const memMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);

    const embed = createNaeroEmbed({
      title: `${BRAND.name} System Diagnostics`,
      color: BRAND.accentColor,
      thumbnail: interaction.guild.iconURL({ size: 128 }),
      fields: [
        { name: 'Gateway Ping', value: `${Math.round(client.ws.ping)} ms`, inline: true },
        { name: 'Uptime', value: formatUptime(process.uptime()), inline: true },
        { name: 'Memory (RSS)', value: `${memMb} MB`, inline: true },
        { name: 'Node.js', value: process.version, inline: true },
        { name: 'SQLite Size', value: formatDbSize(config.dbPath), inline: true },
        { name: 'Maintenance', value: maintenance.enabled ? 'ENABLED' : 'Operational', inline: true },
        { name: 'Server Members', value: String(interaction.guild.memberCount || 0), inline: true },
        { name: 'Verified Passes', value: String(verifiedCount), inline: true },
        { name: 'Setup Channels', value: `${configuredChannels}/${totalExpectedChannels} mapped`, inline: true },
        {
          name: 'Key Inventory',
          value: `Available: **${counts.available}** · Claimed: **${counts.claimed}** · Revoked: **${counts.revoked}** · Total: **${counts.total}**`,
          inline: false,
        },
        {
          name: 'Loader Scripts',
          value: `PC: ${scripts.pc ? 'Configured' : 'Not set'} · Mobile: ${scripts.mobile ? 'Configured' : 'Not set'}`,
          inline: false,
        },
      ],
    });

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
