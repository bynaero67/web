const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { createNaeroEmbed, formatChannelMention } = require('../utils/embeds');
const { isBotOwner } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help-naero')
    .setDescription('View available Naero verification, key access, and management commands.'),

  async execute(interaction, { config }) {
    const owner = isBotOwner(interaction.user.id, config);
    const cfg = configRepo.getServerConfig(interaction.guild.id);

    const verifyMention = formatChannelMention(cfg.channels, CHANNELS.VERIFY);
    const claimMention = formatChannelMention(cfg.channels, CHANNELS.CLAIM_KEY);
    const loaderMention = formatChannelMention(cfg.channels, CHANNELS.LOADER_SCRIPTS);
    const supportMention = formatChannelMention(cfg.channels, CHANNELS.SUPPORT);

    const fields = [
      {
        name: 'Member Flow',
        value: [
          `• **${verifyMention}** — Click **Verify** to receive a 6-digit code (valid for 5 minutes) and unlock channels.`,
          `• **${claimMention}** — Click **Claim Key** or **View My Key** for your personal license key.`,
          `• **${loaderMention}** — Copy the **PC COPY** or **MOBILE COPY** script loader.`,
          `• **${supportMention}** — Ask questions or request assistance from staff.`,
        ].join('\n'),
        inline: false,
      },
    ];

    if (owner) {
      fields.push(
        {
          name: 'Server & System (Owner Only)',
          value: '`/setup`, `/publish`, `/announce`, `/maintenance`, `/botinfo`, `/restart`, `/backup`, `/restore`',
          inline: false,
        },
        {
          name: 'Key Management (Owner Only)',
          value: '`/keygen`, `/keylist`, `/keyinfo`, `/keydelete`, `/keyrevoke`, `/keycount`',
          inline: false,
        },
        {
          name: 'Loader Scripts (Owner Only)',
          value: '`/setscript`, `/getscript`, `/updatescripts`, `/removescript`',
          inline: false,
        }
      );
    }

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `${BRAND.name} Command Reference`,
          description: owner
            ? 'Owner authorization detected. Full administrative command reference shown below.'
            : `Follow the guided panels in ${verifyMention}, ${claimMention}, and ${loaderMention}.`,
          color: BRAND.accentColor,
          fields,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
