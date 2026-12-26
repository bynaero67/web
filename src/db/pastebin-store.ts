import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensurePostgresSchema, getPool, isPostgresActive } from './index.ts';
import {
  type PasteAuthorDto,
  type PasteDto,
  type PasteLanguageId,
  type PasteLibraryStatsDto,
  type PasteSummaryDto,
  type PasteVisibility,
  type PopularLanguageDto,
  isValidPasteLanguage,
  isValidPasteVisibility,
} from '../lib/pastebin.ts';

interface StoredPasteRecord {
  id: string;
  userId: string;
  authorUsername: string;
  authorAvatarUrl: string | null;
  title: string;
  content: string;
  language: PasteLanguageId;
  visibility: PasteVisibility;
  rawSlug: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  views: number;
  copyCount: number;
}

interface StoredPasteReport {
  id: string;
  pasteId: string;
  reporterUserId: string | null;
  reason: string;
  details: string | null;
  createdAt: string;
}

interface LocalPasteFile {
  pastes: StoredPasteRecord[];
  reports: StoredPasteReport[];
}

const SLUG_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOCAL_DATA_DIR = path.resolve(process.cwd(), 'data');
const LOCAL_DATA_FILE = path.resolve(LOCAL_DATA_DIR, 'pastes.json');

function generateRawSlug(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  }
  return out;
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function isExpiredIso(expiresAt: string | null, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts <= nowMs;
}

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function extractDiscordAvatar(discordProfile: unknown): string | null {
  if (!discordProfile || typeof discordProfile !== 'object') return null;
  const obj = discordProfile as Record<string, unknown>;
  return sanitizeAvatarUrl(obj.avatarUrl ?? obj.avatar_url);
}

function computeLineCount(content: string): number {
  if (!content) return 1;
  return content.split(/\r\n|\r|\n/).length;
}

function buildPreview(content: string): string {
  return content.split(/\r\n|\r|\n/).slice(0, 3).join('\n').slice(0, 220);
}

function toAuthorDto(userId: string, username: string | null, avatarUrl: string | null): PasteAuthorDto {
  return {
    id: userId,
    username: username || 'Unknown',
    avatarUrl: sanitizeAvatarUrl(avatarUrl),
  };
}

function rowToSummary(
  row: {
    id: string;
    user_id: string;
    title: string;
    content: string;
    language: string;
    visibility: string;
    raw_slug: string;
    created_at: Date | string;
    updated_at: Date | string;
    expires_at: Date | string | null;
    views: number;
    copy_count: number;
    author_username?: string | null;
    author_discord_profile?: unknown;
  },
  viewerUserId?: string | null
): PasteSummaryDto {
  const language: PasteLanguageId = isValidPasteLanguage(row.language) ? row.language : 'plaintext';
  const visibility: PasteVisibility = isValidPasteVisibility(row.visibility)
    ? row.visibility
    : 'private';
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    language,
    visibility,
    rawSlug: row.raw_slug,
    sizeBytes: Buffer.byteLength(row.content, 'utf8'),
    lineCount: computeLineCount(row.content),
    views: Number(row.views || 0),
    copyCount: Number(row.copy_count || 0),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    author: toAuthorDto(
      row.user_id,
      row.author_username ?? null,
      extractDiscordAvatar(row.author_discord_profile)
    ),
    isOwner: Boolean(viewerUserId && viewerUserId === row.user_id),
    preview: buildPreview(row.content),
  };
}

function recordToSummary(rec: StoredPasteRecord, viewerUserId?: string | null): PasteSummaryDto {
  return {
    id: rec.id,
    userId: rec.userId,
    title: rec.title,
    language: rec.language,
    visibility: rec.visibility,
    rawSlug: rec.rawSlug,
    sizeBytes: Buffer.byteLength(rec.content, 'utf8'),
    lineCount: computeLineCount(rec.content),
    views: rec.views,
    copyCount: rec.copyCount,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    expiresAt: rec.expiresAt,
    author: toAuthorDto(rec.userId, rec.authorUsername, rec.authorAvatarUrl),
    isOwner: Boolean(viewerUserId && viewerUserId === rec.userId),
    preview: buildPreview(rec.content),
  };
}

function readLocalFile(): LocalPasteFile {
  try {
    if (!LOCAL_DATA_FILE.startsWith(LOCAL_DATA_DIR + path.sep)) {
      return { pastes: [], reports: [] };
    }
    if (!fs.existsSync(LOCAL_DATA_FILE)) {
      return { pastes: [], reports: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf8')) as Partial<LocalPasteFile>;
    return {
      pastes: Array.isArray(parsed.pastes) ? parsed.pastes : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    };
  } catch {
    return { pastes: [], reports: [] };
  }
}

function writeLocalFile(data: LocalPasteFile): void {
  if (!LOCAL_DATA_FILE.startsWith(LOCAL_DATA_DIR + path.sep)) {
    throw new Error('Invalid local paste storage path.');
  }
  fs.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
  const tmpPath = `${LOCAL_DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, LOCAL_DATA_FILE);
}

async function getActivePgPool() {
  if (!isPostgresActive()) return null;
  const activePool = getPool();
  if (!activePool) return null;
  await ensurePostgresSchema();
  return activePool;
}

export interface CreatePasteInput {
  userId: string;
  authorUsername: string;
  authorAvatarUrl: string | null;
  title: string;
  content: string;
  language: PasteLanguageId;
  visibility: PasteVisibility;
  expiresAt: string | null;
}

export interface UpdatePasteInput {
  title?: string;
  content?: string;
  language?: PasteLanguageId;
  visibility?: PasteVisibility;
  expiresAt?: string | null;
}

export interface ListUserPastesOptions {
  userId: string;
  query?: string;
  visibility?: PasteVisibility | 'all';
  sort?: 'newest' | 'oldest' | 'az' | 'updated';
}

export interface ListPublicPastesOptions {
  query?: string;
  language?: PasteLanguageId | 'all';
  sort?: 'trending' | 'recent' | 'views';
  limit?: number;
}

export const pastebinStore = {
  async createPaste(input: CreatePasteInput): Promise<PasteDto> {
    const id = generateId('pst');
    const nowIso = new Date().toISOString();
    const pgPool = await getActivePgPool();

    if (pgPool) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const rawSlug = generateRawSlug(8);
        try {
          const { rows } = await pgPool.query(
            `INSERT INTO pastes (
               id, user_id, title, content, language, visibility, raw_slug, created_at, updated_at, expires_at, views, copy_count
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, 0, 0)
             RETURNING id, user_id, title, content, language, visibility, raw_slug, created_at, updated_at, expires_at, views, copy_count`,
            [
              id,
              input.userId,
              input.title,
              input.content,
              input.language,
              input.visibility,
              rawSlug,
              nowIso,
              input.expiresAt,
            ]
          );
          const row = rows[0];
          const summary = rowToSummary(
            {
              ...row,
              author_username: input.authorUsername,
              author_discord_profile: input.authorAvatarUrl
                ? { avatarUrl: input.authorAvatarUrl }
                : null,
            },
            input.userId
          );
          return { ...summary, content: row.content };
        } catch (err) {
          const pgCode = (err as { code?: string })?.code;
          if (pgCode === '23505' && attempt < 5) continue;
          throw err;
        }
      }
      throw new Error('Could not generate a unique paste URL.');
    }

    const store = readLocalFile();
    let rawSlug = generateRawSlug(8);
    let guard = 0;
    while (store.pastes.some((p) => p.rawSlug === rawSlug) && guard < 12) {
      rawSlug = generateRawSlug(8);
      guard += 1;
    }

    const rec: StoredPasteRecord = {
      id,
      userId: input.userId,
      authorUsername: input.authorUsername,
      authorAvatarUrl: sanitizeAvatarUrl(input.authorAvatarUrl),
      title: input.title,
      content: input.content,
      language: input.language,
      visibility: input.visibility,
      rawSlug,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt: input.expiresAt,
      views: 0,
      copyCount: 0,
    };
    store.pastes.unshift(rec);
    writeLocalFile(store);
    return { ...recordToSummary(rec, input.userId), content: rec.content };
  },

  async listUserPastes(
    opts: ListUserPastesOptions
  ): Promise<{ pastes: PasteSummaryDto[]; stats: PasteLibraryStatsDto }> {
    const q = (opts.query || '').trim().toLowerCase();
    const vis = opts.visibility && opts.visibility !== 'all' ? opts.visibility : null;
    const sort = opts.sort || 'newest';
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const statsRes = await pgPool.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE visibility = 'public')::int AS public_count,
           COUNT(*) FILTER (WHERE visibility = 'unlisted')::int AS unlisted_count,
           COUNT(*) FILTER (WHERE visibility = 'private')::int AS private_count
         FROM pastes
         WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > NOW())`,
        [opts.userId]
      );
      const s = statsRes.rows[0] || {};
      const stats: PasteLibraryStatsDto = {
        total: Number(s.total || 0),
        publicCount: Number(s.public_count || 0),
        unlistedCount: Number(s.unlisted_count || 0),
        privateCount: Number(s.private_count || 0),
      };

      const where: string[] = ['p.user_id = $1', '(p.expires_at IS NULL OR p.expires_at > NOW())'];
      const params: unknown[] = [opts.userId];
      if (vis) {
        params.push(vis);
        where.push(`p.visibility = $${params.length}`);
      }
      if (q) {
        params.push(`%${q}%`);
        where.push(
          `(LOWER(p.title) LIKE $${params.length} OR LOWER(p.language) LIKE $${params.length} OR LOWER(p.content) LIKE $${params.length})`
        );
      }
      const orderSql =
        sort === 'oldest'
          ? 'p.created_at ASC'
          : sort === 'az'
            ? 'LOWER(p.title) ASC'
            : sort === 'updated'
              ? 'p.updated_at DESC'
              : 'p.created_at DESC';

      const { rows } = await pgPool.query(
        `SELECT p.id, p.user_id, p.title, p.content, p.language, p.visibility, p.raw_slug,
                p.created_at, p.updated_at, p.expires_at, p.views, p.copy_count,
                u.display_username AS author_username, u.discord_profile AS author_discord_profile
         FROM pastes p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderSql}
         LIMIT 250`,
        params
      );

      return {
        pastes: rows.map((row) => rowToSummary(row, opts.userId)),
        stats,
      };
    }

    const store = readLocalFile();
    const nowMs = Date.now();
    const ownedActive = store.pastes.filter(
      (p) => p.userId === opts.userId && !isExpiredIso(p.expiresAt, nowMs)
    );
    const stats: PasteLibraryStatsDto = {
      total: ownedActive.length,
      publicCount: ownedActive.filter((p) => p.visibility === 'public').length,
      unlistedCount: ownedActive.filter((p) => p.visibility === 'unlisted').length,
      privateCount: ownedActive.filter((p) => p.visibility === 'private').length,
    };

    let filtered = ownedActive;
    if (vis) {
      filtered = filtered.filter((p) => p.visibility === vis);
    }
    if (q) {
      filtered = filtered.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.language.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q)
      );
    }

    filtered = [...filtered].sort((a, b) => {
      if (sort === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sort === 'az') return a.title.toLowerCase().localeCompare(b.title.toLowerCase());
      if (sort === 'updated') return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return {
      pastes: filtered.slice(0, 250).map((rec) => recordToSummary(rec, opts.userId)),
      stats,
    };
  },

  async listPublicPastes(opts: ListPublicPastesOptions): Promise<{
    pastes: PasteSummaryDto[];
    popularLanguages: PopularLanguageDto[];
    total: number;
  }> {
    const q = (opts.query || '').trim().toLowerCase();
    const lang = opts.language && opts.language !== 'all' ? opts.language : null;
    const sort = opts.sort || 'recent';
    const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const langStatsRes = await pgPool.query(
        `SELECT language, COUNT(*)::int AS cnt
         FROM pastes
         WHERE visibility = 'public' AND (expires_at IS NULL OR expires_at > NOW())
         GROUP BY language
         ORDER BY cnt DESC, language ASC
         LIMIT 10`
      );
      const popularLanguages: PopularLanguageDto[] = langStatsRes.rows
        .filter((r) => isValidPasteLanguage(r.language))
        .map((r) => ({ language: r.language as PasteLanguageId, count: Number(r.cnt || 0) }));

      const where: string[] = [
        "p.visibility = 'public'",
        '(p.expires_at IS NULL OR p.expires_at > NOW())',
      ];
      const params: unknown[] = [];
      if (lang) {
        params.push(lang);
        where.push(`p.language = $${params.length}`);
      }
      if (q) {
        params.push(`%${q}%`);
        where.push(
          `(LOWER(p.title) LIKE $${params.length} OR LOWER(p.language) LIKE $${params.length} OR LOWER(COALESCE(u.display_username, '')) LIKE $${params.length})`
        );
      }

      const countRes = await pgPool.query(
        `SELECT COUNT(*)::int AS total
         FROM pastes p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE ${where.join(' AND ')}`,
        params
      );
      const total = Number(countRes.rows[0]?.total || 0);

      const orderSql =
        sort === 'views'
          ? 'p.views DESC, p.created_at DESC'
          : sort === 'trending'
            ? '(p.views + p.copy_count * 2) DESC, p.created_at DESC'
            : 'p.created_at DESC';

      params.push(limit);
      const { rows } = await pgPool.query(
        `SELECT p.id, p.user_id, p.title, p.content, p.language, p.visibility, p.raw_slug,
                p.created_at, p.updated_at, p.expires_at, p.views, p.copy_count,
                u.display_username AS author_username, u.discord_profile AS author_discord_profile
         FROM pastes p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderSql}
         LIMIT $${params.length}`,
        params
      );

      return {
        pastes: rows.map((row) => rowToSummary(row, null)),
        popularLanguages,
        total,
      };
    }

    const store = readLocalFile();
    const nowMs = Date.now();
    const publicActive = store.pastes.filter(
      (p) => p.visibility === 'public' && !isExpiredIso(p.expiresAt, nowMs)
    );

    const langCounts = new Map<PasteLanguageId, number>();
    for (const p of publicActive) {
      langCounts.set(p.language, (langCounts.get(p.language) ?? 0) + 1);
    }
    const popularLanguages: PopularLanguageDto[] = [...langCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([language, count]) => ({ language, count }));

    let filtered = publicActive;
    if (lang) {
      filtered = filtered.filter((p) => p.language === lang);
    }
    if (q) {
      filtered = filtered.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.language.toLowerCase().includes(q) ||
          p.authorUsername.toLowerCase().includes(q)
      );
    }

    const total = filtered.length;
    filtered = [...filtered].sort((a, b) => {
      if (sort === 'views') {
        return b.views - a.views || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === 'trending') {
        const scoreA = a.views + a.copyCount * 2;
        const scoreB = b.views + b.copyCount * 2;
        return scoreB - scoreA || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return {
      pastes: filtered.slice(0, limit).map((rec) => recordToSummary(rec, null)),
      popularLanguages,
      total,
    };
  },

  async findPasteByIdOrSlug(
    identifier: string,
    viewerUserId?: string | null
  ): Promise<{ paste: PasteDto; expired: boolean } | null> {
    const clean = identifier.trim();
    if (!clean) return null;
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const { rows } = await pgPool.query(
        `SELECT p.id, p.user_id, p.title, p.content, p.language, p.visibility, p.raw_slug,
                p.created_at, p.updated_at, p.expires_at, p.views, p.copy_count,
                u.display_username AS author_username, u.discord_profile AS author_discord_profile
         FROM pastes p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.id = $1 OR p.raw_slug = $1
         LIMIT 1`,
        [clean]
      );
      if (rows.length === 0) return null;
      const row = rows[0];
      const summary = rowToSummary(row, viewerUserId);
      return {
        paste: { ...summary, content: row.content },
        expired: isExpiredIso(summary.expiresAt),
      };
    }

    const store = readLocalFile();
    const found = store.pastes.find((p) => p.id === clean || p.rawSlug === clean);
    if (!found) return null;
    return {
      paste: { ...recordToSummary(found, viewerUserId), content: found.content },
      expired: isExpiredIso(found.expiresAt),
    };
  },

  async findPasteByRawSlug(rawSlug: string): Promise<{ paste: PasteDto; expired: boolean } | null> {
    const clean = rawSlug.trim();
    if (!clean) return null;
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const { rows } = await pgPool.query(
        `SELECT p.id, p.user_id, p.title, p.content, p.language, p.visibility, p.raw_slug,
                p.created_at, p.updated_at, p.expires_at, p.views, p.copy_count,
                u.display_username AS author_username, u.discord_profile AS author_discord_profile
         FROM pastes p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.raw_slug = $1
         LIMIT 1`,
        [clean]
      );
      if (rows.length === 0) return null;
      const row = rows[0];
      const summary = rowToSummary(row, null);
      return {
        paste: { ...summary, content: row.content },
        expired: isExpiredIso(summary.expiresAt),
      };
    }

    const store = readLocalFile();
    const found = store.pastes.find((p) => p.rawSlug === clean);
    if (!found) return null;
    return {
      paste: { ...recordToSummary(found, null), content: found.content },
      expired: isExpiredIso(found.expiresAt),
    };
  },

  async updatePaste(
    id: string,
    ownerUserId: string,
    patch: UpdatePasteInput
  ): Promise<PasteDto | null> {
    const nowIso = new Date().toISOString();
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const existing = await pgPool.query(
        `SELECT id, user_id, title, content, language, visibility, raw_slug, created_at, updated_at, expires_at, views, copy_count
         FROM pastes WHERE id = $1 LIMIT 1`,
        [id]
      );
      if (existing.rows.length === 0) return null;
      const cur = existing.rows[0];
      if (cur.user_id !== ownerUserId) {
        const err = new Error('Forbidden');
        (err as { status?: number }).status = 403;
        throw err;
      }

      const nextTitle = patch.title !== undefined ? patch.title : cur.title;
      const nextContent = patch.content !== undefined ? patch.content : cur.content;
      const nextLanguage = patch.language !== undefined ? patch.language : cur.language;
      const nextVisibility = patch.visibility !== undefined ? patch.visibility : cur.visibility;
      const nextExpiresAt =
        patch.expiresAt !== undefined
          ? patch.expiresAt
          : cur.expires_at
            ? new Date(cur.expires_at).toISOString()
            : null;

      const { rows } = await pgPool.query(
        `UPDATE pastes
         SET title = $1, content = $2, language = $3, visibility = $4, expires_at = $5, updated_at = $6
         WHERE id = $7 AND user_id = $8
         RETURNING id, user_id, title, content, language, visibility, raw_slug, created_at, updated_at, expires_at, views, copy_count`,
        [nextTitle, nextContent, nextLanguage, nextVisibility, nextExpiresAt, nowIso, id, ownerUserId]
      );
      const userRes = await pgPool.query(
        `SELECT display_username, discord_profile FROM users WHERE id = $1 LIMIT 1`,
        [ownerUserId]
      );
      const u = userRes.rows[0] || {};
      const summary = rowToSummary(
        {
          ...rows[0],
          author_username: u.display_username ?? null,
          author_discord_profile: u.discord_profile ?? null,
        },
        ownerUserId
      );
      return { ...summary, content: rows[0].content };
    }

    const store = readLocalFile();
    const idx = store.pastes.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const cur = store.pastes[idx];
    if (cur.userId !== ownerUserId) {
      const err = new Error('Forbidden');
      (err as { status?: number }).status = 403;
      throw err;
    }

    const updated: StoredPasteRecord = {
      ...cur,
      title: patch.title !== undefined ? patch.title : cur.title,
      content: patch.content !== undefined ? patch.content : cur.content,
      language: patch.language !== undefined ? patch.language : cur.language,
      visibility: patch.visibility !== undefined ? patch.visibility : cur.visibility,
      expiresAt: patch.expiresAt !== undefined ? patch.expiresAt : cur.expiresAt,
      updatedAt: nowIso,
    };
    store.pastes[idx] = updated;
    writeLocalFile(store);
    return { ...recordToSummary(updated, ownerUserId), content: updated.content };
  },

  async deletePaste(id: string, ownerUserId: string): Promise<'deleted' | 'not_found' | 'forbidden'> {
    const pgPool = await getActivePgPool();

    if (pgPool) {
      const existing = await pgPool.query(`SELECT user_id FROM pastes WHERE id = $1 LIMIT 1`, [id]);
      if (existing.rows.length === 0) return 'not_found';
      if (existing.rows[0].user_id !== ownerUserId) return 'forbidden';
      await pgPool.query(`DELETE FROM pastes WHERE id = $1 AND user_id = $2`, [id, ownerUserId]);
      return 'deleted';
    }

    const store = readLocalFile();
    const idx = store.pastes.findIndex((p) => p.id === id);
    if (idx === -1) return 'not_found';
    if (store.pastes[idx].userId !== ownerUserId) return 'forbidden';
    store.pastes.splice(idx, 1);
    store.reports = store.reports.filter((r) => r.pasteId !== id);
    writeLocalFile(store);
    return 'deleted';
  },

  async incrementViews(id: string): Promise<void> {
    const pgPool = await getActivePgPool();
    if (pgPool) {
      await pgPool.query(`UPDATE pastes SET views = views + 1 WHERE id = $1`, [id]);
      return;
    }
    const store = readLocalFile();
    const target = store.pastes.find((p) => p.id === id);
    if (target) {
      target.views += 1;
      writeLocalFile(store);
    }
  },

  async incrementCopyCount(id: string): Promise<number> {
    const pgPool = await getActivePgPool();
    if (pgPool) {
      const { rows } = await pgPool.query(
        `UPDATE pastes SET copy_count = copy_count + 1 WHERE id = $1 RETURNING copy_count`,
        [id]
      );
      return Number(rows[0]?.copy_count || 0);
    }
    const store = readLocalFile();
    const target = store.pastes.find((p) => p.id === id);
    if (!target) return 0;
    target.copyCount += 1;
    writeLocalFile(store);
    return target.copyCount;
  },

  async createReport(input: {
    pasteId: string;
    reporterUserId: string | null;
    reason: string;
    details: string | null;
  }): Promise<{ id: string }> {
    const id = generateId('prpt');
    const nowIso = new Date().toISOString();
    const pgPool = await getActivePgPool();

    if (pgPool) {
      await pgPool.query(
        `INSERT INTO paste_reports (id, paste_id, reporter_user_id, reason, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, input.pasteId, input.reporterUserId, input.reason, input.details, nowIso]
      );
      return { id };
    }

    const store = readLocalFile();
    store.reports.unshift({
      id,
      pasteId: input.pasteId,
      reporterUserId: input.reporterUserId,
      reason: input.reason,
      details: input.details,
      createdAt: nowIso,
    });
    writeLocalFile(store);
    return { id };
  },
};
