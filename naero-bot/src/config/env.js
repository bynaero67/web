const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config();

const PLACEHOLDER_PREFIX = 'PASTE_YOUR_';

function readEnv(key, required = true) {
  const value = (process.env[key] || '').trim();
  if (required && (!value || value.startsWith(PLACEHOLDER_PREFIX))) {
    throw new Error(
      `Missing or placeholder environment variable: ${key}. Update your .env file before running Naero.`
    );
  }
  return value;
}

function getConfig({ requireToken = true } = {}) {
  const token = readEnv('DISCORD_TOKEN', requireToken);
  const clientId = readEnv('CLIENT_ID', true);
  const guildId = readEnv('GUILD_ID', true);
  const ownerId = readEnv('OWNER_ID', true);

  if (!/^\d{17,22}$/.test(clientId)) {
    throw new Error('CLIENT_ID must be a valid Discord snowflake ID.');
  }
  if (!/^\d{17,22}$/.test(guildId)) {
    throw new Error('GUILD_ID must be a valid Discord snowflake ID.');
  }
  if (!/^\d{17,22}$/.test(ownerId)) {
    throw new Error('OWNER_ID must be a valid Discord user ID.');
  }

  const rootDir = path.resolve(__dirname, '..', '..');
  const dataDir = path.resolve(rootDir, process.env.DATA_DIR || './data');
  const backupDir = path.resolve(rootDir, process.env.BACKUP_DIR || './backups');

  return {
    token,
    clientId,
    guildId,
    ownerId,
    nodeEnv: (process.env.NODE_ENV || 'production').trim(),
    rootDir,
    dataDir,
    backupDir,
    dbPath: path.join(dataDir, 'naero.db'),
  };
}

module.exports = { getConfig };
