const { BRAND, CHANNELS } = require('../config/constants');
const { auditRepo, configRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('./embeds');
const { isBotOwner } = require('./permissions');

function canModerateTarget(interaction, targetMember, config) {
  if (!targetMember) return { ok: true };
  if (targetMember.id === interaction.user.id) {
    return { ok: false, reason: 'You cannot run this moderation action on yourself.' };
  }
  if (targetMember.id === interaction.guild.ownerId) {
    return { ok: false, reason: 'You cannot moderate the server owner.' };
  }
  if (targetMember.id === interaction.client.user.id) {
    return { ok: false, reason: 'You cannot run this moderation action on the bot.' };
  }
  if (isBotOwner(targetMember.id, config)) {
    return { ok: false, reason: 'You cannot moderate the configured bot owner.' };
  }
  const actorHighest = interaction.member?.roles?.highest?.position ?? 0;
  const targetHighest = targetMember.roles?.highest?.position ?? 0;
  if (interaction.user.id !== interaction.guild.ownerId && !isBotOwner(interaction.user.id, config) && targetHighest >= actorHighest) {
    return { ok: false, reason: 'That member has an equal or higher role than you.' };
  }
  const botHighest = interaction.guild.members.me?.roles?.highest?.position ?? 0;
  if (targetHighest >= botHighest) {
    return { ok: false, reason: 'That member has an equal or higher role than the bot.' };
  }
  return { ok: true };
}

async function logModAction(guild, { action, moderator, targetId, targetLabel, reason, extra = [] }) {
  auditRepo.log(`mod_${action.toLowerCase()}`, moderator.id, targetId || guild.id, {
    reason,
    extra,
  });

  const cfg = configRepo.getServerConfig(guild.id);
  const modLogId = cfg.channels[CHANNELS.MOD_LOGS] || cfg.channels[CHANNELS.STAFF_CHAT];
  if (!modLogId) return;

  const ch = await guild.channels.fetch(modLogId).catch(() => null);
  if (!ch || !ch.isTextBased()) return;

  const color =
    action === 'Ban' || action === 'Kick'
      ? BRAND.errorColor
      : action === 'Warn' || action === 'Timeout' || action === 'Lock'
        ? BRAND.warningColor
        : BRAND.successColor;

  await ch
    .send({
      embeds: [
        createNaeroEmbed({
          title: `Moderation · ${action}`,
          color,
          fields: [
            ...(targetLabel ? [{ name: 'Target', value: targetLabel, inline: true }] : []),
            { name: 'Moderator', value: `<@${moderator.id}> (\`${moderator.id}\`)`, inline: true },
            { name: 'Reason', value: reason || 'No reason provided', inline: false },
            ...extra,
          ],
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
    })
    .catch(() => null);
}

module.exports = { canModerateTarget, logModAction };
