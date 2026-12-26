import fs from 'node:fs';
import path from 'node:path';

type Row = Record<string, unknown>;

interface TableStore {
  tg_users: Map<string, Row>;
  verification_codes: Map<string, Row>;
  access_keys: Map<string, Row>;
  loader_scripts: Map<string, Row>;
  bot_settings: Map<string, Row>;
  known_chats: Map<string, Row>;
  support_tickets: Row[];
  nextTicketId: number;
}

interface SerializedStore {
  tg_users: Row[];
  verification_codes: Row[];
  access_keys: Row[];
  loader_scripts: Row[];
  bot_settings: Row[];
  known_chats: Row[];
  support_tickets: Row[];
  nextTicketId: number;
}

/**
 * Zero-dependency in-memory/JSON drop-in replacement for better-sqlite3
 * used by NodeTelegramEngine so the app runs cleanly without native SQLite addons.
 */
export class JsonSqliteDatabase {
  private readonly filePath: string;
  private store: TableStore;

  constructor(filename: string) {
    this.filePath = filename.endsWith('.db')
      ? filename.replace(/\.db$/i, '.json')
      : `${filename}.json`;
    this.store = {
      tg_users: new Map(),
      verification_codes: new Map(),
      access_keys: new Map(),
      loader_scripts: new Map(),
      bot_settings: new Map(),
      known_chats: new Map(),
      support_tickets: [],
      nextTicketId: 1,
    };
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<SerializedStore>;
      for (const r of raw.tg_users ?? []) {
        if (r?.user_id !== undefined) this.store.tg_users.set(String(r.user_id), r);
      }
      for (const r of raw.verification_codes ?? []) {
        if (r?.user_id !== undefined) this.store.verification_codes.set(String(r.user_id), r);
      }
      for (const r of raw.access_keys ?? []) {
        if (r?.key_value !== undefined) this.store.access_keys.set(String(r.key_value), r);
      }
      for (const r of raw.loader_scripts ?? []) {
        if (r?.platform !== undefined) this.store.loader_scripts.set(String(r.platform), r);
      }
      for (const r of raw.bot_settings ?? []) {
        if (r?.k !== undefined) this.store.bot_settings.set(String(r.k), r);
      }
      for (const r of raw.known_chats ?? []) {
        if (r?.chat_id !== undefined) this.store.known_chats.set(String(r.chat_id), r);
      }
      this.store.support_tickets = Array.isArray(raw.support_tickets) ? raw.support_tickets : [];
      this.store.nextTicketId = typeof raw.nextTicketId === 'number' ? raw.nextTicketId : 1;
    } catch {
      // start fresh on corrupt file
    }
  }

  private flush(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const data: SerializedStore = {
        tg_users: [...this.store.tg_users.values()],
        verification_codes: [...this.store.verification_codes.values()],
        access_keys: [...this.store.access_keys.values()],
        loader_scripts: [...this.store.loader_scripts.values()],
        bot_settings: [...this.store.bot_settings.values()],
        known_chats: [...this.store.known_chats.values()],
        support_tickets: this.store.support_tickets,
        nextTicketId: this.store.nextTicketId,
      };
      fs.writeFileSync(this.filePath, JSON.stringify(data), 'utf8');
    } catch {
      // ignore ephemeral disk errors
    }
  }

  exec(_source: string): this {
    return this;
  }

  pragma(_source: string): unknown {
    this.flush();
    return null;
  }

  close(): this {
    this.flush();
    return this;
  }

  transaction<F extends (...args: never[]) => unknown>(fn: F): F {
    const wrapped = (...args: Parameters<F>): ReturnType<F> => {
      const result = fn(...args) as ReturnType<F>;
      this.flush();
      return result;
    };
    return wrapped as F;
  }

  prepare(sqlText: string) {
    const norm = sqlText.replace(/\s+/g, ' ').trim();
    const self = this;

    return {
      run(...params: unknown[]): { changes: number; lastInsertRowid: number } {
        let changes = 0;
        let lastInsertRowid = 0;

        if (norm.startsWith('INSERT OR IGNORE INTO loader_scripts')) {
          const [platform, script, updated_at] = params;
          const k = String(platform);
          if (!self.store.loader_scripts.has(k)) {
            self.store.loader_scripts.set(k, { platform: k, script, updated_at });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT INTO loader_scripts')) {
          const [platform, script, updated_at] = params;
          const k = String(platform);
          const existing = self.store.loader_scripts.get(k);
          const condUpdate = norm.includes('WHERE excluded.updated_at > loader_scripts.updated_at');
          if (!existing || !condUpdate || Number(updated_at) > Number(existing.updated_at || 0)) {
            self.store.loader_scripts.set(k, { platform: k, script, updated_at });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT OR IGNORE INTO bot_settings')) {
          const [k, v] = params;
          const key = String(k);
          if (!self.store.bot_settings.has(key)) {
            self.store.bot_settings.set(key, { k: key, v });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT OR REPLACE INTO bot_settings')) {
          const [k, v] = params;
          self.store.bot_settings.set(String(k), { k: String(k), v });
          changes = 1;
        } else if (norm.startsWith("INSERT INTO bot_settings (k, v) VALUES ('maintenance'")) {
          const [v] = params;
          self.store.bot_settings.set('maintenance', { k: 'maintenance', v });
          changes = 1;
        } else if (norm.startsWith('INSERT OR IGNORE INTO tg_users')) {
          const [user_id, username, display_name, chat_id, verified, verified_at, last_seen_at] = params;
          const k = String(user_id);
          if (!self.store.tg_users.has(k)) {
            self.store.tg_users.set(k, { user_id: k, username, display_name, chat_id, verified, verified_at, last_seen_at });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT INTO tg_users')) {
          const [user_id, username, display_name, chat_id, last_seen_at] = params;
          const k = String(user_id);
          const prev = self.store.tg_users.get(k);
          if (prev) {
            self.store.tg_users.set(k, {
              ...prev,
              username: username ?? prev.username,
              display_name: display_name ?? prev.display_name,
              chat_id: chat_id ?? prev.chat_id,
              last_seen_at,
            });
          } else {
            self.store.tg_users.set(k, {
              user_id: k,
              username: username || '',
              display_name: display_name || '',
              chat_id: chat_id ?? null,
              verified: 0,
              verified_at: null,
              last_seen_at,
            });
          }
          changes = 1;
        } else if (norm.startsWith('UPDATE tg_users SET verified = 1')) {
          const [verified_at, user_id] = params;
          const k = String(user_id);
          const prev = self.store.tg_users.get(k);
          if (prev) {
            prev.verified = 1;
            prev.verified_at = verified_at;
            changes = 1;
          }
        } else if (norm.startsWith('INSERT OR IGNORE INTO known_chats')) {
          const [chat_id, title, chat_type, last_seen_at] = params;
          const k = String(chat_id);
          if (!self.store.known_chats.has(k)) {
            self.store.known_chats.set(k, { chat_id: k, title, chat_type, last_seen_at });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT INTO known_chats')) {
          const [chat_id, title, chat_type, last_seen_at] = params;
          const k = String(chat_id);
          const prev = self.store.known_chats.get(k);
          self.store.known_chats.set(k, {
            chat_id: k,
            title: title ?? prev?.title ?? null,
            chat_type: chat_type ?? prev?.chat_type ?? 'private',
            last_seen_at,
          });
          changes = 1;
        } else if (norm.startsWith('INSERT INTO verification_codes')) {
          const [user_id, code, expires_at, created_at] = params;
          self.store.verification_codes.set(String(user_id), {
            user_id: String(user_id),
            code,
            expires_at,
            attempts: 0,
            created_at,
          });
          changes = 1;
        } else if (norm.startsWith('DELETE FROM verification_codes WHERE user_id')) {
          if (self.store.verification_codes.delete(String(params[0]))) changes = 1;
        } else if (norm.startsWith('UPDATE verification_codes SET attempts = attempts + 1')) {
          const rec = self.store.verification_codes.get(String(params[0]));
          if (rec) {
            rec.attempts = Number(rec.attempts || 0) + 1;
            changes = 1;
          }
        } else if (norm.startsWith('INSERT OR IGNORE INTO access_keys (key_value, tier, claimed_by')) {
          const [key_value, tier, claimed_by, claimed_tag, claimed_at, revoked, created_at] = params;
          const k = String(key_value);
          if (!self.store.access_keys.has(k)) {
            self.store.access_keys.set(k, { key_value: k, tier, claimed_by, claimed_tag, claimed_at, revoked, created_at });
            changes = 1;
          }
        } else if (norm.startsWith('INSERT OR IGNORE INTO access_keys (key_value, tier, created_at)')) {
          const [key_value, tier, created_at] = params;
          const k = String(key_value);
          if (!self.store.access_keys.has(k)) {
            self.store.access_keys.set(k, {
              key_value: k,
              tier,
              claimed_by: null,
              claimed_tag: null,
              claimed_at: null,
              revoked: 0,
              created_at,
            });
            changes = 1;
          }
        } else if (norm.startsWith('UPDATE access_keys SET claimed_by = ?')) {
          const [claimed_by, claimed_tag, claimed_at, key_value] = params;
          const rec = self.store.access_keys.get(String(key_value));
          if (rec && rec.claimed_by === null) {
            rec.claimed_by = claimed_by;
            rec.claimed_tag = claimed_tag;
            rec.claimed_at = claimed_at;
            changes = 1;
          }
        } else if (norm.startsWith('DELETE FROM access_keys WHERE key_value')) {
          if (self.store.access_keys.delete(String(params[0]))) changes = 1;
        } else if (norm.startsWith('UPDATE access_keys SET revoked = 1 WHERE claimed_by')) {
          const uid = String(params[0]);
          for (const rec of self.store.access_keys.values()) {
            if (String(rec.claimed_by) === uid) {
              rec.revoked = 1;
              changes += 1;
            }
          }
        } else if (norm.startsWith('INSERT INTO support_tickets')) {
          const [ticket_code, category, user_id, username, subject, details, created_at] = params;
          lastInsertRowid = self.store.nextTicketId++;
          self.store.support_tickets.push({
            id: lastInsertRowid,
            ticket_code,
            category,
            user_id,
            username,
            subject,
            details,
            created_at,
          });
          changes = 1;
        }

        if (changes > 0) self.flush();
        return { changes, lastInsertRowid };
      },

      get(...params: unknown[]): unknown {
        if (norm.startsWith('SELECT COUNT(*) AS c FROM access_keys WHERE claimed_by IS NULL AND revoked = 0')) {
          return {
            c: [...self.store.access_keys.values()].filter((r) => !r.claimed_by && !r.revoked).length,
          };
        }
        if (norm.startsWith('SELECT COUNT(*) AS c FROM access_keys WHERE claimed_by IS NOT NULL AND revoked = 0')) {
          return {
            c: [...self.store.access_keys.values()].filter((r) => Boolean(r.claimed_by) && !r.revoked).length,
          };
        }
        if (norm.startsWith('SELECT COUNT(*) AS c FROM access_keys WHERE revoked = 1')) {
          return { c: [...self.store.access_keys.values()].filter((r) => Number(r.revoked) === 1).length };
        }
        if (norm.startsWith('SELECT COUNT(*) AS c FROM access_keys')) {
          return { c: self.store.access_keys.size };
        }
        if (norm.startsWith('SELECT COUNT(*) AS c FROM tg_users WHERE verified = 1')) {
          return { c: [...self.store.tg_users.values()].filter((r) => Number(r.verified) === 1).length };
        }
        if (norm.startsWith('SELECT COUNT(*) AS c FROM tg_users')) {
          return { c: self.store.tg_users.size };
        }
        if (norm.startsWith('SELECT verified FROM tg_users WHERE user_id')) {
          return self.store.tg_users.get(String(params[0]));
        }
        if (norm.startsWith('SELECT key_value, tier FROM access_keys WHERE claimed_by')) {
          const uid = String(params[0]);
          return [...self.store.access_keys.values()].find(
            (r) => String(r.claimed_by) === uid && Number(r.revoked) === 0
          );
        }
        if (norm.startsWith('SELECT key_value, revoked FROM access_keys WHERE claimed_by')) {
          const uid = String(params[0]);
          return [...self.store.access_keys.values()].find((r) => String(r.claimed_by) === uid);
        }
        if (norm.startsWith('SELECT key_value FROM access_keys WHERE claimed_by IS NULL AND revoked = 0')) {
          return [...self.store.access_keys.values()]
            .filter((r) => !r.claimed_by && Number(r.revoked) === 0)
            .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0))[0];
        }
        if (norm.startsWith('SELECT key_value, tier, claimed_by, claimed_tag, revoked FROM access_keys WHERE key_value')) {
          return self.store.access_keys.get(String(params[0]));
        }
        if (norm.startsWith("SELECT v FROM bot_settings WHERE k = 'maintenance'")) {
          return self.store.bot_settings.get('maintenance');
        }
        if (norm.startsWith('SELECT script FROM loader_scripts WHERE platform')) {
          return self.store.loader_scripts.get(String(params[0]));
        }
        if (norm.startsWith('SELECT code, expires_at, attempts FROM verification_codes WHERE user_id')) {
          return self.store.verification_codes.get(String(params[0]));
        }
        return undefined;
      },

      all(): unknown[] {
        if (norm.startsWith('SELECT * FROM tg_users')) {
          return [...self.store.tg_users.values()].slice(0, 500);
        }
        if (norm.startsWith('SELECT * FROM known_chats')) {
          return [...self.store.known_chats.values()].slice(0, 200);
        }
        if (norm.startsWith('SELECT chat_id, title, chat_type FROM known_chats')) {
          return [...self.store.known_chats.values()]
            .sort((a, b) => Number(b.last_seen_at || 0) - Number(a.last_seen_at || 0))
            .slice(0, 50);
        }
        if (norm.startsWith('SELECT * FROM access_keys')) {
          return [...self.store.access_keys.values()].slice(0, 1000);
        }
        if (norm.startsWith('SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys WHERE claimed_by IS NULL')) {
          return [...self.store.access_keys.values()]
            .filter((r) => !r.claimed_by && Number(r.revoked) === 0)
            .sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0))
            .slice(0, 25);
        }
        if (norm.startsWith('SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys WHERE claimed_by IS NOT NULL')) {
          return [...self.store.access_keys.values()]
            .filter((r) => Boolean(r.claimed_by))
            .sort((a, b) => Number(b.claimed_at || 0) - Number(a.claimed_at || 0))
            .slice(0, 25);
        }
        if (norm.startsWith('SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys')) {
          return [...self.store.access_keys.values()]
            .sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0))
            .slice(0, 25);
        }
        if (norm.startsWith('SELECT * FROM loader_scripts')) {
          return [...self.store.loader_scripts.values()];
        }
        return [];
      },
    };
  }
}

export default JsonSqliteDatabase;
