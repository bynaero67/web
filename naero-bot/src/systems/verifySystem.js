const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { BRAND, BUTTON_IDS, CHANNELS, MODAL_IDS, ROLES, SECURITY } = require('../config/constants');
const { auditRepo, configRepo, verifyRepo } = require('../database/repositories');
const { generateSixDigitCode, hashVerificationCode, timingSafeHexEqual } = require('../utils/crypto');
const {
  buildBannerPanel,
  createNaeroEmbed,
  errorEmbed,
  formatChannelMention,
  resolveChannelBySlug,
  stepLine,
  successEmbed,
  warningEmbed,
} = require('../utils/embeds');
const logger = require('../utils/logger');
const rateLimiter = require('../utils/rateLimiter');

const verifyCooldownMap = new Map();

function buildVerifyPanelPayload() {
  const { embeds, files } = buildBannerPanel({
    bannerKey: 'verify',
    title: '✅ Verify',
    description: 'Click below to verify.',
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.VERIFY_START)
      .setLabel('Verify')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Primary)
  );

  return { embeds, components: [row], files };
}

async function publishVerifyPanel(guild, { forceNew = false, warnings = null } = {}) {
  const channel = await resolveChannelBySlug(guild, CHANNELS.VERIFY);
  if (!channel) {
    const msg = `Channel #${CHANNELS.VERIFY} was not found in "${guild.name}".`;
    logger.warn('VerifySystem', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const payload = buildVerifyPanelPayload(guild.id, guild.iconURL({ size: 128 }));
  const existingMsgId = cfg.panels.verifyMessageId;
  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return msg.id;
        } catch (editErr) {
          logger.warn(
            'VerifySystem',
            `Editing existing #verify panel failed (${editErr.message}); posting fresh panel instead.`
          );
          await msg.delete().catch(() => null);
        }
      } else {
        await msg.delete().catch(() => null);
      }
    }
  }

  try {
    const sent = await channel.send(payload);
    configRepo.saveServerConfig(guild.id, { panels: { verifyMessageId: sent.id } });
    return sent.id;
  } catch (sendErr) {
    const msg = `Could not post #${CHANNELS.VERIFY} panel: ${sendErr.message}`;
    logger.error('VerifySystem', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

async function handleVerifyStartButton(interaction) {
  const userId = interaction.user.id;
  const cooldownCheck = verifyCooldownMap.get(userId);
  if (cooldownCheck && Date.now() < cooldownCheck) {
    const secs = Math.max(1, Math.ceil((cooldownCheck - Date.now()) / 1000));
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Verification Cooldown Active',
          `Too many failed attempts. Please wait **${secs}s** before requesting a new verification code.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const limit = rateLimiter.consume(`verify-start:${userId}`, 4, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before requesting another verification code.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const verifiedRoleId = cfg.roles[ROLES.VERIFIED];
  if (verifiedRoleId && interaction.member.roles?.cache?.has(verifiedRoleId)) {
    await interaction.reply({
      embeds: [successEmbed('Already Verified', 'Your account already holds the **Verified** role.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const code = generateSixDigitCode();
  const codeHash = hashVerificationCode(userId, code);
  const expiresAtMs = Date.now() + SECURITY.VERIFY_CODE_TTL_MS;
  const expiresUnix = Math.floor(expiresAtMs / 1000);

  verifyRepo.createOrReplacePending(userId, codeHash, expiresAtMs);
  auditRepo.log('verification_code_issued', userId, userId, { expiresAtMs });

  const embed = createNaeroEmbed({
    description: [
      '### Verification Code',
      `Enter this code to verify **${interaction.user.tag}**.`,
      '',
      `\`\`\`\n${code}\n\`\`\``,
      `-# Bound to your account  ·  Expires <t:${expiresUnix}:R>  ·  Do not share`,
    ].join('\n'),
    color: 0x2f6a5a,
    footerText: BRAND.name,
    showTimestamp: false,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.VERIFY_OPEN_MODAL)
      .setLabel('Enter Code')
      .setStyle(ButtonStyle.Primary)
  );

  await interaction.reply({
    embeds: [embed],
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleVerifyOpenModalButton(interaction) {
  const userId = interaction.user.id;
  const pending = verifyRepo.getPending(userId);
  if (!pending || pending.status !== 'pending') {
    await interaction.reply({
      embeds: [
        errorEmbed(
          'No Active Verification Session',
          'Click **Verify** on the verification panel first to generate a 6-digit code.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (Date.now() > pending.expires_at) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Verification Code Expired',
          'Your 6-digit code expired after 5 minutes. Click **Verify** again to generate a fresh code.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(MODAL_IDS.VERIFY_SUBMIT)
    .setTitle('Naero Verification');

  const input = new TextInputBuilder()
    .setCustomId(MODAL_IDS.VERIFY_CODE_INPUT)
    .setLabel('Enter your 6-digit verification code')
    .setStyle(TextInputStyle.Short)
    .setMinLength(6)
    .setMaxLength(6)
    .setPlaceholder('123456')
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleVerifyModalSubmit(interaction) {
  const userId = interaction.user.id;
  const rate = rateLimiter.consume(`verify-submit:${userId}`, 6, 60 * 1000);
  if (!rate.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Too Many Attempts',
          `Verification attempts are rate-limited. Wait **${rate.retryAfterSeconds}s** and try again.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const pending = verifyRepo.getPending(userId);
  if (!pending || pending.status !== 'pending') {
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Verification Unavailable',
          'No active verification code was found for your account. Click **Verify** to request a new one.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (Date.now() > pending.expires_at) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Code Expired',
          'Your verification code expired after 5 minutes. Click **Verify** on the panel to generate a new code.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (pending.attempts >= SECURITY.VERIFY_MAX_ATTEMPTS) {
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Maximum Attempts Exceeded',
          'Too many incorrect codes were entered. Click **Verify** again to generate a new 6-digit code.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const submitted = interaction.fields.getTextInputValue(MODAL_IDS.VERIFY_CODE_INPUT).replace(/\s+/g, '');
  if (!/^\d{6}$/.test(submitted)) {
    verifyRepo.incrementAttempt(userId);
    const remaining = Math.max(0, SECURITY.VERIFY_MAX_ATTEMPTS - (pending.attempts + 1));
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Invalid Code Format',
          `Please enter the exact 6 numeric digits shown to you. Remaining attempts: **${remaining}**.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const candidateHash = hashVerificationCode(userId, submitted);
  if (!timingSafeHexEqual(candidateHash, pending.code_hash)) {
    verifyRepo.incrementAttempt(userId);
    const remaining = Math.max(0, SECURITY.VERIFY_MAX_ATTEMPTS - (pending.attempts + 1));
    auditRepo.log('verification_failed', userId, userId, { attempts: pending.attempts + 1 });
    if (remaining === 0) {
      const cooldownMs = SECURITY.VERIFY_COOLDOWN_MS || 60 * 1000;
      verifyCooldownMap.set(userId, Date.now() + cooldownMs);
    }
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Incorrect Verification Code',
          remaining > 0
            ? `That code does not match. Remaining attempts: **${remaining}**.`
            : `No attempts remain. Please wait **${Math.round((SECURITY.VERIFY_COOLDOWN_MS || 60000) / 1000)}s** before clicking **Verify** again.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  verifyCooldownMap.delete(userId);

  const cfg = configRepo.getServerConfig(interaction.guild.id);
  await interaction.guild.roles.fetch().catch(() => null);
  const verifiedRole =
    (cfg.roles[ROLES.VERIFIED] && interaction.guild.roles.cache.get(cfg.roles[ROLES.VERIFIED])) ||
    interaction.guild.roles.cache.find((r) => r.name.toLowerCase() === ROLES.VERIFIED.toLowerCase()) ||
    null;
  const unverifiedRole =
    (cfg.roles[ROLES.UNVERIFIED] && interaction.guild.roles.cache.get(cfg.roles[ROLES.UNVERIFIED])) ||
    interaction.guild.roles.cache.find((r) => r.name.toLowerCase() === ROLES.UNVERIFIED.toLowerCase()) ||
    null;

  if (!verifiedRole) {
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Verified Role Missing',
          'Your code was valid, but the **Verified** role was not found in this server. Ask an admin to run `/setup` to create it.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Keep discovered role IDs synced in bot config
  const rolePatch = {};
  if (cfg.roles[ROLES.VERIFIED] !== verifiedRole.id) rolePatch[ROLES.VERIFIED] = verifiedRole.id;
  if (unverifiedRole && cfg.roles[ROLES.UNVERIFIED] !== unverifiedRole.id) {
    rolePatch[ROLES.UNVERIFIED] = unverifiedRole.id;
  }
  if (Object.keys(rolePatch).length > 0) {
    configRepo.saveServerConfig(interaction.guild.id, { roles: rolePatch });
  }

  const member = await interaction.guild.members.fetch(userId);
  try {
    if (!member.roles.cache.has(verifiedRole.id)) {
      await member.roles.add(verifiedRole.id, 'Naero verification passed — unlock verified channels');
    }
    if (unverifiedRole && member.roles.cache.has(unverifiedRole.id)) {
      await member.roles.remove(unverifiedRole.id, 'Naero verification passed — remove unverified role');
    }
  } catch (err) {
    logger.error('VerifySystem', 'Failed to update member roles during verification', err);
    await interaction.reply({
      embeds: [
        errorEmbed(
          'Role Update Failed',
          'Your code was valid, but the bot lacks hierarchy permission to assign the **Verified** role. Ask an owner to move the bot role above **Verified**.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  verifyRepo.markVerified(userId, interaction.user.tag);
  auditRepo.log('verification_success', userId, userId, { tag: interaction.user.tag, verifiedRoleId: verifiedRole.id });

  const welcomeMention = formatChannelMention(cfg.channels, CHANNELS.WELCOME);
  const rulesMention = formatChannelMention(cfg.channels, CHANNELS.RULES);
  const generalMention = formatChannelMention(cfg.channels, CHANNELS.GENERAL);
  const claimMention = formatChannelMention(cfg.channels, CHANNELS.CLAIM_KEY);
  const loaderMention = formatChannelMention(cfg.channels, CHANNELS.LOADER_SCRIPTS);

  await interaction.reply({
    embeds: [
      successEmbed(
        'Verification Complete',
        [
          `You received the **<@&${verifiedRole.id}>** role and unlocked all verified **Naero** channels.`,
          '',
          `• Check ${welcomeMention} and ${rulesMention}`,
          `• Chat with members in ${generalMention}`,
          `• Claim your personal key in ${claimMention}`,
          `• Copy your device loader in ${loaderMention}`,
        ].join('\n')
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });

  // Post audit embed to #verification-logs
  const logsChannelId = cfg.channels[CHANNELS.VERIFICATION_LOGS];
  if (logsChannelId) {
    const logsChannel = await interaction.guild.channels.fetch(logsChannelId).catch(() => null);
    if (logsChannel && logsChannel.isTextBased()) {
      const accountCreatedUnix = Math.floor(interaction.user.createdTimestamp / 1000);
      const logEmbed = createNaeroEmbed({
        title: 'Member Verified',
        color: BRAND.successColor,
        thumbnail: interaction.user.displayAvatarURL({ size: 128 }),
        fields: [
          { name: 'User', value: `<@${userId}> (${interaction.user.tag})`, inline: true },
          { name: 'User ID', value: `\`${userId}\``, inline: true },
          { name: 'Account Age', value: `<t:${accountCreatedUnix}:R>`, inline: true },
        ],
      });
      await logsChannel.send({ embeds: [logEmbed] }).catch(() => null);
    }
  }
}

module.exports = {
  buildVerifyPanelPayload,
  publishVerifyPanel,
  handleVerifyStartButton,
  handleVerifyOpenModalButton,
  handleVerifyModalSubmit,
};
