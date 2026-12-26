const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const { BRAND, BUTTON_IDS } = require('../config/constants');
const { keyRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

const PAGE_SIZE = 15;

function buildKeyListPayload(status, requestedPage) {
  const counts = keyRepo.getCounts();
  const totalForFilter =
    status === 'all' ? counts.total : counts[status] ?? counts.total;
  const totalPages = Math.max(1, Math.ceil(totalForFilter / PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const offset = (page - 1) * PAGE_SIZE;
  const rows = keyRepo.list({ status, limit: PAGE_SIZE, offset });

  const lines =
    rows.length === 0
      ? ['No keys matched this filter/page.']
      : rows.map((row) => {
          const ownerTag = row.claimed_by ? ` -> <@${row.claimed_by}>` : '';
          return `• \`${row.key_value}\` · **${row.status.toUpperCase()}** · ${row.tier}${ownerTag}`;
        });

  const embed = createNaeroEmbed({
    title: `Naero Key Inventory · ${status.toUpperCase()} (${page}/${totalPages})`,
    description: lines.join('\n'),
    color: BRAND.accentColor,
    fields: [
      {
        name: 'Summary',
        value: `Available: **${counts.available}** · Claimed: **${counts.claimed}** · Revoked: **${counts.revoked}** · Total: **${counts.total}**`,
        inline: false,
      },
    ],
  });

  const components = [];
  if (totalPages > 1) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${BUTTON_IDS.KEYLIST_PAGE_PREFIX}${status}:${page - 1}`)
        .setLabel('Previous')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page <= 1),
      new ButtonBuilder()
        .setCustomId(`${BUTTON_IDS.KEYLIST_PAGE_PREFIX}${status}:${page + 1}`)
        .setLabel('Next')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= totalPages)
    );
    components.push(row);
  }

  return { embeds: [embed], components };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('keylist')
    .setDescription('Privately list stored access keys with status filtering and pagination.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('status')
        .setDescription('Filter by key status (default: all)')
        .setRequired(false)
        .addChoices(
          { name: 'All', value: 'all' },
          { name: 'Available', value: 'available' },
          { name: 'Claimed', value: 'claimed' },
          { name: 'Revoked', value: 'revoked' }
        )
    )
    .addIntegerOption((opt) =>
      opt.setName('page').setDescription('Page number (15 keys per page)').setRequired(false).setMinValue(1).setMaxValue(200)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const status = interaction.options.getString('status') || 'all';
    const page = interaction.options.getInteger('page') || 1;
    const payload = buildKeyListPayload(status, page);

    await interaction.reply({
      ...payload,
      flags: MessageFlags.Ephemeral,
    });
  },

  async handlePagination(interaction, config) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    const raw = interaction.customId.slice(BUTTON_IDS.KEYLIST_PAGE_PREFIX.length);
    const [status = 'all', pageStr = '1'] = raw.split(':');
    const page = Number.parseInt(pageStr, 10) || 1;
    const payload = buildKeyListPayload(status, page);
    await interaction.update(payload);
  },
};
