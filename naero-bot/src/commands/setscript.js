const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { auditRepo, configRepo, scriptRepo } = require('../database/repositories');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { createNaeroEmbed, errorEmbed, formatChannelMention } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setscript')
    .setDescription('Set or replace the PC or Mobile loader script stored by Naero.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('platform')
        .setDescription('Target loader platform')
        .setRequired(true)
        .addChoices(
          { name: 'PC (triple-backtick block)', value: 'pc' },
          { name: 'Mobile (single-backtick inline block)', value: 'mobile' }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName('script')
        .setDescription('Exact loader script content to store verbatim')
        .setRequired(true)
        .setMaxLength(1800)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const platform = interaction.options.getString('platform', true);
    const scriptContent = interaction.options.getString('script', true);

    if (!scriptContent.trim()) {
      await interaction.reply({
        embeds: [errorEmbed('Empty Script', 'The loader script cannot be empty.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (platform === 'mobile' && (scriptContent.includes('`') || scriptContent.includes('\n'))) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Invalid Mobile Inline Script',
            'Mobile loader scripts are rendered inside single-backtick inline code and must be a single line without backtick characters.'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (platform === 'pc' && scriptContent.includes('```')) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Invalid PC Script Content',
            'Pass only the raw PC script content without triple-backtick markdown fences.'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    scriptRepo.set(platform, scriptContent, interaction.user.id);
    auditRepo.log('loader_script_updated', interaction.user.id, platform, {
      length: scriptContent.length,
    });

    const refreshedId = await publishLoaderPanel(interaction.guild).catch(() => null);
    const cfg = configRepo.getServerConfig(interaction.guild.id);
    const loaderMention = formatChannelMention(cfg.channels, CHANNELS.LOADER_SCRIPTS);
    const formattedPreview =
      platform === 'pc' ? `\`\`\`text\n${scriptContent}\n\`\`\`` : `\`${scriptContent}\``;

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `${platform.toUpperCase()} Loader Script Saved`,
          description: [
            formattedPreview,
            '',
            refreshedId
              ? `${loaderMention} was updated automatically (${scriptContent.length} characters preserved verbatim).`
              : `Run \`/setup\` or \`/updatescripts\` to publish ${loaderMention}.`,
          ].join('\n'),
          color: BRAND.successColor,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
