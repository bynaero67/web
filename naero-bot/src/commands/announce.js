const { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { auditRepo, configRepo } = require('../database/repositories');
const { createNaeroEmbed, errorEmbed, successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

const ACCENT_MAP = {
  indigo: BRAND.accentColor,
  purple: BRAND.secondaryColor,
  success: BRAND.successColor,
  warning: BRAND.warningColor,
  error: BRAND.errorColor,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Publish an official formatted Naero announcement embed.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt.setName('title').setDescription('Announcement title').setRequired(true).setMaxLength(200)
    )
    .addStringOption((opt) =>
      opt
        .setName('message')
        .setDescription('Announcement body text (use \\n for new lines)')
        .setRequired(true)
        .setMaxLength(3500)
    )
    .addChannelOption((opt) =>
      opt
        .setName('channel')
        .setDescription('Target channel (defaults to configured #announcements)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('accent')
        .setDescription('Embed accent color (default: Naero Indigo)')
        .setRequired(false)
        .addChoices(
          { name: 'Naero Indigo', value: 'indigo' },
          { name: 'Naero Purple', value: 'purple' },
          { name: 'Emerald Release', value: 'success' },
          { name: 'Amber Notice', value: 'warning' },
          { name: 'Alert Crimson', value: 'error' }
        )
    )
    .addBooleanOption((opt) =>
      opt.setName('ping_everyone').setDescription('Mention @everyone with the announcement (default: false)').setRequired(false)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const title = interaction.options.getString('title', true).trim();
    const rawBody = interaction.options.getString('message', true).replace(/\\n/g, '\n');
    const accentKey = interaction.options.getString('accent') || 'indigo';
    const pingEveryone = interaction.options.getBoolean('ping_everyone') ?? false;
    let targetChannel = interaction.options.getChannel('channel');

    if (!targetChannel) {
      const cfg = configRepo.getServerConfig(interaction.guild.id);
      const defaultId = cfg.channels[CHANNELS.ANNOUNCEMENTS];
      if (defaultId) {
        targetChannel = await interaction.guild.channels.fetch(defaultId).catch(() => null);
      }
    }

    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Target Channel Missing',
            'Specify a text channel or run `/setup` so `#announcements` is configured.'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embed = createNaeroEmbed({
      title,
      description: rawBody,
      color: ACCENT_MAP[accentKey] || BRAND.accentColor,
      thumbnail: interaction.guild.iconURL({ size: 128 }),
    });

    await targetChannel.send({
      content: pingEveryone ? '@everyone' : undefined,
      embeds: [embed],
      allowedMentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
    });

    auditRepo.log('announcement_sent', interaction.user.id, targetChannel.id, {
      title,
      accentKey,
      pingEveryone,
    });
    await interaction.reply({
      embeds: [successEmbed('Announcement Published', `Delivered cleanly to <#${targetChannel.id}>.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
