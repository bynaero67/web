import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from './sqlite-shim.ts';
import { fortressStore, type DiscordRequestCategory } from '../db/fortress-store.ts';
import type { TelegramBotHostConfig } from '../db/schema.ts';
import {
  claimBotKeyFromLink,
  getBotKeyLinkStatus,
  getBotOwnerActiveKey,
  listBotKeyPlans,
  requestBotKeyLink,
} from './bot-key-bridge.ts';

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TgChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
}

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  text?: string;
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

interface ConversationState {
  awaiting: 'verify_code' | 'ticket_subject' | 'ticket_details';
  draft?: {
    category: DiscordRequestCategory;
    label: string;
    subject?: string;
  };
}

interface KeyCountRow {
  total: number;
  available: number;
  claimed: number;
  revoked: number;
  users: number;
  verified: number;
}

const SUPPORT_CATEGORIES: Record<
  DiscordRequestCategory,
  { label: string; prompt: string }
> = {
  'game-request': {
    label: '🎮 Game Request',
    prompt: 'What Roblox game or features would you like added?',
  },
  'script-support': {
    label: '🛠️ Script Support',
    prompt: 'Which executor & script module are you using?',
  },
  'bug-report': {
    label: '🐛 Bug Report',
    prompt: 'What bug did you find and how can we reproduce it?',
  },
  support: {
    label: '🎧 General Support',
    prompt: 'What is your question or request subject?',
  },
  'key-help': {
    label: '❓ Key & Verification Help',
    prompt: 'Which key plan or checkpoint issue are you facing?',
  },
};

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function maskKey(keyValue: string): string {
  const parts = keyValue.split('-');
  if (parts.length >= 3) {
    return `${parts[0]}-****-****-${parts[parts.length - 1]}`;
  }
  if (keyValue.length > 8) {
    return `${keyValue.slice(0, 4)}****${keyValue.slice(-4)}`;
  }
  return '****';
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function generateAccessKey(prefix = 'NR'): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const cleanPrefix = prefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NR';
  const seg = () =>
    Array.from({ length: 4 }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join('');
  return `${cleanPrefix}-${seg()}-${seg()}-${seg()}`;
}

function isOwnerUser(userId: number | string | null | undefined, configuredOwnerIds: string): boolean {
  if (userId === null || userId === undefined) return false;
  const cleanOwners = configuredOwnerIds
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^-?\d{4,24}$/.test(s));
  if (cleanOwners.length === 0) return false;
  return cleanOwners.includes(String(userId).trim());
}

function formatDisplayName(user: TgUser): string {
  return [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || user.username || `User ${user.id}`;
}

export interface NodeTelegramEngineOptions {
  token: string;
  ownerId: string;
  channelId: string;
  dataDir: string;
  loaderUrl: string;
  initialConfig: TelegramBotHostConfig;
  onLog: (stream: 'stdout' | 'stderr' | 'host', line: string) => void;
  onReady: (identity: { id: string; username: string; tag: string }) => void;
  onHeartbeat: () => void;
  onFatalError: (reason: string) => void;
}

export class NodeTelegramEngine {
  private readonly token: string;
  private readonly ownerId: string;
  private readonly channelId: string;
  private readonly dbPath: string;
  private readonly db: Database;
  private cfg: TelegramBotHostConfig;
  private readonly loaderUrl: string;
  private readonly onLog: NodeTelegramEngineOptions['onLog'];
  private readonly onReady: NodeTelegramEngineOptions['onReady'];
  private readonly onHeartbeat: NodeTelegramEngineOptions['onHeartbeat'];
  private readonly onFatalError: NodeTelegramEngineOptions['onFatalError'];

  private stopped = false;
  private abortController: AbortController | null = null;
  private offset = 0;
  private startedAt = Math.floor(Date.now() / 1000);
  private conversations = new Map<string, ConversationState>();
  private verifyRateBuckets = new Map<string, number[]>();
  private syncTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: NodeTelegramEngineOptions) {
    this.token = options.token;
    this.ownerId = options.ownerId.trim();
    this.channelId = options.channelId.trim();
    this.cfg = { ...options.initialConfig };
    this.loaderUrl = options.loaderUrl.trim() || 'https://naero.cyou/api/loader';
    this.onLog = options.onLog;
    this.onReady = options.onReady;
    this.onHeartbeat = options.onHeartbeat;
    this.onFatalError = options.onFatalError;

    fs.mkdirSync(options.dataDir, { recursive: true });
    this.dbPath = path.join(options.dataDir, 'naero_telegram.db');
    this.db = new Database(this.dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS tg_users (
        user_id TEXT PRIMARY KEY,
        username TEXT,
        display_name TEXT,
        chat_id TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        verified_at INTEGER,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS verification_codes (
        user_id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS access_keys (
        key_value TEXT PRIMARY KEY,
        tier TEXT NOT NULL DEFAULT 'Standard',
        claimed_by TEXT,
        claimed_tag TEXT,
        claimed_at INTEGER,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS loader_scripts (
        platform TEXT PRIMARY KEY,
        script TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bot_settings (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS known_chats (
        chat_id TEXT PRIMARY KEY,
        title TEXT,
        chat_type TEXT,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_code TEXT NOT NULL,
        category TEXT NOT NULL,
        user_id TEXT NOT NULL,
        username TEXT,
        subject TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    const defaultLoadstring = `loadstring(game:HttpGet("${this.loaderUrl}"))()`;
    const now = Math.floor(Date.now() / 1000);
    const insScript = this.db.prepare(
      'INSERT OR IGNORE INTO loader_scripts (platform, script, updated_at) VALUES (?, ?, ?)'
    );
    insScript.run('pc', defaultLoadstring, now);
    insScript.run('mobile', defaultLoadstring, now);

    this.db
      .prepare('INSERT OR IGNORE INTO bot_settings (k, v) VALUES (?, ?)')
      .run('maintenance', JSON.stringify({ enabled: false, reason: 'Scheduled maintenance in progress.' }));
  }

  private async apiCall<T = unknown>(
    method: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs = 15000
  ): Promise<T> {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);

    const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: combinedSignal,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    if (!res.ok || !json.ok) {
      const desc = json.description || `Telegram API HTTP ${res.status}`;
      const err = new Error(desc) as Error & { statusCode?: number };
      err.statusCode = json.error_code ?? res.status;
      throw err;
    }
    return json.result as T;
  }

  private async hydrateFromDatabase(): Promise<void> {
    try {
      const snapshot = await fortressStore.getTelegramBotStateSnapshot();
      if (!snapshot || Object.keys(snapshot).length === 0) return;

      const users = Array.isArray(snapshot.tgUsers) ? snapshot.tgUsers : [];
      const insUser = this.db.prepare(
        `INSERT OR IGNORE INTO tg_users (user_id, username, display_name, chat_id, verified, verified_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const raw of users) {
        if (!raw || typeof raw !== 'object') continue;
        const u = raw as Record<string, unknown>;
        insUser.run(
          String(u.user_id || ''),
          String(u.username || ''),
          String(u.display_name || ''),
          u.chat_id ? String(u.chat_id) : null,
          Number(u.verified || 0),
          typeof u.verified_at === 'number' ? u.verified_at : null,
          Number(u.last_seen_at || Math.floor(Date.now() / 1000))
        );
      }

      const chats = Array.isArray(snapshot.knownChats) ? snapshot.knownChats : [];
      const insChat = this.db.prepare(
        `INSERT OR IGNORE INTO known_chats (chat_id, title, chat_type, last_seen_at)
         VALUES (?, ?, ?, ?)`
      );
      for (const raw of chats) {
        if (!raw || typeof raw !== 'object') continue;
        const c = raw as Record<string, unknown>;
        insChat.run(
          String(c.chat_id || ''),
          c.title ? String(c.title) : null,
          c.chat_type ? String(c.chat_type) : 'private',
          Number(c.last_seen_at || Math.floor(Date.now() / 1000))
        );
      }

      const keys = Array.isArray(snapshot.accessKeys) ? snapshot.accessKeys : [];
      const insKey = this.db.prepare(
        `INSERT OR IGNORE INTO access_keys (key_value, tier, claimed_by, claimed_tag, claimed_at, revoked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const raw of keys) {
        if (!raw || typeof raw !== 'object') continue;
        const k = raw as Record<string, unknown>;
        insKey.run(
          String(k.key_value || ''),
          String(k.tier || 'Standard'),
          k.claimed_by ? String(k.claimed_by) : null,
          k.claimed_tag ? String(k.claimed_tag) : null,
          typeof k.claimed_at === 'number' ? k.claimed_at : null,
          Number(k.revoked || 0),
          Number(k.created_at || Math.floor(Date.now() / 1000))
        );
      }

      const scripts = Array.isArray(snapshot.loaderScripts) ? snapshot.loaderScripts : [];
      const upScript = this.db.prepare(
        `INSERT INTO loader_scripts (platform, script, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(platform) DO UPDATE SET script = excluded.script, updated_at = excluded.updated_at
         WHERE excluded.updated_at > loader_scripts.updated_at`
      );
      for (const raw of scripts) {
        if (!raw || typeof raw !== 'object') continue;
        const s = raw as Record<string, unknown>;
        if (s.platform && s.script) {
          upScript.run(String(s.platform), String(s.script), Number(s.updated_at || 0));
        }
      }

      if (typeof snapshot.maintenance === 'string') {
        this.db
          .prepare('INSERT OR REPLACE INTO bot_settings (k, v) VALUES (?, ?)')
          .run('maintenance', snapshot.maintenance);
      }
    } catch (err) {
      this.onLog(
        'stderr',
        `Telegram state hydration warning: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async persistStateToDatabase(): Promise<void> {
    try {
      const tgUsers = this.db.prepare('SELECT * FROM tg_users LIMIT 500').all();
      const knownChats = this.db.prepare('SELECT * FROM known_chats LIMIT 200').all();
      const accessKeys = this.db.prepare('SELECT * FROM access_keys LIMIT 1000').all();
      const loaderScripts = this.db.prepare('SELECT * FROM loader_scripts').all();
      const maintRow = this.db
        .prepare("SELECT v FROM bot_settings WHERE k = 'maintenance' LIMIT 1")
        .get() as { v?: string } | undefined;
      await fortressStore.saveTelegramBotStateSnapshot({
        tgUsers,
        knownChats,
        accessKeys,
        loaderScripts,
        maintenance: maintRow?.v || null,
        syncedAt: new Date().toISOString(),
      });
    } catch {
      // ignore transient DB backup errors so polling continues uninterrupted
    }
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.startedAt = Math.floor(Date.now() / 1000);
    await this.hydrateFromDatabase();

    const me = await this.apiCall<TgUser>('getMe');
    await this.apiCall('setMyCommands', {
      commands: [
        { command: 'start', description: 'Open Naero interactive menu' },
        { command: 'menu', description: 'Open Naero control menu' },
        { command: 'verifycode', description: 'Submit your 6-digit verification code' },
        { command: 'help_naero', description: 'Show available Naero bot commands' },
      ],
    }).catch(() => {});

    const identity = {
      id: String(me.id),
      username: me.username || '',
      tag: me.username ? `@${me.username}` : me.first_name || this.cfg.brandName || 'Naero Telegram',
    };

    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = setInterval(() => {
      void this.persistStateToDatabase();
    }, 30_000);
    this.syncTimer.unref?.();

    this.onReady(identity);
    this.onLog('host', `Built-in Node Telegram Engine online as ${identity.tag}`);
    void this.pollLoop();
  }

  private async pollLoop(): Promise<void> {
    while (!this.stopped) {
      const controller = new AbortController();
      this.abortController = controller;
      try {
        const updates = await this.apiCall<TgUpdate[]>(
          'getUpdates',
          {
            offset: this.offset,
            timeout: 25,
            allowed_updates: ['message', 'callback_query'],
          },
          controller.signal,
          35_000
        );
        this.onHeartbeat();

        if (Array.isArray(updates)) {
          for (const upd of updates) {
            if (upd.update_id >= this.offset) {
              this.offset = upd.update_id + 1;
            }
            await this.handleUpdate(upd).catch((err) => {
              this.onLog('stderr', `Update handler error: ${err instanceof Error ? err.message : String(err)}`);
            });
          }
        }
      } catch (err) {
        if (this.stopped) break;
        const status = (err as { statusCode?: number })?.statusCode;
        const message = err instanceof Error ? err.message : String(err);
        if (controller.signal.aborted && !this.stopped) {
          continue;
        }
        if (status === 401 || status === 404) {
          this.onLog('stderr', `Telegram API auth error: ${message}`);
          this.onFatalError(message);
          break;
        }
        if (status === 409) {
          this.onLog('stderr', `Telegram polling conflict (another instance is polling this token): ${message}`);
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        this.onLog('stderr', `Telegram poll retry in 3s: ${message}`);
        await new Promise((r) => setTimeout(r, 3000));
      } finally {
        if (this.abortController === controller) {
          this.abortController = null;
        }
      }
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    void this.persistStateToDatabase().finally(() => {
      try {
        this.abortController?.abort();
      } catch {
        // ignore
      }
      this.abortController = null;
      try {
        this.db.close();
      } catch {
        // ignore
      }
    });
  }

  syncConfig(nextConfig: TelegramBotHostConfig): void {
    this.cfg = { ...nextConfig };
  }

  listKnownChats(): Array<{ chat_id: string; title: string; chat_type: string }> {
    const rows = this.db
      .prepare('SELECT chat_id, title, chat_type FROM known_chats ORDER BY last_seen_at DESC LIMIT 50')
      .all() as Array<{ chat_id: string; title: string | null; chat_type: string | null }>;
    const chats = rows.map((r) => ({
      chat_id: String(r.chat_id),
      title: String(r.title || `Chat ${r.chat_id}`),
      chat_type: String(r.chat_type || 'private'),
    }));
    if (this.channelId && !chats.some((c) => c.chat_id === this.channelId)) {
      chats.unshift({ chat_id: this.channelId, title: 'Configured Channel', chat_type: 'channel' });
    }
    return chats;
  }

  async sendMessage(input: { chatId?: string; title?: string; content: string }): Promise<{
    messageId: number;
    chatId: string;
  }> {
    const targetChat = String(input.chatId || this.channelId || '').trim();
    if (!targetChat) {
      throw new Error('Target Telegram chat or @channel ID is required.');
    }
    const title = (input.title || '').trim();
    const content = input.content.trim();
    if (!title && !content) {
      throw new Error('Message content cannot be empty.');
    }
    const html = title ? `<b>${escHtml(title)}</b>\n\n${escHtml(content)}` : escHtml(content);
    const sent = await this.apiCall<TgMessage>('sendMessage', {
      chat_id: targetChat,
      text: html,
      parse_mode: 'HTML',
    });
    return { messageId: sent.message_id, chatId: String(sent.chat.id) };
  }

  async sendUserDm(input: {
    chatId: string;
    ticketCode: string;
    subject: string;
    message: string;
    statusLabel?: string;
  }): Promise<{ dmDelivered: boolean; messageId?: number }> {
    const chatId = input.chatId.trim();
    const html = [
      `<b>💬 ${escHtml(this.cfg.brandName || 'Naero')} Staff Response · <code>${escHtml(input.ticketCode)}</code></b>`,
      '',
      escHtml(input.message.trim()),
      '',
      `<b>Request:</b> ${escHtml(input.subject)}`,
      `<b>Status:</b> ${escHtml(input.statusLabel || 'Updated')}`,
    ].join('\n');

    const sent = await this.apiCall<TgMessage>('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
    });
    return { dmDelivered: true, messageId: sent.message_id };
  }

  // ---------------- DB HELPERS ----------------
  private touchUser(user: TgUser, chat?: TgChat): void {
    const now = Math.floor(Date.now() / 1000);
    const uid = String(user.id);
    const displayName = formatDisplayName(user);
    const cid = chat ? String(chat.id) : null;

    this.db
      .prepare(
        `INSERT INTO tg_users (user_id, username, display_name, chat_id, verified, verified_at, last_seen_at)
         VALUES (?, ?, ?, ?, 0, NULL, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           username = COALESCE(excluded.username, tg_users.username),
           display_name = COALESCE(excluded.display_name, tg_users.display_name),
           chat_id = COALESCE(excluded.chat_id, tg_users.chat_id),
           last_seen_at = excluded.last_seen_at`
      )
      .run(uid, user.username || '', displayName, cid, now);

    if (chat) {
      this.db
        .prepare(
          `INSERT INTO known_chats (chat_id, title, chat_type, last_seen_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(chat_id) DO UPDATE SET
             title = COALESCE(excluded.title, known_chats.title),
             chat_type = COALESCE(excluded.chat_type, known_chats.chat_type),
             last_seen_at = excluded.last_seen_at`
        )
        .run(String(chat.id), chat.title || displayName || `Chat ${chat.id}`, chat.type || 'private', now);
    }
  }

  private isVerified(userId: number | string): boolean {
    const row = this.db
      .prepare('SELECT verified FROM tg_users WHERE user_id = ? LIMIT 1')
      .get(String(userId)) as { verified?: number } | undefined;
    return Boolean(row?.verified);
  }

  private getKeyCounts(): KeyCountRow {
    const total = (this.db.prepare('SELECT COUNT(*) AS c FROM access_keys').get() as { c: number }).c;
    const available = (
      this.db.prepare('SELECT COUNT(*) AS c FROM access_keys WHERE claimed_by IS NULL AND revoked = 0').get() as {
        c: number;
      }
    ).c;
    const claimed = (
      this.db.prepare('SELECT COUNT(*) AS c FROM access_keys WHERE claimed_by IS NOT NULL AND revoked = 0').get() as {
        c: number;
      }
    ).c;
    const revoked = (this.db.prepare('SELECT COUNT(*) AS c FROM access_keys WHERE revoked = 1').get() as { c: number }).c;
    const users = (this.db.prepare('SELECT COUNT(*) AS c FROM tg_users').get() as { c: number }).c;
    const verified = (this.db.prepare('SELECT COUNT(*) AS c FROM tg_users WHERE verified = 1').get() as { c: number }).c;
    return { total, available, claimed, revoked, users, verified };
  }

  private getUserKey(userId: number | string): { key_value: string; tier: string } | undefined {
    return this.db
      .prepare('SELECT key_value, tier FROM access_keys WHERE claimed_by = ? AND revoked = 0 LIMIT 1')
      .get(String(userId)) as { key_value: string; tier: string } | undefined;
  }

  private getMaintenance(): { enabled: boolean; reason: string } {
    const row = this.db.prepare("SELECT v FROM bot_settings WHERE k = 'maintenance'").get() as { v?: string } | undefined;
    if (!row?.v) return { enabled: false, reason: 'Scheduled maintenance in progress.' };
    try {
      const parsed = JSON.parse(row.v) as { enabled?: boolean; reason?: string };
      return {
        enabled: Boolean(parsed.enabled),
        reason: parsed.reason || 'Scheduled maintenance in progress.',
      };
    } catch {
      return { enabled: false, reason: 'Scheduled maintenance in progress.' };
    }
  }

  private setMaintenance(enabled: boolean, reason?: string): { enabled: boolean; reason: string } {
    const cur = this.getMaintenance();
    const next = {
      enabled: Boolean(enabled),
      reason: (reason || cur.reason || 'Scheduled maintenance in progress.').trim(),
    };
    this.db
      .prepare(
        "INSERT INTO bot_settings (k, v) VALUES ('maintenance', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"
      )
      .run(JSON.stringify(next));
    return next;
  }

  private getScript(platform: string): string {
    const plat = platform.toLowerCase() === 'mobile' ? 'mobile' : 'pc';
    const row = this.db
      .prepare('SELECT script FROM loader_scripts WHERE platform = ?')
      .get(plat) as { script?: string } | undefined;
    return row?.script || '';
  }

  private setScript(platform: string, script: string): void {
    const plat = platform.toLowerCase() === 'mobile' ? 'mobile' : 'pc';
    const now = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `INSERT INTO loader_scripts (platform, script, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(platform) DO UPDATE SET script = excluded.script, updated_at = excluded.updated_at`
      )
      .run(plat, script, now);
  }

  private checkVerifyCode(userId: number | string, submitted: string): { ok: boolean; feedback: string } {
    const uid = String(userId);
    const clean = submitted.trim();
    const now = Math.floor(Date.now() / 1000);
    const row = this.db
      .prepare('SELECT code, expires_at, attempts FROM verification_codes WHERE user_id = ?')
      .get(uid) as { code: string; expires_at: number; attempts: number } | undefined;

    if (!row) {
      return { ok: false, feedback: 'No active verification code found. Tap Verify Account first.' };
    }
    if (row.expires_at < now) {
      this.db.prepare('DELETE FROM verification_codes WHERE user_id = ?').run(uid);
      return { ok: false, feedback: 'Your verification code has expired. Tap Verify Account for a new code.' };
    }
    if (row.attempts >= 5) {
      return { ok: false, feedback: 'Too many failed attempts. Please request a fresh verification code.' };
    }
    if (clean !== row.code) {
      this.db.prepare('UPDATE verification_codes SET attempts = attempts + 1 WHERE user_id = ?').run(uid);
      const remaining = Math.max(0, 5 - (row.attempts + 1));
      return { ok: false, feedback: `Incorrect verification code. ${remaining} attempt(s) remaining.` };
    }
    this.db.prepare('DELETE FROM verification_codes WHERE user_id = ?').run(uid);
    this.db.prepare('UPDATE tg_users SET verified = 1, verified_at = ? WHERE user_id = ?').run(now, uid);
    return { ok: true, feedback: 'Verification complete! Full menu & key claiming are now unlocked.' };
  }

  private claimKey(userId: number | string, userTag: string): { key: string | null; status: string } {
    const uid = String(userId);
    const now = Math.floor(Date.now() / 1000);
    const runClaim = this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT key_value, revoked FROM access_keys WHERE claimed_by = ? LIMIT 1')
        .get(uid) as { key_value: string; revoked: number } | undefined;

      if (existing) {
        if (existing.revoked) {
          return { key: null, status: 'Your previous access key was revoked by staff.' };
        }
        return { key: existing.key_value, status: 'already_claimed' };
      }

      const available = this.db
        .prepare(
          'SELECT key_value FROM access_keys WHERE claimed_by IS NULL AND revoked = 0 ORDER BY created_at ASC LIMIT 1'
        )
        .get() as { key_value: string } | undefined;
      if (!available) {
        return { key: null, status: 'no_keys_remaining' };
      }

      const res = this.db
        .prepare(
          'UPDATE access_keys SET claimed_by = ?, claimed_tag = ?, claimed_at = ? WHERE key_value = ? AND claimed_by IS NULL'
        )
        .run(uid, userTag, now, available.key_value);
      if (res.changes === 0) {
        return { key: null, status: 'no_keys_remaining' };
      }
      return { key: available.key_value, status: 'claimed' };
    });

    return runClaim();
  }

  private checkRateLimit(bucketKey: string, maxHits = 3, windowSec = 60): number {
    const now = Date.now() / 1000;
    const recent = (this.verifyRateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowSec);
    if (recent.length >= maxHits) {
      this.verifyRateBuckets.set(bucketKey, recent);
      return Math.max(1, Math.ceil(windowSec - (now - recent[0])));
    }
    recent.push(now);
    this.verifyRateBuckets.set(bucketKey, recent);
    return 0;
  }

  private buildMainMenu(userId: number | string): {
    text: string;
    reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> };
  } {
    const verified = this.isVerified(userId);
    const userKey = this.getUserKey(userId);
    const ownerFlag = isOwnerUser(userId, this.ownerId);
    const maint = this.getMaintenance();

    const statusBadge = verified ? '✅ Verified' : '⏳ Unverified';
    const keyBadge = userKey ? `<code>${escHtml(maskKey(userKey.key_value))}</code>` : 'None claimed';

    const lines = [
      `<b>⚡ ${escHtml(this.cfg.brandName || 'Naero')} · Control Menu</b>`,
      '',
      escHtml(this.cfg.welcomeText),
      '',
      `<b>Account Status:</b> ${statusBadge}`,
      `<b>Your Key:</b> ${keyBadge}`,
      `<b>Key System:</b> <code>Online</code> · Pick duration for a fresh link`,
    ];
    if (maint.enabled) {
      lines.push(`\n<b>⚠️ Maintenance Mode:</b> ${escHtml(maint.reason)}`);
    }
    lines.push(`\n<i>${escHtml(this.cfg.footerText)}</i>`);

    const rows: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
    if (this.cfg.verifyEnabled !== false && !verified) {
      rows.push([{ text: '🛡️ Verify Account (6-Digit Code)', callback_data: 'menu:verify' }]);
    } else if (this.cfg.verifyEnabled !== false) {
      rows.push([{ text: '✅ Verified Member', callback_data: 'menu:verified_info' }]);
    }

    if (this.cfg.keyClaimEnabled !== false) {
      rows.push([
        { text: '🔑 Claim Key', callback_data: 'menu:claim_key' },
        { text: '📋 My Key', callback_data: 'menu:my_key' },
      ]);
    }

    if (this.cfg.loaderMenuEnabled !== false) {
      rows.push([
        { text: '💻 PC Loader', callback_data: 'menu:loader_pc' },
        { text: '📱 Mobile Loader', callback_data: 'menu:loader_mobile' },
      ]);
    }

    if (this.cfg.supportEnabled !== false) {
      rows.push([
        { text: '🎮 Request Game', callback_data: 'support:game-request' },
        { text: '🎧 Support & Tickets', callback_data: 'menu:support' },
      ]);
    }

    rows.push([
      { text: 'ℹ️ Bot Status & Info', callback_data: 'menu:info' },
      { text: '🔄 Refresh Menu', callback_data: 'menu:home' },
    ]);

    if (ownerFlag) {
      rows.push([{ text: '👑 Owner Admin Panel', callback_data: 'admin:panel' }]);
    }

    return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
  }

  private async sendOrEdit(
    chatId: number | string,
    messageId: number | undefined,
    isCallback: boolean,
    text: string,
    reply_markup?: unknown
  ): Promise<void> {
    if (isCallback && messageId) {
      try {
        await this.apiCall('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text,
          parse_mode: 'HTML',
          reply_markup,
          disable_web_page_preview: true,
        });
        return;
      } catch {
        // Fallback to reply if message is unchanged or uneditable
      }
    }
    await this.apiCall('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup,
      disable_web_page_preview: true,
    });
  }

  private async handleUpdate(upd: TgUpdate): Promise<void> {
    if (upd.callback_query) {
      await this.handleCallback(upd.callback_query);
      return;
    }
    if (upd.message?.text && upd.message.from) {
      await this.handleMessage(upd.message);
    }
  }

  private async handleCallback(query: TgCallbackQuery): Promise<void> {
    const user = query.from;
    const chat = query.message?.chat;
    const chatId = chat?.id ?? user.id;
    const msgId = query.message?.message_id;
    const data = query.data || '';
    this.touchUser(user, chat);

    const maint = this.getMaintenance();
    if (maint.enabled && !isOwnerUser(user.id, this.ownerId)) {
      await this.apiCall('answerCallbackQuery', {
        callback_query_id: query.id,
        text: `Maintenance active: ${maint.reason}`,
        show_alert: true,
      }).catch(() => {});
      return;
    }

    const backMarkup = { inline_keyboard: [[{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]] };

    if (data === 'menu:home') {
      this.conversations.delete(String(user.id));
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const menu = this.buildMainMenu(user.id);
      await this.sendOrEdit(chatId, msgId, true, menu.text, menu.reply_markup);
      return;
    }

    if (data === 'menu:verified_info') {
      await this.apiCall('answerCallbackQuery', {
        callback_query_id: query.id,
        text: 'Your Telegram account is already verified!',
        show_alert: true,
      }).catch(() => {});
      return;
    }

    if (data === 'menu:verify') {
      const wait = this.checkRateLimit(`tg_verify:${user.id}`, 3, 60);
      if (wait > 0) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: `Please wait ${wait}s before requesting another code.`,
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const code = generateSixDigitCode();
      const now = Math.floor(Date.now() / 1000);
      this.db
        .prepare(
          `INSERT INTO verification_codes (user_id, code, expires_at, attempts, created_at)
           VALUES (?, ?, ?, 0, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             code = excluded.code,
             expires_at = excluded.expires_at,
             attempts = 0,
             created_at = excluded.created_at`
        )
        .run(String(user.id), code, now + 300, now);

      this.conversations.set(String(user.id), { awaiting: 'verify_code' });
      const msg = [
        `<b>🛡️ ${escHtml(this.cfg.brandName)} · 6-Digit Verification</b>`,
        '',
        `Your one-time verification code is: <code>${code}</code>`,
        'This code expires in <b>5 minutes</b>.',
        '',
        `Reply right here with your <b>6-digit code</b> (or send <code>/verifycode ${code}</code>) to complete verification.`,
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
      return;
    }

    if (data === 'menu:claim_key') {
      if (!this.isVerified(user.id) && !isOwnerUser(user.id, this.ownerId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Complete verification first before claiming a key.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});

      const statusRes = await getBotKeyLinkStatus({ platform: 'telegram', userId: String(user.id) });
      if (statusRes.outcome === 'already_active') {
        const kb: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
        if (statusRes.url && /^https?:\/\//i.test(statusRes.url)) {
          kb.push([{ text: '🔗 Open Your Active Link', url: statusRes.url }]);
        }
        kb.push([{ text: '✅ I Finished — Claim Key', callback_data: 'menu:claim_check' }]);
        kb.push([{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]);
        const msg = [
          `<b>⏳ ${escHtml(this.cfg.brandName)} · Finish Your Link First</b>`,
          '',
          `<b>${escHtml(statusRes.message)}</b>`,
          '',
          `<b>Plan:</b> ${escHtml(statusRes.planName || 'Naero Access')}`,
          `<b>Progress:</b> <code>${statusRes.completedCheckpoints ?? 0}/${statusRes.requiredCheckpoints ?? 1}</code> checkpoints`,
          '<i>Complete it, then tap I Finished — Claim Key below.</i>',
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, { inline_keyboard: kb });
        return;
      }

      if (statusRes.outcome === 'next_checkpoint') {
        const kb: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
        if (statusRes.url && /^https?:\/\//i.test(statusRes.url)) {
          kb.push([{ text: '🔗 Open Next Checkpoint', url: statusRes.url }]);
        }
        kb.push([{ text: '✅ I Finished — Claim Key', callback_data: 'menu:claim_check' }]);
        kb.push([{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]);
        const msg = [
          `<b>🔗 ${escHtml(this.cfg.brandName)} · Next Checkpoint Ready</b>`,
          '',
          escHtml(statusRes.message),
          '',
          `<b>Plan:</b> ${escHtml(statusRes.planName || 'Naero Access')}`,
          `<b>Progress:</b> <code>${statusRes.completedCheckpoints ?? 0}/${statusRes.requiredCheckpoints ?? 1}</code> checkpoints`,
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, { inline_keyboard: kb });
        return;
      }

      if (statusRes.outcome === 'claimed' && statusRes.key) {
        const msg = [
          `<b>🔑 ${escHtml(this.cfg.brandName)} · Personal Access Key</b>`,
          '',
          escHtml(statusRes.message),
          `<code>${escHtml(statusRes.key)}</code>`,
          `<b>Plan:</b> ${escHtml(statusRes.planName || 'Naero')}`,
          '',
          '<i>Tap the key above to copy. Keep it private.</i>',
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
        return;
      }

      const { plans } = await listBotKeyPlans();
      if (plans.length === 0) {
        await this.sendOrEdit(
          chatId,
          msgId,
          true,
          `<b>🔑 ${escHtml(this.cfg.brandName)} Key Claim</b>\n\nNo duration plans are enabled on the website right now. Enable a plan in Fortress → Checkpoints.`,
          backMarkup
        );
        return;
      }

      const kb: Array<Array<{ text: string; callback_data?: string; url?: string }>> = plans.map((p) => [
        {
          text: `⏱ ${p.name} · ${p.checkpointCount} link${p.checkpointCount === 1 ? '' : 's'}`,
          callback_data: `claim_plan:${p.id}`,
        },
      ]);
      kb.push([{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]);

      const msg = [
        `<b>🔑 ${escHtml(this.cfg.brandName)} · Choose Key Duration</b>`,
        '',
        'Pick a duration below to get a <b>fresh unique link</b> just for your account:',
        '',
        '<i>You must finish your current link before requesting another one.</i>',
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, { inline_keyboard: kb });
      return;
    }

    if (data.startsWith('claim_plan:')) {
      if (!this.isVerified(user.id) && !isOwnerUser(user.id, this.ownerId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Complete verification first before requesting a key link.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const planId = data.slice('claim_plan:'.length).trim();
      const tag = user.username ? `@${user.username}` : formatDisplayName(user);
      const res = await requestBotKeyLink({
        platform: 'telegram',
        userId: String(user.id),
        userTag: tag,
        planId,
      });

      if (res.outcome === 'claimed' && res.key) {
        const msg = [
          `<b>🔑 ${escHtml(this.cfg.brandName)} · Access Key Claimed</b>`,
          '',
          escHtml(res.message),
          `<code>${escHtml(res.key)}</code>`,
          `<b>Plan:</b> ${escHtml(res.planName || 'Naero')}`,
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
        return;
      }

      const kb: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
      if (res.url && /^https?:\/\//i.test(res.url)) {
        kb.push([
          {
            text:
              res.outcome === 'already_active'
                ? '🔗 Open Your Active Link'
                : '🔗 Open Verification Link',
            url: res.url,
          },
        ]);
      }
      if (res.outcome === 'already_active' || res.outcome === 'created' || res.outcome === 'next_checkpoint') {
        kb.push([{ text: '✅ I Finished — Claim Key', callback_data: 'menu:claim_check' }]);
      }
      kb.push([{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]);

      const header =
        res.outcome === 'already_active'
          ? `⏳ ${escHtml(this.cfg.brandName)} · Finish Your Link First`
          : res.outcome === 'error'
            ? `⚠️ ${escHtml(this.cfg.brandName)} · Unable to Create Link`
            : `🔗 ${escHtml(this.cfg.brandName)} · Fresh ${escHtml(res.planName || 'Access')} Link`;

      const lines = [
        `<b>${header}</b>`,
        '',
        res.outcome === 'already_active'
          ? `<b>${escHtml(res.message)}</b>`
          : escHtml(res.message),
      ];
      if (res.planName) lines.push('', `<b>Plan:</b> ${escHtml(res.planName)}`);
      if (typeof res.requiredCheckpoints === 'number') {
        lines.push(`<b>Progress:</b> <code>${res.completedCheckpoints ?? 0}/${res.requiredCheckpoints}</code> checkpoints`);
      }
      await this.sendOrEdit(chatId, msgId, true, lines.join('\n'), { inline_keyboard: kb });
      return;
    }

    if (data === 'menu:claim_check') {
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const res = await claimBotKeyFromLink({
        platform: 'telegram',
        userId: String(user.id),
      });

      if (res.outcome === 'claimed' && res.key) {
        const msg = [
          `<b>✅ ${escHtml(this.cfg.brandName)} · Key Unlocked!</b>`,
          '',
          escHtml(res.message),
          `<code>${escHtml(res.key)}</code>`,
          `<b>Plan:</b> ${escHtml(res.planName || 'Naero')}`,
          '',
          '<i>Tap the key above to copy. Keep it private.</i>',
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
        return;
      }

      if (res.outcome === 'no_active_link') {
        await this.sendOrEdit(
          chatId,
          msgId,
          true,
          `<b>🔑 ${escHtml(this.cfg.brandName)} Key Claim</b>\n\n${escHtml(res.message)}`,
          {
            inline_keyboard: [
              [{ text: '🔑 Choose Duration', callback_data: 'menu:claim_key' }],
              [{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }],
            ],
          }
        );
        return;
      }

      const kb: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
      if (res.url && /^https?:\/\//i.test(res.url)) {
        kb.push([{ text: '🔗 Open Active Link', url: res.url }]);
      }
      kb.push([{ text: '🔄 Check Again', callback_data: 'menu:claim_check' }]);
      kb.push([{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }]);

      const msg = [
        `<b>⏳ ${escHtml(this.cfg.brandName)} · Link Not Finished Yet</b>`,
        '',
        `<b>${escHtml(res.message)}</b>`,
        '',
        `<b>Plan:</b> ${escHtml(res.planName || 'Naero Access')}`,
        `<b>Progress:</b> <code>${res.completedCheckpoints ?? 0}/${res.requiredCheckpoints ?? 1}</code> checkpoints`,
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, { inline_keyboard: kb });
      return;
    }

    if (data === 'menu:my_key') {
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const webKey = await getBotOwnerActiveKey({
        platform: 'telegram',
        userId: String(user.id),
      }).catch(() => null);
      if (webKey) {
        const msg = [
          `<b>📋 ${escHtml(this.cfg.brandName)} · Your Active Key</b>`,
          '',
          `<b>Key:</b> <code>${escHtml(webKey.key)}</code>`,
          `<b>Plan:</b> ${escHtml(webKey.tier)}`,
          '<i>Tap the code block above to copy immediately.</i>',
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
        return;
      }
      const rec = this.getUserKey(user.id);
      const msg = !rec
        ? '<b>📋 My License Key</b>\n\nYou have not claimed a key yet. Use <b>🔑 Claim Key</b> from the menu and pick a duration.'
        : [
            `<b>📋 ${escHtml(this.cfg.brandName)} · Your Active Key</b>`,
            '',
            `<b>Key:</b> <code>${escHtml(rec.key_value)}</code>`,
            `<b>Tier:</b> ${escHtml(rec.tier)}`,
            '<i>Tap the code block above to copy immediately.</i>',
          ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
      return;
    }

    if (data === 'menu:loader_pc') {
      if (!this.isVerified(user.id) && !isOwnerUser(user.id, this.ownerId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Please complete verification first to view loader scripts.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const script = this.getScript('pc');
      const msg = [
        `<b>💻 ${escHtml(this.cfg.brandName)} · PC COPY</b>`,
        '',
        `<pre><code class="language-lua">${escHtml(script)}</code></pre>`,
        '',
        '<i>Paste directly into your PC Roblox executor.</i>',
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, {
        inline_keyboard: [
          [{ text: '📱 Switch to Mobile Loader', callback_data: 'menu:loader_mobile' }],
          [{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }],
        ],
      });
      return;
    }

    if (data === 'menu:loader_mobile') {
      if (!this.isVerified(user.id) && !isOwnerUser(user.id, this.ownerId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Please complete verification first to view loader scripts.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const script = this.getScript('mobile');
      const msg = [
        `<b>📱 ${escHtml(this.cfg.brandName)} · MOBILE COPY</b>`,
        '',
        `<code>${escHtml(script)}</code>`,
        '',
        '<i>Tap once to copy on Android / iOS and paste into your mobile executor.</i>',
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, {
        inline_keyboard: [
          [{ text: '💻 Switch to PC Loader', callback_data: 'menu:loader_pc' }],
          [{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }],
        ],
      });
      return;
    }

    if (data === 'menu:support') {
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const msg = [
        `<b>🎧 ${escHtml(this.cfg.brandName)} · Support &amp; Requests</b>`,
        '',
        'Select a ticket category below. Every submission goes directly to the <b>Website Support Inbox</b>, and staff replies arrive right back here in Telegram.',
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, {
        inline_keyboard: [
          [
            { text: '🎮 Request a Game', callback_data: 'support:game-request' },
            { text: '🛠️ Script Support', callback_data: 'support:script-support' },
          ],
          [
            { text: '🎧 General Support', callback_data: 'support:support' },
            { text: '❓ Key Help', callback_data: 'support:key-help' },
          ],
          [{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }],
        ],
      });
      return;
    }

    if (data.startsWith('support:')) {
      const cat = data.slice('support:'.length) as DiscordRequestCategory;
      const meta = SUPPORT_CATEGORIES[cat];
      if (!meta) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Unknown ticket category.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      this.conversations.set(String(user.id), {
        awaiting: 'ticket_subject',
        draft: { category: cat, label: meta.label },
      });
      const msg = [
        `<b>${escHtml(meta.label)}</b>`,
        '',
        `Step 1/2: <b>${escHtml(meta.prompt)}</b>`,
        'Reply with a short subject title (e.g. game name or executor issue).',
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, {
        inline_keyboard: [[{ text: '✖️ Cancel', callback_data: 'menu:home' }]],
      });
      return;
    }

    if (data === 'menu:info') {
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
      const counts = this.getKeyCounts();
      const msg = [
        `<b>ℹ️ ${escHtml(this.cfg.brandName)} · Live System Info</b>`,
        '',
        '<b>Status:</b> 🟢 Always Online (Built-in Engine)',
        `<b>Registered Users:</b> <code>${counts.users}</code> (${counts.verified} verified)`,
        `<b>Keys:</b> <code>${counts.available}</code> available / <code>${counts.total}</code> total`,
        `<b>Loader Endpoint:</b> <code>${escHtml(this.loaderUrl)}</code>`,
      ].join('\n');
      await this.sendOrEdit(chatId, msgId, true, msg, backMarkup);
      return;
    }

    if (data.startsWith('admin:')) {
      if (!isOwnerUser(user.id, this.ownerId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Owner-only panel.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      await this.apiCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});

      if (data === 'admin:panel') {
        const counts = this.getKeyCounts();
        const maintState = this.getMaintenance();
        const msg = [
          `<b>👑 ${escHtml(this.cfg.brandName)} · Owner Admin Panel</b>`,
          '',
          `<b>Keys:</b> <code>${counts.available}</code> available · <code>${counts.claimed}</code> claimed · <code>${counts.revoked}</code> revoked`,
          `<b>Maintenance:</b> ${maintState.enabled ? '🔴 ENABLED' : '🟢 OFF'}`,
          '',
          'Use the quick actions below or slash commands (<code>/keygen</code>, <code>/setscript</code>, <code>/announce</code>, <code>/backup</code>):',
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, {
          inline_keyboard: [
            [
              { text: '⚡ Generate 5 Keys', callback_data: 'admin:gen5' },
              { text: '📊 Key Stats', callback_data: 'admin:stats' },
            ],
            [
              {
                text: `🔧 Maintenance: ${maintState.enabled ? 'Turn OFF' : 'Turn ON'}`,
                callback_data: 'admin:toggle_maint',
              },
            ],
            [{ text: '⬅️ Back to Menu', callback_data: 'menu:home' }],
          ],
        });
        return;
      }

      if (data === 'admin:gen5') {
        const generated = Array.from({ length: 5 }, () => generateAccessKey('NR'));
        const now = Math.floor(Date.now() / 1000);
        const ins = this.db.prepare('INSERT OR IGNORE INTO access_keys (key_value, tier, created_at) VALUES (?, ?, ?)');
        for (const k of generated) ins.run(k, 'Standard', now);
        const lines = generated.map((k) => `<code>${escHtml(k)}</code>`).join('\n');
        await this.sendOrEdit(chatId, msgId, true, `<b>⚡ Generated 5 New Access Keys</b>\n\n${lines}`, {
          inline_keyboard: [[{ text: '⬅️ Owner Panel', callback_data: 'admin:panel' }]],
        });
        return;
      }

      if (data === 'admin:stats') {
        const counts = this.getKeyCounts();
        const msg = [
          '<b>📊 Inventory Summary</b>',
          '',
          `Total: <b>${counts.total}</b>`,
          `Available: <b>${counts.available}</b>`,
          `Claimed: <b>${counts.claimed}</b>`,
          `Revoked: <b>${counts.revoked}</b>`,
          `Telegram Users: <b>${counts.users}</b> (${counts.verified} verified)`,
        ].join('\n');
        await this.sendOrEdit(chatId, msgId, true, msg, {
          inline_keyboard: [[{ text: '⬅️ Owner Panel', callback_data: 'admin:panel' }]],
        });
        return;
      }

      if (data === 'admin:toggle_maint') {
        const cur = this.getMaintenance();
        this.setMaintenance(!cur.enabled);
        await this.handleCallback({ ...query, data: 'admin:panel' });
      }
    }
  }

  private async handleMessage(msg: TgMessage): Promise<void> {
    const user = msg.from!;
    const chat = msg.chat;
    const rawText = (msg.text || '').trim();
    if (!rawText) return;
    this.touchUser(user, chat);

    if (rawText.startsWith('/')) {
      const [rawCmd, ...args] = rawText.split(/\s+/);
      const cmd = rawCmd.split('@')[0].toLowerCase();
      await this.handleCommand(cmd, args, msg);
      return;
    }

    const convo = this.conversations.get(String(user.id));
    if (!convo) return;
    const backMarkup = { inline_keyboard: [[{ text: '⬅️ Open Menu', callback_data: 'menu:home' }]] };

    if (convo.awaiting === 'verify_code') {
      const res = this.checkVerifyCode(user.id, rawText);
      if (res.ok) this.conversations.delete(String(user.id));
      await this.apiCall('sendMessage', {
        chat_id: chat.id,
        text: `<b>${res.ok ? '✅' : '❌'} ${escHtml(res.feedback)}</b>`,
        parse_mode: 'HTML',
        reply_markup: backMarkup,
      });
      return;
    }

    if (convo.awaiting === 'ticket_subject') {
      if (rawText.length < 3) {
        await this.apiCall('sendMessage', {
          chat_id: chat.id,
          text: 'Please enter a subject with at least 3 characters.',
        });
        return;
      }
      const draft = convo.draft ?? { category: 'support' as DiscordRequestCategory, label: '🎧 General Support' };
      draft.subject = rawText.slice(0, 140);
      this.conversations.set(String(user.id), { awaiting: 'ticket_details', draft });
      await this.apiCall('sendMessage', {
        chat_id: chat.id,
        text: `<b>${escHtml(draft.label)}</b>\n\nStep 2/2: Please describe the full details for <b>${escHtml(draft.subject)}</b>.`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (convo.awaiting === 'ticket_details') {
      if (rawText.length < 6) {
        await this.apiCall('sendMessage', {
          chat_id: chat.id,
          text: 'Please provide a bit more detail (at least 6 characters).',
        });
        return;
      }
      this.conversations.delete(String(user.id));
      const draft = convo.draft ?? {
        category: 'support' as DiscordRequestCategory,
        label: '🎧 General Support',
        subject: 'Telegram Request',
      };
      const tgTag = user.username ? `@${user.username}` : formatDisplayName(user);
      const displayUser = formatDisplayName(user);

      const created = await fortressStore.createDiscordRequest({
        category: draft.category,
        discordUserId: String(chat.id),
        discordUsername: displayUser,
        discordTag: `${tgTag} (TG)`,
        discordAvatarUrl: null,
        guildId: 'telegram',
        channelId: String(chat.id),
        channelName: 'Telegram Bot',
        subject: draft.subject || 'Telegram Request',
        details: rawText.slice(0, 1800),
        extraMeta: {
          platform: 'telegram',
          telegramUserId: String(user.id),
          telegramChatId: String(chat.id),
        },
      });
      if (created.messages[0]) {
        created.messages[0].deliveredVia = 'telegram_bot';
      }

      const now = Math.floor(Date.now() / 1000);
      this.db
        .prepare(
          'INSERT INTO support_tickets (ticket_code, category, user_id, username, subject, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          created.ticketCode,
          draft.category,
          String(user.id),
          tgTag,
          draft.subject || 'Telegram Request',
          rawText.slice(0, 1800),
          now
        );

      this.onLog('host', `Received Telegram ticket ${created.ticketCode} (${draft.category}) from ${displayUser}.`);

      await this.apiCall('sendMessage', {
        chat_id: chat.id,
        text: [
          `<b>✅ Ticket Submitted · <code>${escHtml(created.ticketCode)}</code></b>`,
          '',
          `<b>Category:</b> ${escHtml(draft.label)}`,
          `<b>Subject:</b> ${escHtml(draft.subject || 'Telegram Request')}`,
          '',
          'Your request is now live inside the <b>Naero Website Support Inbox</b>. When staff reply, their response will arrive directly here.',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: backMarkup,
      });
    }
  }

  private async requireOwnerMessage(msg: TgMessage): Promise<boolean> {
    const uid = msg.from?.id;
    if (!this.ownerId) {
      await this.apiCall('sendMessage', {
        chat_id: msg.chat.id,
        text: '<b>⛔ Owner Not Bound</b>\nAdd <code>OWNER_ID=your_numeric_telegram_id</code> in the Dashboard Telegram Raw .env vault to enable owner commands.',
        parse_mode: 'HTML',
      });
      return false;
    }
    if (!isOwnerUser(uid, this.ownerId)) {
      await this.apiCall('sendMessage', {
        chat_id: msg.chat.id,
        text: '<b>⛔ Owner Only</b>\nThis command is restricted to the configured <code>OWNER_ID</code>.',
        parse_mode: 'HTML',
      });
      return false;
    }
    return true;
  }

  private async handleCommand(cmd: string, args: string[], msg: TgMessage): Promise<void> {
    const user = msg.from!;
    const chatId = msg.chat.id;

    if (cmd === '/start' || cmd === '/menu') {
      this.conversations.delete(String(user.id));
      const menu = this.buildMainMenu(user.id);
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: menu.text,
        parse_mode: 'HTML',
        reply_markup: menu.reply_markup,
        disable_web_page_preview: true,
      });
      return;
    }

    if (cmd === '/verifycode') {
      const code = args.join(' ').trim();
      if (!code) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/verifycode 123456</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const res = this.checkVerifyCode(user.id, code);
      this.conversations.delete(String(user.id));
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>${res.ok ? '✅' : '❌'} ${escHtml(res.feedback)}</b>`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/help_naero' || cmd === '/help') {
      const ownerFlag = isOwnerUser(user.id, this.ownerId);
      const lines = [
        `<b>⚡ ${escHtml(this.cfg.brandName)} Commands</b>`,
        '• <code>/start</code> or <code>/menu</code> — Open interactive menu',
        '• <code>/verifycode &lt;code&gt;</code> — Submit 6-digit verification code',
      ];
      if (ownerFlag) {
        lines.push(
          '',
          '<b>👑 Owner Commands</b>',
          '• <code>/keygen [amount] [tier]</code>',
          '• <code>/keylist [all|available|claimed]</code>',
          '• <code>/keycount</code> · <code>/keyinfo &lt;key&gt;</code>',
          '• <code>/keyrevoke &lt;user_id&gt;</code> · <code>/keydelete &lt;key&gt;</code>',
          '• <code>/setscript pc|mobile &lt;script&gt;</code> · <code>/getscript pc|mobile</code>',
          '• <code>/announce &lt;msg&gt;</code> · <code>/maintenance on|off [reason]</code>',
          '• <code>/botinfo</code> · <code>/backup</code>'
        );
      }
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/keygen') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const amtRaw = Number(args[0]);
      const amount = Number.isFinite(amtRaw) ? Math.min(50, Math.max(1, Math.round(amtRaw))) : 5;
      const tier = args[1] || 'Standard';
      const keys = Array.from({ length: amount }, () => generateAccessKey('NR'));
      const now = Math.floor(Date.now() / 1000);
      const ins = this.db.prepare('INSERT OR IGNORE INTO access_keys (key_value, tier, created_at) VALUES (?, ?, ?)');
      for (const k of keys) ins.run(k, tier, now);
      const lines = keys.map((k) => `<code>${escHtml(k)}</code>`).join('\n');
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>🔑 Generated ${keys.length} ${escHtml(tier)} Keys</b>\n\n${lines}`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/keylist') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const flt = (args[0] || 'all').toLowerCase();
      const sql =
        flt === 'available'
          ? 'SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys WHERE claimed_by IS NULL AND revoked = 0 ORDER BY created_at DESC LIMIT 25'
          : flt === 'claimed'
            ? 'SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys WHERE claimed_by IS NOT NULL ORDER BY claimed_at DESC LIMIT 25'
            : 'SELECT key_value, claimed_by, claimed_tag, revoked FROM access_keys ORDER BY created_at DESC LIMIT 25';
      const rows = this.db.prepare(sql).all() as Array<{
        key_value: string;
        claimed_by: string | null;
        claimed_tag: string | null;
        revoked: number;
      }>;
      if (rows.length === 0) {
        await this.apiCall('sendMessage', { chat_id: chatId, text: 'No keys match that filter.' });
        return;
      }
      const lines = rows.map((r) => {
        const state = r.revoked ? 'REVOKED' : r.claimed_by ? `Claimed (${r.claimed_tag || r.claimed_by})` : 'Available';
        return `• <code>${escHtml(r.key_value)}</code> — ${escHtml(state)}`;
      });
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>📋 Key Inventory (${escHtml(flt)})</b>\n\n${lines.join('\n')}`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/keycount') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const c = this.getKeyCounts();
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>📊 Key Inventory</b>\nTotal: <b>${c.total}</b>\nAvailable: <b>${c.available}</b>\nClaimed: <b>${c.claimed}</b>\nRevoked: <b>${c.revoked}</b>`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/keyinfo') {
      if (!(await this.requireOwnerMessage(msg))) return;
      if (!args[0]) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/keyinfo NR-XXXX-XXXX-XXXX</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const info = this.db
        .prepare('SELECT key_value, tier, claimed_by, claimed_tag, revoked FROM access_keys WHERE key_value = ? LIMIT 1')
        .get(args[0].trim()) as
        | { key_value: string; tier: string; claimed_by: string | null; claimed_tag: string | null; revoked: number }
        | undefined;
      if (!info) {
        await this.apiCall('sendMessage', { chat_id: chatId, text: 'Key not found.' });
        return;
      }
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>🔎 Key Info</b>\nKey: <code>${escHtml(info.key_value)}</code>\nTier: ${escHtml(info.tier)}\nClaimed By: ${escHtml(info.claimed_tag || info.claimed_by || 'Unclaimed')}\nRevoked: ${info.revoked ? 'Yes' : 'No'}`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/keydelete') {
      if (!(await this.requireOwnerMessage(msg))) return;
      if (!args[0]) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/keydelete NR-XXXX-XXXX-XXXX</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const res = this.db.prepare('DELETE FROM access_keys WHERE key_value = ?').run(args[0].trim());
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: res.changes > 0 ? '✅ Key deleted.' : 'Key not found.',
      });
      return;
    }

    if (cmd === '/keyrevoke') {
      if (!(await this.requireOwnerMessage(msg))) return;
      if (!args[0]) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/keyrevoke &lt;telegram_user_id&gt;</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const res = this.db.prepare('UPDATE access_keys SET revoked = 1 WHERE claimed_by = ?').run(args[0].trim());
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `✅ Revoked <b>${res.changes}</b> key(s) for user <code>${escHtml(args[0])}</code>.`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/setscript') {
      if (!(await this.requireOwnerMessage(msg))) return;
      if (args.length < 2) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/setscript pc|mobile &lt;script&gt;</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const plat = args[0].toLowerCase();
      if (plat !== 'pc' && plat !== 'mobile') {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Platform must be <code>pc</code> or <code>mobile</code>.',
          parse_mode: 'HTML',
        });
        return;
      }
      this.setScript(plat, args.slice(1).join(' ').trim());
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `✅ Updated <b>${plat.toUpperCase()}</b> loader script.`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/getscript') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const plat = (args[0] || 'pc').toLowerCase();
      const script = this.getScript(plat);
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `<b>📦 ${escHtml(plat.toUpperCase())} Script</b>\n<pre><code>${escHtml(script)}</code></pre>`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/announce') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const body = args.join(' ').trim();
      if (!body) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: 'Usage: <code>/announce &lt;message&gt;</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const text = `<b>📢 ${escHtml(this.cfg.brandName)} Announcement</b>\n\n${escHtml(body)}`;
      let sent = 0;
      if (this.channelId) {
        try {
          await this.apiCall('sendMessage', { chat_id: this.channelId, text, parse_mode: 'HTML' });
          sent += 1;
        } catch {
          // ignore
        }
      } else {
        for (const c of this.listKnownChats()) {
          try {
            await this.apiCall('sendMessage', { chat_id: c.chat_id, text, parse_mode: 'HTML' });
            sent += 1;
          } catch {
            // ignore
          }
        }
      }
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `✅ Delivered announcement to <b>${sent}</b> chat(s).`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/maintenance') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const stateArg = (args[0] || 'toggle').toLowerCase();
      const cur = this.getMaintenance();
      const enabled =
        stateArg === 'toggle' ? !cur.enabled : stateArg === 'on' || stateArg === 'true' || stateArg === '1';
      const reason = args.length > 1 ? args.slice(1).join(' ').trim() : undefined;
      const res = this.setMaintenance(enabled, reason);
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: `🔧 Maintenance Mode: <b>${res.enabled ? 'ENABLED' : 'DISABLED'}</b>\nReason: ${escHtml(res.reason)}`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/botinfo') {
      if (!(await this.requireOwnerMessage(msg))) return;
      const c = this.getKeyCounts();
      const uptime = Math.max(0, Math.floor(Date.now() / 1000) - this.startedAt);
      await this.apiCall('sendMessage', {
        chat_id: chatId,
        text: [
          `<b>🤖 ${escHtml(this.cfg.brandName)} Telegram Bot Info</b>`,
          'Engine: <code>Built-in Node Telegram Engine</code>',
          `Uptime: <code>${uptime}s</code>`,
          `Owner ID: <code>${escHtml(this.ownerId || 'Not bound')}</code>`,
          `Users: <b>${c.users}</b> (${c.verified} verified)`,
          `Keys: <b>${c.available}</b> free / <b>${c.total}</b> total`,
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/backup') {
      if (!(await this.requireOwnerMessage(msg))) return;
      try {
        this.db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // non-fatal if busy
      }
      const jsonPath = this.dbPath.replace(/\.db$/i, '.json');
      const targetPath = fs.existsSync(this.dbPath)
        ? this.dbPath
        : fs.existsSync(jsonPath)
          ? jsonPath
          : null;
      if (!targetPath) {
        await this.apiCall('sendMessage', {
          chat_id: chatId,
          text: '⚠️ Backup file not found on disk yet.',
        });
        return;
      }
      const buf = fs.readFileSync(targetPath);
      const isJson = targetPath.endsWith('.json');
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('caption', '🛡️ Naero Telegram Database Backup');
      form.append(
        'document',
        new Blob([buf], { type: isJson ? 'application/json' : 'application/x-sqlite3' }),
        isJson ? 'naero_telegram_backup.json' : 'naero_telegram_backup.db'
      );
      await fetch(`https://api.telegram.org/bot${this.token}/sendDocument`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(20_000),
      });
    }
  }
}
