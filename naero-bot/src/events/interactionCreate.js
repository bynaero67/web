const { Events, MessageFlags } = require('discord.js');
const { BUTTON_IDS, MODAL_IDS, SELECT_IDS } = require('../config/constants');
const { getMaintenanceState } = require('../systems/maintenanceSystem');
const {
  handleVerifyModalSubmit,
  handleVerifyOpenModalButton,
  handleVerifyStartButton,
} = require('../systems/verifySystem');
const {
  handleClaimCheckButton,
  handleClaimKeyButton,
  handleClaimPlanSelect,
  handleClaimProviderSelect,
  handleKeyHelpButton,
  handleViewMyKeyButton,
} = require('../systems/keySystem');
const {
  handleLoaderCopyLinkButton,
  handleLoaderInstallGuideButton,
  handleLoaderSupportButton,
} = require('../systems/scriptSystem');
const {
  handleSupportModalSubmit,
  handleSupportOpenButton,
  handleTicketClaimButton,
  handleTicketCloseButton,
  handleTicketMemberModalSubmit,
  handleTicketMemberModalTrigger,
  handleTicketReopenButton,
  handleTicketTranscriptButton,
} = require('../systems/supportSystem');
const {
  handleOnboardingSelect,
  handleOnboardingToggleButton,
} = require('../systems/onboardingSystem');
const { errorEmbed, warningEmbed } = require('../utils/embeds');
const logger = require('../utils/logger');
const { isBotOwner } = require('../utils/permissions');

async function safeReplyError(interaction, title, description) {
  const payload = { embeds: [errorEmbed(title, description)], flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) {
    await interaction.followUp(payload).catch(() => null);
  } else {
    await interaction.reply(payload).catch(() => null);
  }
}

module.exports = {
  name: Events.InteractionCreate,
  once: false,
  async execute(interaction, { client, config }) {
    try {
      if (!interaction.guild || interaction.guild.id !== config.guildId) {
        if (interaction.isAutocomplete()) {
          await interaction.respond([]).catch(() => null);
          return;
        }
        if (interaction.isRepliable()) {
          const currentId = interaction.guild?.id || 'DM';
          await interaction.reply({
            embeds: [
              warningEmbed(
                'Server Restricted',
                [
                  'This bot is locked to its configured `GUILD_ID`.',
                  '',
                  `• **This server:** \`${currentId}\``,
                  `• **Configured \`GUILD_ID\`:** \`${config.guildId}\``,
                  '',
                  'If you moved to a new Discord server, update `GUILD_ID` in **Admin → Discord Bot → Raw .env** and restart the bot.',
                ].join('\n')
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
        }
        return;
      }

      if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        if (command && typeof command.autocomplete === 'function') {
          await command.autocomplete(interaction, { client, config });
        } else {
          await interaction.respond([]).catch(() => null);
        }
        return;
      }

      // Maintenance check: allow the bot owner through so they can inspect or disable maintenance mode
      const maintenance = getMaintenanceState();
      if (maintenance.enabled && !isBotOwner(interaction.user?.id, config)) {
        if (interaction.isRepliable()) {
          await interaction.reply({
            embeds: [warningEmbed('Maintenance In Progress', maintenance.reason)],
            flags: MessageFlags.Ephemeral,
          });
        }
        return;
      }

      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) {
          await safeReplyError(interaction, 'Unknown Command', 'This slash command is not currently loaded.');
          return;
        }
        await command.execute(interaction, { client, config });
        return;
      }

      if (interaction.isButton()) {
        if (interaction.customId === BUTTON_IDS.VERIFY_START) {
          await handleVerifyStartButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.VERIFY_OPEN_MODAL) {
          await handleVerifyOpenModalButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.CLAIM_KEY) {
          await handleClaimKeyButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.CLAIM_CHECK) {
          await handleClaimCheckButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.VIEW_MY_KEY) {
          await handleViewMyKeyButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.KEY_HELP) {
          await handleKeyHelpButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.LOADER_COPY_LINK) {
          await handleLoaderCopyLinkButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.LOADER_INSTALL_GUIDE) {
          await handleLoaderInstallGuideButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.LOADER_SUPPORT) {
          await handleLoaderSupportButton(interaction);
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_CLAIM) {
          await handleTicketClaimButton(interaction, config);
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_CLOSE) {
          await handleTicketCloseButton(interaction, config);
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_REOPEN) {
          await handleTicketReopenButton(interaction, config);
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_ADD_MEMBER) {
          await handleTicketMemberModalTrigger(interaction, config, 'add');
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_REMOVE_MEMBER) {
          await handleTicketMemberModalTrigger(interaction, config, 'remove');
          return;
        }
        if (interaction.customId === BUTTON_IDS.TICKET_TRANSCRIPT) {
          await handleTicketTranscriptButton(interaction, config);
          return;
        }
        if (interaction.customId.startsWith(BUTTON_IDS.KEYLIST_PAGE_PREFIX)) {
          const keylistCmd = client.commands.get('keylist');
          if (keylistCmd && typeof keylistCmd.handlePagination === 'function') {
            await keylistCmd.handlePagination(interaction, config);
          }
          return;
        }
        if (interaction.customId.startsWith(BUTTON_IDS.SUPPORT_OPEN_PREFIX)) {
          await handleSupportOpenButton(interaction);
          return;
        }
        if (interaction.customId.startsWith(BUTTON_IDS.ONBOARDING_TOGGLE_PREFIX)) {
          await handleOnboardingToggleButton(interaction);
          return;
        }
        return;
      }

      if (interaction.isStringSelectMenu()) {
        if (interaction.customId === SELECT_IDS.CLAIM_PLAN_SELECT) {
          await handleClaimPlanSelect(interaction);
          return;
        }
        if (interaction.customId.startsWith(SELECT_IDS.CLAIM_PROVIDER_SELECT_PREFIX)) {
          await handleClaimProviderSelect(interaction);
          return;
        }
        if (interaction.customId === SELECT_IDS.ONBOARDING_ROLES_SELECT) {
          await handleOnboardingSelect(interaction);
          return;
        }
        return;
      }

      if (interaction.isModalSubmit()) {
        if (interaction.customId === MODAL_IDS.VERIFY_SUBMIT) {
          await handleVerifyModalSubmit(interaction);
          return;
        }
        if (interaction.customId === MODAL_IDS.TICKET_ADD_MEMBER_MODAL) {
          await handleTicketMemberModalSubmit(interaction, config, 'add');
          return;
        }
        if (interaction.customId === MODAL_IDS.TICKET_REMOVE_MEMBER_MODAL) {
          await handleTicketMemberModalSubmit(interaction, config, 'remove');
          return;
        }
        if (interaction.customId.startsWith(MODAL_IDS.SUPPORT_MODAL_PREFIX)) {
          await handleSupportModalSubmit(interaction);
        }
      }
    } catch (err) {
      logger.error('InteractionCreate', `Unhandled interaction error (${interaction.id})`, err);
      if (interaction.isRepliable()) {
        await safeReplyError(
          interaction,
          'Unexpected Error',
          'An internal error occurred while processing your request. Please try again shortly.'
        );
      }
    }
  },
};
