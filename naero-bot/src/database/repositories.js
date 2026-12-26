const { getDb } = require('./db');

const auditRepo = {
  log(eventType, actorId = null, targetId = null, details = {}) {
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (event_type, actor_id, target_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(eventType, actorId, targetId, JSON.stringify(details || {}), new Date().toISOString());
  },

  listRecent(limit = 20) {
    const db = getDb();
    return db
      .prepare('SELECT id, event_type, actor_id, target_id, details_json, created_at FROM audit_logs ORDER BY id DESC LIMIT ?')
      .all(limit);
  },
};

const configRepo = {
  getServerConfig(guildId) {
    const db = getDb();
    const row = db
      .prepare('SELECT guild_id, channels_json, roles_json, panels_json, updated_at FROM server_config WHERE guild_id = ?')
      .get(guildId);
    if (!row) {
      return { guildId, channels: {}, roles: {}, panels: {}, updatedAt: null };
    }
    return {
      guildId: row.guild_id,
      channels: JSON.parse(row.channels_json || '{}'),
      roles: JSON.parse(row.roles_json || '{}'),
      panels: JSON.parse(row.panels_json || '{}'),
      updatedAt: row.updated_at,
    };
  },

  saveServerConfig(guildId, { channels, roles, panels }) {
    const db = getDb();
    const current = this.getServerConfig(guildId);
    const nextChannels = channels ? { ...current.channels, ...channels } : current.channels;
    const nextRoles = roles ? { ...current.roles, ...roles } : current.roles;
    const nextPanels = panels ? { ...current.panels, ...panels } : current.panels;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO server_config (guild_id, channels_json, roles_json, panels_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         channels_json = excluded.channels_json,
         roles_json = excluded.roles_json,
         panels_json = excluded.panels_json,
         updated_at = excluded.updated_at`
    ).run(
      guildId,
      JSON.stringify(nextChannels),
      JSON.stringify(nextRoles),
      JSON.stringify(nextPanels),
      now
    );

    return this.getServerConfig(guildId);
  },

  resetServerConfig(guildId) {
    const db = getDb();
    db.prepare('DELETE FROM server_config WHERE guild_id = ?').run(guildId);
  },

  getSetting(key, fallback = null) {
    const db = getDb();
    const row = db.prepare('SELECT value FROM bot_settings WHERE key = ?').get(key);
    return row ? row.value : fallback;
  },

  setSetting(key, value) {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO bot_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    ).run(key, String(value), now);
  },
};

const verifyRepo = {
  createOrReplacePending(userId, codeHash, expiresAtMs) {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO verifications (user_id, code_hash, expires_at, attempts, status, verified_at, updated_at)
       VALUES (?, ?, ?, 0, 'pending', NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         status = 'pending',
         verified_at = NULL,
         updated_at = excluded.updated_at`
    ).run(userId, codeHash, expiresAtMs, now);
  },

  getPending(userId) {
    const db = getDb();
    return db
      .prepare('SELECT user_id, code_hash, expires_at, attempts, status FROM verifications WHERE user_id = ?')
      .get(userId);
  },

  incrementAttempt(userId) {
    const db = getDb();
    db.prepare('UPDATE verifications SET attempts = attempts + 1, updated_at = ? WHERE user_id = ?').run(
      new Date().toISOString(),
      userId
    );
  },

  markVerified(userId, username) {
    const db = getDb();
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE verifications SET status = 'verified', verified_at = ?, updated_at = ? WHERE user_id = ?`
      ).run(now, now, userId);

      db.prepare(
        `INSERT INTO verification_records (user_id, username, verified_at) VALUES (?, ?, ?)`
      ).run(userId, username, now);
    });
    tx();
  },

  countVerified() {
    const db = getDb();
    const row = db.prepare('SELECT COUNT(*) AS count FROM verification_records').get();
    return row ? row.count : 0;
  },
};

const keyRepo = {
  insertBatch(keys, { tier = 'Standard', notes = null, createdBy }) {
    const db = getDb();
    const now = new Date().toISOString();
    const stmt = db.prepare(
      `INSERT INTO keys (key_value, tier, notes, status, created_by, created_at)
       VALUES (?, ?, ?, 'available', ?, ?)`
    );
    const tx = db.transaction((items) => {
      for (const k of items) {
        stmt.run(k, tier, notes, createdBy, now);
      }
    });
    tx(keys);
  },

  /**
   * Atomically finds either an already-claimed key for the user or claims one available key
   * inside an immediate SQLite transaction so two concurrent clicks never receive the same key.
   */
  claimKeyAtomic(userId) {
    const db = getDb();
    const tx = db.transaction(() => {
      const existing = db
        .prepare(
          `SELECT id, key_value, tier, status, claimed_by, claimed_at
           FROM keys
           WHERE claimed_by = ? AND status = 'claimed'
           LIMIT 1`
        )
        .get(userId);

      if (existing) {
        return { outcome: 'already_claimed', key: existing };
      }

      const candidate = db
        .prepare(
          `SELECT id, key_value, tier
           FROM keys
           WHERE status = 'available' AND claimed_by IS NULL
           ORDER BY id ASC
           LIMIT 1`
        )
        .get();

      if (!candidate) {
        return { outcome: 'empty', key: null };
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `UPDATE keys
           SET status = 'claimed', claimed_by = ?, claimed_at = ?
           WHERE id = ? AND status = 'available' AND claimed_by IS NULL`
        )
        .run(userId, now, candidate.id);

      if (info.changes !== 1) {
        return { outcome: 'empty', key: null };
      }

      const updated = db
        .prepare('SELECT id, key_value, tier, status, claimed_by, claimed_at FROM keys WHERE id = ?')
        .get(candidate.id);
      return { outcome: 'claimed', key: updated };
    });

    return tx.immediate();
  },

  getCounts() {
    const db = getDb();
    const rows = db.prepare('SELECT status, COUNT(*) AS count FROM keys GROUP BY status').all();
    const result = { total: 0, available: 0, claimed: 0, revoked: 0 };
    for (const row of rows) {
      result.total += row.count;
      if (row.status in result) {
        result[row.status] = row.count;
      }
    }
    return result;
  },

  list({ status = 'all', limit = 15, offset = 0 }) {
    const db = getDb();
    if (status && status !== 'all') {
      return db
        .prepare(
          `SELECT id, key_value, tier, status, notes, claimed_by, claimed_at, created_at
           FROM keys WHERE status = ? ORDER BY id DESC LIMIT ? OFFSET ?`
        )
        .all(status, limit, offset);
    }
    return db
      .prepare(
        `SELECT id, key_value, tier, status, notes, claimed_by, claimed_at, created_at
         FROM keys ORDER BY id DESC LIMIT ? OFFSET ?`
      )
      .all(limit, offset);
  },

  findByKey(keyValue) {
    const db = getDb();
    return db.prepare('SELECT * FROM keys WHERE key_value = ?').get(String(keyValue || '').trim().toUpperCase());
  },

  findClaimedByUser(userId) {
    const db = getDb();
    return db
      .prepare(
        `SELECT id, key_value, tier, status, claimed_by, claimed_at
         FROM keys
         WHERE claimed_by = ? AND status = 'claimed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(String(userId || ''));
  },

  searchKeys(query = '', limit = 20) {
    const db = getDb();
    const clean = String(query || '').trim().toUpperCase();
    if (!clean) {
      return db
        .prepare('SELECT key_value, status, tier FROM keys ORDER BY id DESC LIMIT ?')
        .all(limit);
    }
    return db
      .prepare('SELECT key_value, status, tier FROM keys WHERE key_value LIKE ? ORDER BY id DESC LIMIT ?')
      .all(`%${clean}%`, limit);
  },

  deleteByKey(keyValue) {
    const db = getDb();
    const info = db.prepare('DELETE FROM keys WHERE key_value = ?').run(String(keyValue || '').trim().toUpperCase());
    return info.changes > 0;
  },

  revokeByUserId(userId, revokedBy) {
    const db = getDb();
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `UPDATE keys
         SET status = 'revoked', revoked_by = ?, revoked_at = ?
         WHERE claimed_by = ? AND status = 'claimed'`
      )
      .run(revokedBy, now, userId);
    return info.changes;
  },
};

const scriptRepo = {
  get(platform) {
    const db = getDb();
    return db.prepare('SELECT platform, script_content, updated_by, updated_at FROM loader_scripts WHERE platform = ?').get(platform);
  },

  getAll() {
    const db = getDb();
    const rows = db.prepare('SELECT platform, script_content, updated_by, updated_at FROM loader_scripts').all();
    const map = { pc: null, mobile: null };
    for (const r of rows) {
      map[r.platform] = r;
    }
    return map;
  },

  set(platform, scriptContent, updatedBy) {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO loader_scripts (platform, script_content, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(platform) DO UPDATE SET
         script_content = excluded.script_content,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    ).run(platform, scriptContent, updatedBy, now);
    return this.get(platform);
  },

  remove(platform) {
    const db = getDb();
    const info = db.prepare('DELETE FROM loader_scripts WHERE platform = ?').run(platform);
    return info.changes > 0;
  },
};

const warnRepo = {
  add(guildId, userId, moderatorId, reason) {
    const db = getDb();
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(guildId, userId, moderatorId, String(reason || 'No reason provided').slice(0, 500), now);
    return { id: info.lastInsertRowid, guildId, userId, moderatorId, reason, createdAt: now };
  },

  listByUser(guildId, userId) {
    const db = getDb();
    return db
      .prepare(
        `SELECT id, guild_id, user_id, moderator_id, reason, created_at
         FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id DESC`
      )
      .all(guildId, userId);
  },

  countByUser(guildId, userId) {
    const db = getDb();
    const row = db
      .prepare('SELECT COUNT(*) AS count FROM warnings WHERE guild_id = ? AND user_id = ?')
      .get(guildId, userId);
    return row ? row.count : 0;
  },

  clearByUser(guildId, userId) {
    const db = getDb();
    const info = db.prepare('DELETE FROM warnings WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    return info.changes;
  },
};

const ticketRepo = {
  create({ ticketCode, guildId, channelId, ownerId, category, subject }) {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO tickets (ticket_code, guild_id, channel_id, owner_id, category, subject, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(ticketCode, guildId, channelId, ownerId, category, String(subject || '').slice(0, 180), now, now);
    return this.getByChannelId(channelId);
  },

  getByChannelId(channelId) {
    const db = getDb();
    return db.prepare('SELECT * FROM tickets WHERE channel_id = ?').get(channelId);
  },

  claim(channelId, staffId) {
    const db = getDb();
    db.prepare('UPDATE tickets SET claimed_by = ?, updated_at = ? WHERE channel_id = ?').run(
      staffId,
      new Date().toISOString(),
      channelId
    );
    return this.getByChannelId(channelId);
  },

  setStatus(channelId, status) {
    const db = getDb();
    db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE channel_id = ?').run(
      status,
      new Date().toISOString(),
      channelId
    );
    return this.getByChannelId(channelId);
  },

  saveTranscript(channelId, transcript) {
    const db = getDb();
    db.prepare('UPDATE tickets SET transcript = ?, updated_at = ? WHERE channel_id = ?').run(
      String(transcript || ''),
      new Date().toISOString(),
      channelId
    );
    return this.getByChannelId(channelId);
  },
};

module.exports = {
  auditRepo,
  configRepo,
  verifyRepo,
  keyRepo,
  scriptRepo,
  warnRepo,
  ticketRepo,
};
