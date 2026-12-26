const fs = require('node:fs');
const path = require('node:path');
const { REST, Routes } = require('discord.js');
const { getConfig } = require('./config/env');
const logger = require('./utils/logger');

async function deployCommands() {
  const config = getConfig({ requireToken: true });
  const commandsDir = path.join(__dirname, 'commands');
  const files = fs.readdirSync(commandsDir).filter((file) => file.endsWith('.js'));

  const payload = [];
  for (const file of files) {
    const command = require(path.join(commandsDir, file));
    if (command?.data && typeof command.execute === 'function') {
      payload.push(command.data.toJSON());
    } else {
      logger.warn('Deploy', `Skipping invalid command module: ${file}`);
    }
  }

  const rest = new REST({ version: '10' }).setToken(config.token);
  logger.info('Deploy', `Registering ${payload.length} slash commands for guild ${config.guildId}...`);

  const registered = await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: payload,
  });

  logger.info('Deploy', `Successfully registered ${Array.isArray(registered) ? registered.length : payload.length} slash commands.`);
}

deployCommands().catch((err) => {
  logger.error('Deploy', 'Slash command registration failed', err);
  process.exit(1);
});
