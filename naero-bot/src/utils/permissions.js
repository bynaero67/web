const { BRAND, ROLES } = require('../config/constants');
const { EmbedBuilder, MessageFlags } = require('discord.js');

function isBotOwner(userId, config) {
  return Boolean(userId && config?.ownerId && String(userId) === String(config.ownerId));
}

function hasStaffRole(member) {
  if (!member || !member.roles || !member.roles.cache) return false;
  const staffNames = new Set([ROLES.OWNER, 'The Whale himself', 'Owner', ROLES.ADMIN, ROLES.MODERATOR]);
  return member.roles.cache.some((role) => staffNames.has(role.name));
}

async function assertOwnerInteraction(interaction, config) {
  if (isBotOwner(interaction.user?.id, config)) {
    return true;
  }

  const embed = new EmbedBuilder()
    .setColor(BRAND.errorColor)
    .setTitle('Owner Authorization Required')
    .setDescription(
      'This command is strictly locked to the configured `OWNER_ID`. Discord role or Administrator permissions alone do not grant access.'
    )
    .setFooter({ text: BRAND.footerText })
    .setTimestamp();

  if (interaction.deferred || interaction.replied) {
    await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
  } else {
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
  return false;
}

module.exports = {
  isBotOwner,
  hasStaffRole,
  assertOwnerInteraction,
};
