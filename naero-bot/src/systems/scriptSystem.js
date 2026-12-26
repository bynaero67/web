const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { BRAND, BUTTON_IDS, CHANNELS } = require('../config/constants');
const { configRepo, scriptRepo } = require('../database/repositories');
const {
  buildBannerPanel,
  createNaeroEmbed,
  formatChannelMention,
  resolveChannelBySlug,
} = require('../utils/embeds');
const logger = require('../utils/logger');

function resolveDefaultLoaderUrl() {
  return (
    process.env.LOADER_URL ||
    process.env.NAERO_EDGE_LOADER_URL ||
    BRAND.defaultLoaderUrl ||
    'https://naero.cyou/api/loader'
  ).trim();
}

function resolveDefaultLoadstring() {
  return `loadstring(game:HttpGet("${resolveDefaultLoaderUrl()}"))()`;
}

function formatPcSection(scriptRow) {
  const code = scriptRow && scriptRow.script_content ? scriptRow.script_content : resolveDefaultLoadstring();
  return `**💻 PC Loader**\n\`\`\`lua\n${code}\n\`\`\``;
}

function formatMobileSection(scriptRow) {
  const code = scriptRow && scriptRow.script_content ? scriptRow.script_content : resolveDefaultLoadstring();
  return `**📱 Mobile Loader**\n\`\`\`text\n${code}\n\`\`\``;
}

function buildLoaderPanelPayload() {
  const scripts = scriptRepo.getAll();
  const description = [formatPcSection(scripts.pc), formatMobileSection(scripts.mobile)].join('\n');

  const { embeds, files } = buildBannerPanel({
    bannerKey: 'loader',
    title: '📦 Loaders',
    description,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.LOADER_COPY_LINK)
      .setLabel('Copy Loader Link')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.LOADER_INSTALL_GUIDE)
      .setLabel('Installation Guide')
      .setEmoji('📘')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.LOADER_SUPPORT)
      .setLabel('Get Support')
      .setEmoji('🎧')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds, components: [row], files };
}

async function handleLoaderCopyLinkButton(interaction) {
  const scripts = scriptRepo.getAll();
  const loaderUrl = resolveDefaultLoaderUrl();
  const pcCode = scripts.pc?.script_content || resolveDefaultLoadstring();
  const mobileCode = scripts.mobile?.script_content || resolveDefaultLoadstring();

  await interaction.reply({
    embeds: [
      createNaeroEmbed({
        title: 'Naero Loader Link',
        color: BRAND.accentColor,
        description: [
          `**Direct URL:** \`${loaderUrl}\``,
          '',
          '**PC (Windows)**',
          `\`\`\`lua\n${pcCode}\n\`\`\``,
          '**Mobile (Android)**',
          `\`\`\`text\n${mobileCode}\n\`\`\``,
        ].join('\n'),
        footerText: BRAND.footerText || 'NAERO • Official System',
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleLoaderInstallGuideButton(interaction) {
  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const claimMention = formatChannelMention(cfg.channels, CHANNELS.CLAIM_KEY);

  await interaction.reply({
    embeds: [
      createNaeroEmbed({
        title: 'Installation Guide',
        color: BRAND.accentColor,
        description: [
          '**Windows PC**',
          '1. Launch your supported Windows PC executor.',
          '2. Paste the **PC Loader** script into the editor.',
          '3. Join your target Roblox game and press Execute.',
          '',
          '**Android Mobile**',
          '1. Open your supported Android executor.',
          '2. Copy the **Mobile Loader** line carefully (no extra spaces).',
          '3. Execute once loaded into the game.',
          '',
          `Need a key first? Visit ${claimMention}.`,
        ].join('\n'),
        footerText: BRAND.footerText || 'NAERO • Official System',
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleLoaderSupportButton(interaction) {
  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const scriptSupport = formatChannelMention(cfg.channels, CHANNELS.SCRIPT_SUPPORT);
  const support = formatChannelMention(cfg.channels, CHANNELS.SUPPORT);

  await interaction.reply({
    embeds: [
      createNaeroEmbed({
        title: 'Loader Support',
        color: BRAND.accentColor,
        description: [
          `For executor issues, errors, or game bugs, open a report in ${scriptSupport}.`,
          `For general account or key questions, visit ${support}.`,
          '',
          'Tip: Include your **executor name**, **platform (PC/Mobile)**, and any console error message.',
        ].join('\n'),
        footerText: BRAND.footerText || 'NAERO • Official System',
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function publishLoaderPanel(guild, { forceNew = false, warnings = null } = {}) {
  const channel = await resolveChannelBySlug(guild, CHANNELS.LOADER_SCRIPTS);
  if (!channel) {
    const msg = `Channel #${CHANNELS.LOADER_SCRIPTS} was not found in "${guild.name}".`;
    logger.warn('ScriptSystem', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const payload = buildLoaderPanelPayload();
  const existingMsgId = cfg.panels.loaderScriptsMessageId;
  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return msg.id;
        } catch (editErr) {
          logger.warn(
            'ScriptSystem',
            `Editing existing #loader-scripts panel failed (${editErr.message}); posting fresh panel instead.`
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
    configRepo.saveServerConfig(guild.id, { panels: { loaderScriptsMessageId: sent.id } });
    return sent.id;
  } catch (sendErr) {
    const msg = `Could not post #${CHANNELS.LOADER_SCRIPTS} panel: ${sendErr.message}`;
    logger.error('ScriptSystem', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

module.exports = {
  buildLoaderPanelPayload,
  publishLoaderPanel,
  handleLoaderCopyLinkButton,
  handleLoaderInstallGuideButton,
  handleLoaderSupportButton,
};
