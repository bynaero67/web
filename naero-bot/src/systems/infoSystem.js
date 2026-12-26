const { BRAND, CHANNELS } = require('../config/constants');
const { configRepo } = require('../database/repositories');
const { buildBannerPanel, formatChannelMention, resolveChannelBySlug } = require('../utils/embeds');
const logger = require('../utils/logger');

function buildRulesPayload(guild) {
  const cfg = configRepo.getServerConfig(guild.id);
  const supportMention = formatChannelMention(cfg.channels, CHANNELS.SUPPORT);

  const { embeds, files } = buildBannerPanel({
    bannerKey: 'rules',
    title: '📜 Rules',
    description: [
      '1. Be respectful.',
      '2. No sharing or reselling keys.',
      '3. No spam, ads, or malicious links.',
      '4. Follow Discord Terms.',
      `5. Use ${supportMention} for help.`,
    ].join('\n'),
  });

  return { embeds, files };
}

function buildFaqPayload() {
  const faqDiff = [
    '```diff',
    '- Q: How do I run the NAERO loader?',
    '+ A: Copy the loadstring line from #loader-scripts or naero.cyou, open a supported executor, join a supported game, paste the line, and execute. Enter your active key when prompted.',
    '---',
    '- Q: Which executors are supported?',
    '+ A: NAERO supports Delta, Arceus X Neo, Wave, Codex, Synapse Z, Potassium, Volt, Velocity, Xeno, and Solara. Executors can trigger account bans — use them at your own risk.',
    '---',
    '- Q: My key says invalid or expired — what should I do?',
    '+ A: Make sure there are no extra spaces before or after your key. Free keys expire after their duration — claim a fresh key in #claim-a-key or on naero.cyou/access.',
    '---',
    '- Q: I switched devices or got an HWID mismatch error.',
    '+ A: Keys bind to your device/account after first use to prevent sharing. If you changed PC or phone, open a Key Help ticket in #key-help so staff can reset your binding.',
    '---',
    '- Q: Why did a script stop working after a Roblox update?',
    '+ A: Roblox patches temporarily affect executors and scripts. Check the Status page on naero.cyou and #updates for the latest patch notes.',
    '---',
    '- Q: Why does opening /api/loader or a game endpoint in a browser show a protected screen?',
    '+ A: Loader endpoints intentionally block normal browser requests to prevent scraping. They only serve the Lua payload when executed from inside Roblox via HttpGet.',
    '```',
  ].join('\n');

  const { embeds, files } = buildBannerPanel({
    bannerKey: 'faq',
    title: '📖 FAQ',
    description: faqDiff,
  });

  return { embeds, files };
}

async function upsertTrackedPanel(guild, channelSlug, panelKey, payload, forceNew, warnings = null) {
  const channel = await resolveChannelBySlug(guild, channelSlug);
  if (!channel) {
    const msg = `Channel #${channelSlug} was not found in "${guild.name}".`;
    logger.warn('InfoSystem', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const existingMsgId = cfg.panels[panelKey];
  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return `<#${channel.id}>`;
        } catch (editErr) {
          logger.warn(
            'InfoSystem',
            `Editing existing #${channelSlug} panel failed (${editErr.message}); posting fresh panel instead.`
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
    configRepo.saveServerConfig(guild.id, { panels: { [panelKey]: sent.id } });
    return `<#${channel.id}>`;
  } catch (sendErr) {
    const msg = `Could not post #${channelSlug} panel: ${sendErr.message}`;
    logger.error('InfoSystem', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

async function publishRulesPanel(guild, { forceNew = false, warnings = null } = {}) {
  return upsertTrackedPanel(
    guild,
    CHANNELS.RULES,
    'rulesMessageId',
    buildRulesPayload(guild),
    forceNew,
    warnings
  );
}

async function publishFaqPanel(guild, { forceNew = false, warnings = null } = {}) {
  return upsertTrackedPanel(
    guild,
    CHANNELS.FAQ,
    'faqMessageId',
    buildFaqPayload(guild),
    forceNew,
    warnings
  );
}

async function publishInfoPanels(guild, { forceNew = false, warnings = null } = {}) {
  const posted = [];

  // #welcome is reserved strictly for new-member join cards (guildMemberAdd).
  const rulesMention = await publishRulesPanel(guild, { forceNew, warnings });
  if (rulesMention) posted.push(rulesMention);

  const faqMention = await publishFaqPanel(guild, { forceNew, warnings });
  if (faqMention) posted.push(faqMention);

  return posted;
}

module.exports = {
  buildRulesPayload,
  buildFaqPayload,
  publishRulesPanel,
  publishFaqPanel,
  publishInfoPanels,
};
