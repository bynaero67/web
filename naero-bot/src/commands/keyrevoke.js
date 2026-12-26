const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { auditRepo, keyRepo } = require('../database/repositories');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { successEmbed, warningEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('keyrevoke')
    .setDescription('Revoke any active claimed key held by a specific user.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) =>
      opt.setName('user').setDescription('User whose claimed key should be revoked').setRequired(true)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const targetUser = interaction.options.getUser('user', true);
    const count = keyRepo.revokeByUserId(targetUser.id, interaction.user.id);
    if (count === 0) {
      await interaction.reply({
        embeds: [
          warningEmbed('No Active Claim', `<@${targetUser.id}> does not hold an active claimed key.`),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    auditRepo.log('key_revoked', interaction.user.id, targetUser.id, { count });
    await publishKeyClaimPanel(interaction.guild).catch(() => null);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Key Revoked',
          `Revoked **${count}** claimed key(s) belonging to <@${targetUser.id}> (\`${targetUser.id}\`).`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
