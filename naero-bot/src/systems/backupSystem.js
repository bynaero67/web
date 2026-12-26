const fs = require('node:fs');
const path = require('node:path');
const { getDb, reopenDatabase } = require('../database/db');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function createDatabaseBackup(config) {
  ensureDir(config.backupDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `naero-backup-${stamp}.db`;
  const targetPath = path.join(config.backupDir, filename);

  const db = getDb();
  await db.backup(targetPath);

  return { filename, targetPath };
}

function listBackups(config) {
  ensureDir(config.backupDir);
  return fs
    .readdirSync(config.backupDir)
    .filter((f) => f.endsWith('.db') && !f.startsWith('.'))
    .sort()
    .reverse();
}

function restoreDatabaseBackup(config, filename) {
  const cleanName = path.basename(String(filename || '').trim());
  if (!cleanName || !cleanName.endsWith('.db')) {
    throw new Error('Provide a valid `.db` backup filename inside the backups directory.');
  }

  const resolvedBackupDir = path.resolve(config.backupDir);
  const resolvedSource = path.resolve(resolvedBackupDir, cleanName);

  // Strict path confinement check
  if (!resolvedSource.startsWith(resolvedBackupDir + path.sep)) {
    throw new Error('Invalid backup file path.');
  }

  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`Backup file \`${cleanName}\` was not found in backups/.`);
  }

  // Validate SQLite magic header before overwriting active DB
  const fd = fs.openSync(resolvedSource, 'r');
  const header = Buffer.alloc(16);
  fs.readSync(fd, header, 0, 16, 0);
  fs.closeSync(fd);
  if (!header.toString('utf8').startsWith('SQLite format 3')) {
    throw new Error('Selected file is not a valid SQLite 3 database backup.');
  }

  const db = getDb();
  db.close();
  fs.copyFileSync(resolvedSource, config.dbPath);

  // Clean up any stale WAL/SHM files from previous state
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${config.dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }

  reopenDatabase();
  return { filename: cleanName };
}

module.exports = {
  createDatabaseBackup,
  listBackups,
  restoreDatabaseBackup,
};
