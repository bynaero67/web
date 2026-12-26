const fs = require('node:fs');
const path = require('node:path');
const logger = require('../utils/logger');

let BetterSqlite3 = null;
try {
  BetterSqlite3 = require('better-sqlite3');
} catch {
  BetterSqlite3 = null;
}

class JsonBotDatabase {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.jsonPath = String(dbPath).replace(/\.db$/i, '.json');
    this.state = {
      audit_logs: [],
      server_config: [],
      bot_settings: [],
      verifications: [],
      verification_records: [],
      keys: [],
      loader_scripts: [],
      warnings: [],
      tickets: [],
      _seq: { audit_logs: 0, verification_records: 0, keys: 0, warnings: 0, tickets: 0 },
    };
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.jsonPath)) {
        const raw = fs.readFileSync(this.jsonPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.state = {
            ...this.state,
            ...parsed,
            _seq: { ...this.state._seq, ...(parsed._seq || {}) },
          };
        }
      }
    } catch {
      // start with clean in-memory state if JSON snapshot cannot be parsed
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.jsonPath), { recursive: true });
      const tmp = `${this.jsonPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.jsonPath);
    } catch {
      // non-fatal on read-only filesystems
    }
  }

  _nextId(table) {
    this.state._seq[table] = (this.state._seq[table] || 0) + 1;
    return this.state._seq[table];
  }

  exec() {
    return this;
  }

  pragma() {
    return [];
  }

  close() {
    this._save();
  }

  transaction(fn) {
    const wrapped = (...args) => {
      const result = fn(...args);
      this._save();
      return result;
    };
    wrapped.immediate = (...args) => wrapped(...args);
    return wrapped;
  }

  prepare(rawSql) {
    const sql = String(rawSql).replace(/\s+/g, ' ').trim();
    const upper = sql.toUpperCase();
    const self = this;

    const run = (...params) => {
      if (upper.startsWith('INSERT INTO AUDIT_LOGS')) {
        const [event_type, actor_id, target_id, details_json, created_at] = params;
        const id = self._nextId('audit_logs');
        self.state.audit_logs.push({ id, event_type, actor_id, target_id, details_json, created_at });
        if (self.state.audit_logs.length > 2000) {
          self.state.audit_logs = self.state.audit_logs.slice(-2000);
        }
        self._save();
        return { changes: 1, lastInsertRowid: id };
      }

      if (upper.startsWith('INSERT INTO SERVER_CONFIG')) {
        const [guild_id, channels_json, roles_json, panels_json, updated_at] = params;
        const idx = self.state.server_config.findIndex((r) => r.guild_id === guild_id);
        const row = { guild_id, channels_json, roles_json, panels_json, updated_at };
        if (idx >= 0) self.state.server_config[idx] = row;
        else self.state.server_config.push(row);
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('DELETE FROM SERVER_CONFIG')) {
        const [guild_id] = params;
        const before = self.state.server_config.length;
        self.state.server_config = self.state.server_config.filter((r) => r.guild_id !== guild_id);
        self._save();
        return { changes: before - self.state.server_config.length };
      }

      if (upper.startsWith('INSERT INTO BOT_SETTINGS')) {
        const [key, value, updated_at] = params;
        const idx = self.state.bot_settings.findIndex((r) => r.key === key);
        const row = { key, value, updated_at };
        if (idx >= 0) self.state.bot_settings[idx] = row;
        else self.state.bot_settings.push(row);
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('INSERT INTO VERIFICATIONS')) {
        const [user_id, code_hash, expires_at, updated_at] = params;
        const idx = self.state.verifications.findIndex((r) => r.user_id === user_id);
        const row = {
          user_id,
          code_hash,
          expires_at,
          attempts: 0,
          status: 'pending',
          verified_at: null,
          updated_at,
        };
        if (idx >= 0) self.state.verifications[idx] = row;
        else self.state.verifications.push(row);
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('UPDATE VERIFICATIONS SET ATTEMPTS = ATTEMPTS + 1')) {
        const [updated_at, user_id] = params;
        const row = self.state.verifications.find((r) => r.user_id === user_id);
        if (!row) return { changes: 0 };
        row.attempts = (row.attempts || 0) + 1;
        row.updated_at = updated_at;
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith("UPDATE VERIFICATIONS SET STATUS = 'VERIFIED'")) {
        const [verified_at, updated_at, user_id] = params;
        const row = self.state.verifications.find((r) => r.user_id === user_id);
        if (!row) return { changes: 0 };
        row.status = 'verified';
        row.verified_at = verified_at;
        row.updated_at = updated_at;
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('INSERT INTO VERIFICATION_RECORDS')) {
        const [user_id, username, verified_at] = params;
        const id = self._nextId('verification_records');
        self.state.verification_records.push({ id, user_id, username, verified_at });
        self._save();
        return { changes: 1, lastInsertRowid: id };
      }

      if (upper.startsWith('INSERT INTO KEYS')) {
        const [key_value, tier, notes, created_by, created_at] = params;
        if (self.state.keys.some((k) => k.key_value === key_value)) {
          const err = new Error(`UNIQUE constraint failed: keys.key_value`);
          err.code = 'SQLITE_CONSTRAINT_UNIQUE';
          throw err;
        }
        const id = self._nextId('keys');
        self.state.keys.push({
          id,
          key_value,
          tier,
          notes,
          status: 'available',
          created_by,
          claimed_by: null,
          claimed_at: null,
          revoked_by: null,
          revoked_at: null,
          created_at,
        });
        self._save();
        return { changes: 1, lastInsertRowid: id };
      }

      if (upper.startsWith("UPDATE KEYS SET STATUS = 'CLAIMED'")) {
        const [claimed_by, claimed_at, id] = params;
        const row = self.state.keys.find(
          (k) => k.id === id && k.status === 'available' && k.claimed_by == null
        );
        if (!row) return { changes: 0 };
        row.status = 'claimed';
        row.claimed_by = claimed_by;
        row.claimed_at = claimed_at;
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('DELETE FROM KEYS WHERE KEY_VALUE = ?')) {
        const [key_value] = params;
        const before = self.state.keys.length;
        self.state.keys = self.state.keys.filter((k) => k.key_value !== key_value);
        self._save();
        return { changes: before - self.state.keys.length };
      }

      if (upper.startsWith("UPDATE KEYS SET STATUS = 'REVOKED'")) {
        const [revoked_by, revoked_at, userId] = params;
        let changes = 0;
        for (const k of self.state.keys) {
          if (k.claimed_by === userId && k.status === 'claimed') {
            k.status = 'revoked';
            k.revoked_by = revoked_by;
            k.revoked_at = revoked_at;
            changes += 1;
          }
        }
        self._save();
        return { changes };
      }

      if (upper.startsWith('INSERT INTO LOADER_SCRIPTS')) {
        const [platform, script_content, updated_by, updated_at] = params;
        const idx = self.state.loader_scripts.findIndex((r) => r.platform === platform);
        const row = { platform, script_content, updated_by, updated_at };
        if (idx >= 0) self.state.loader_scripts[idx] = row;
        else self.state.loader_scripts.push(row);
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('DELETE FROM LOADER_SCRIPTS WHERE PLATFORM = ?')) {
        const [platform] = params;
        const before = self.state.loader_scripts.length;
        self.state.loader_scripts = self.state.loader_scripts.filter((r) => r.platform !== platform);
        self._save();
        return { changes: before - self.state.loader_scripts.length };
      }

      if (upper.startsWith('INSERT INTO WARNINGS')) {
        const [guild_id, user_id, moderator_id, reason, created_at] = params;
        const id = self._nextId('warnings');
        if (!Array.isArray(self.state.warnings)) self.state.warnings = [];
        self.state.warnings.push({ id, guild_id, user_id, moderator_id, reason, created_at });
        self._save();
        return { changes: 1, lastInsertRowid: id };
      }

      if (upper.startsWith('DELETE FROM WARNINGS WHERE GUILD_ID = ? AND USER_ID = ?')) {
        const [guild_id, user_id] = params;
        if (!Array.isArray(self.state.warnings)) self.state.warnings = [];
        const before = self.state.warnings.length;
        self.state.warnings = self.state.warnings.filter(
          (w) => !(w.guild_id === guild_id && w.user_id === user_id)
        );
        self._save();
        return { changes: before - self.state.warnings.length };
      }

      if (upper.startsWith('INSERT INTO TICKETS')) {
        const [ticket_code, guild_id, channel_id, owner_id, category, subject, status, created_at] = params;
        const id = self._nextId('tickets');
        if (!Array.isArray(self.state.tickets)) self.state.tickets = [];
        self.state.tickets.push({
          id,
          ticket_code,
          guild_id,
          channel_id,
          owner_id,
          category,
          subject,
          status,
          claimed_by: null,
          transcript: null,
          created_at,
          updated_at: created_at,
        });
        self._save();
        return { changes: 1, lastInsertRowid: id };
      }

      if (upper.startsWith('UPDATE TICKETS SET CLAIMED_BY = ?')) {
        const [claimed_by, updated_at, channel_id] = params;
        const row = (self.state.tickets || []).find((t) => t.channel_id === channel_id);
        if (!row) return { changes: 0 };
        row.claimed_by = claimed_by;
        row.updated_at = updated_at;
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('UPDATE TICKETS SET STATUS = ?')) {
        const [status, updated_at, channel_id] = params;
        const row = (self.state.tickets || []).find((t) => t.channel_id === channel_id);
        if (!row) return { changes: 0 };
        row.status = status;
        row.updated_at = updated_at;
        self._save();
        return { changes: 1 };
      }

      if (upper.startsWith('UPDATE TICKETS SET TRANSCRIPT = ?')) {
        const [transcript, updated_at, channel_id] = params;
        const row = (self.state.tickets || []).find((t) => t.channel_id === channel_id);
        if (!row) return { changes: 0 };
        row.transcript = transcript;
        row.updated_at = updated_at;
        self._save();
        return { changes: 1 };
      }

      return { changes: 0 };
    };

    const all = (...params) => {
      if (upper.startsWith('SELECT STATUS, COUNT(*) AS COUNT FROM KEYS GROUP BY STATUS')) {
        const counts = new Map();
        for (const k of self.state.keys) {
          counts.set(k.status, (counts.get(k.status) || 0) + 1);
        }
        return Array.from(counts.entries()).map(([status, count]) => ({ status, count }));
      }

      if (upper.includes('FROM KEYS WHERE STATUS = ? ORDER BY ID DESC LIMIT ? OFFSET ?')) {
        const [status, limit, offset] = params;
        return self.state.keys
          .filter((k) => k.status === status)
          .sort((a, b) => b.id - a.id)
          .slice(offset, offset + limit);
      }

      if (upper.includes('FROM KEYS ORDER BY ID DESC LIMIT ? OFFSET ?')) {
        const [limit, offset] = params;
        return [...self.state.keys].sort((a, b) => b.id - a.id).slice(offset, offset + limit);
      }

      if (upper.includes('FROM KEYS ORDER BY ID DESC LIMIT ?')) {
        const [limit] = params;
        return [...self.state.keys].sort((a, b) => b.id - a.id).slice(0, limit);
      }

      if (upper.includes('FROM KEYS WHERE KEY_VALUE LIKE ? ORDER BY ID DESC LIMIT ?')) {
        const [pattern, limit] = params;
        const needle = String(pattern || '').replace(/%/g, '').toUpperCase();
        return self.state.keys
          .filter((k) => String(k.key_value || '').toUpperCase().includes(needle))
          .sort((a, b) => b.id - a.id)
          .slice(0, limit);
      }

      if (upper.includes('FROM LOADER_SCRIPTS') && !upper.includes('WHERE PLATFORM = ?')) {
        return [...self.state.loader_scripts];
      }

      if (upper.includes('FROM WARNINGS WHERE GUILD_ID = ? AND USER_ID = ?')) {
        const [guild_id, user_id] = params;
        return (self.state.warnings || [])
          .filter((w) => w.guild_id === guild_id && w.user_id === user_id)
          .sort((a, b) => b.id - a.id);
      }

      if (upper.includes('FROM AUDIT_LOGS ORDER BY ID DESC LIMIT ?')) {
        const [limit] = params;
        return [...self.state.audit_logs].sort((a, b) => b.id - a.id).slice(0, limit);
      }

      return [];
    };

    const get = (...params) => {
      if (upper.includes('FROM SERVER_CONFIG WHERE GUILD_ID = ?')) {
        return self.state.server_config.find((r) => r.guild_id === params[0]);
      }

      if (upper.includes('FROM BOT_SETTINGS WHERE KEY = ?')) {
        return self.state.bot_settings.find((r) => r.key === params[0]);
      }

      if (upper.includes('FROM VERIFICATIONS WHERE USER_ID = ?')) {
        return self.state.verifications.find((r) => r.user_id === params[0]);
      }

      if (upper.startsWith('SELECT COUNT(*) AS COUNT FROM VERIFICATION_RECORDS')) {
        return { count: self.state.verification_records.length };
      }

      if (upper.includes("FROM KEYS WHERE CLAIMED_BY = ? AND STATUS = 'CLAIMED'")) {
        const matches = self.state.keys.filter((k) => k.claimed_by === params[0] && k.status === 'claimed');
        if (upper.includes('ORDER BY ID DESC')) {
          matches.sort((a, b) => b.id - a.id);
        }
        return matches[0];
      }

      if (upper.includes("FROM KEYS WHERE STATUS = 'AVAILABLE' AND CLAIMED_BY IS NULL")) {
        return [...self.state.keys]
          .filter((k) => k.status === 'available' && k.claimed_by == null)
          .sort((a, b) => a.id - b.id)[0];
      }

      if (upper.includes('FROM KEYS WHERE ID = ?')) {
        return self.state.keys.find((k) => k.id === params[0]);
      }

      if (upper.includes('FROM KEYS WHERE KEY_VALUE = ?')) {
        return self.state.keys.find((k) => k.key_value === params[0]);
      }

      if (upper.includes('FROM LOADER_SCRIPTS WHERE PLATFORM = ?')) {
        return self.state.loader_scripts.find((r) => r.platform === params[0]);
      }

      if (upper.includes('FROM TICKETS WHERE CHANNEL_ID = ?')) {
        return (self.state.tickets || []).find((t) => t.channel_id === params[0]);
      }

      if (upper.startsWith('SELECT COUNT(*) AS COUNT FROM WARNINGS WHERE GUILD_ID = ? AND USER_ID = ?')) {
        const [guild_id, user_id] = params;
        return {
          count: (self.state.warnings || []).filter((w) => w.guild_id === guild_id && w.user_id === user_id).length,
        };
      }

      return undefined;
    };

    return { run, all, get };
  }
}

let dbInstance = null;
let activeDbPath = null;

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_value TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL DEFAULT 'Standard',
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'available',
      created_by TEXT NOT NULL,
      claimed_by TEXT,
      claimed_at TEXT,
      revoked_by TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_keys_status ON keys(status);
    CREATE INDEX IF NOT EXISTS idx_keys_claimed_by ON keys(claimed_by);

    CREATE TABLE IF NOT EXISTS verifications (
      user_id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      verified_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verification_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      verified_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS loader_scripts (
      platform TEXT PRIMARY KEY,
      script_content TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_config (
      guild_id TEXT PRIMARY KEY,
      channels_json TEXT NOT NULL DEFAULT '{}',
      roles_json TEXT NOT NULL DEFAULT '{}',
      panels_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      actor_id TEXT,
      target_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_warnings_guild_user ON warnings(guild_id, user_id);

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL UNIQUE,
      owner_id TEXT NOT NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      claimed_by TEXT,
      transcript TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_channel_id ON tickets(channel_id);
  `);
}

function createDbHandle(dbPath) {
  if (BetterSqlite3) {
    const db = new BetterSqlite3(dbPath);
    initSchema(db);
    return { db, mode: 'SQLite' };
  }
  const db = new JsonBotDatabase(dbPath);
  return { db, mode: 'JSON fallback' };
}

function initDatabase(dbPath) {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  activeDbPath = dbPath;

  const { db, mode } = createDbHandle(dbPath);
  dbInstance = db;
  logger.info('Database', `${mode} initialized at ${mode === 'SQLite' ? dbPath : db.jsonPath}`);
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database has not been initialized yet.');
  }
  return dbInstance;
}

function reopenDatabase() {
  if (!activeDbPath) {
    throw new Error('No active database path recorded.');
  }
  if (dbInstance) {
    dbInstance.close();
  }
  const { db } = createDbHandle(activeDbPath);
  dbInstance = db;
  return dbInstance;
}

function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = {
  initDatabase,
  getDb,
  reopenDatabase,
  closeDatabase,
};
