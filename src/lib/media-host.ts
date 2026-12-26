import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { getActiveDrizzleDb as getDrizzleDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import {
  deleteMediaFileFromSupabaseStorage,
  downloadMediaFileFromSupabaseStorage,
  resolveSupabaseRuntimeConfig,
  uploadMediaFileToSupabaseStorage,
} from './supabase-loader-sync.ts';

export const MAX_MEDIA_FILE_BYTES = 100 * 1024 * 1024; // 100 MiB

const MEDIA_ROOT = path.resolve(process.cwd(), '.naero-data', 'media');
const MEDIA_INDEX_FILE = path.resolve(process.cwd(), '.naero-data', 'media-index.json');

export type MediaCategory = 'image' | 'audio' | 'video';

export interface MediaAssetRecord {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  category: MediaCategory;
  sizeBytes: number;
  storageProvider?: 'local' | 'supabase';
  storagePath?: string | null;
  uploadedById: string | null;
  uploadedByLabel: string;
  createdAt: string;
}

const ALLOWED_MEDIA_TYPES: Record<string, { ext: string; category: MediaCategory }> = {
  // Images (SVG intentionally excluded to prevent stored XSS)
  'image/png': { ext: 'png', category: 'image' },
  'image/jpeg': { ext: 'jpg', category: 'image' },
  'image/jpg': { ext: 'jpg', category: 'image' },
  'image/webp': { ext: 'webp', category: 'image' },
  'image/gif': { ext: 'gif', category: 'image' },
  'image/avif': { ext: 'avif', category: 'image' },
  'image/x-icon': { ext: 'ico', category: 'image' },
  'image/vnd.microsoft.icon': { ext: 'ico', category: 'image' },
  // Audio
  'audio/mpeg': { ext: 'mp3', category: 'audio' },
  'audio/mp3': { ext: 'mp3', category: 'audio' },
  'audio/wav': { ext: 'wav', category: 'audio' },
  'audio/x-wav': { ext: 'wav', category: 'audio' },
  'audio/wave': { ext: 'wav', category: 'audio' },
  'audio/ogg': { ext: 'ogg', category: 'audio' },
  'audio/webm': { ext: 'weba', category: 'audio' },
  'audio/flac': { ext: 'flac', category: 'audio' },
  'audio/aac': { ext: 'aac', category: 'audio' },
  'audio/mp4': { ext: 'm4a', category: 'audio' },
  'audio/x-m4a': { ext: 'm4a', category: 'audio' },
  // Video
  'video/mp4': { ext: 'mp4', category: 'video' },
  'video/webm': { ext: 'webm', category: 'video' },
  'video/ogg': { ext: 'ogv', category: 'video' },
  'video/quicktime': { ext: 'mov', category: 'video' },
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  weba: 'audio/webm',
  flac: 'audio/flac',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
};

const MEDIA_SEED_MARKER = path.resolve(process.cwd(), '.naero-data', '.brand-logos-seeded-v4');
let dbMediaSeeded = false;

const BRAND_LOGO_SEEDS: Array<{ id: string; sourceFile: string; originalName: string }> = [
  {
    id: 'a0000000-0000-4000-8000-000000000001',
    sourceFile: 'aistudio/lootlabs-pfp-crimson-on-white_cdf926de.png',
    originalName: 'naero-logo-crimson-on-white.png',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000002',
    sourceFile: 'aistudio/lootlabs-pfp-white-on-crimson_bc7a895c.png',
    originalName: 'naero-logo-white-on-crimson.png',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000003',
    sourceFile: 'aistudio/naero-logo-transparent_d60e3527.png',
    originalName: 'naero-logo-transparent.png',
  },
];

const PROVIDER_MEDIA_SEED_MARKER = path.resolve(
  process.cwd(),
  '.naero-data',
  '.provider-logos-seeded-v1'
);

export const PROVIDER_LOGO_SEEDS: Array<{
  provider: 'lootlabs' | 'linkvertise' | 'workink';
  id: string;
  sourceFile: string;
  originalName: string;
}> = [
  {
    provider: 'lootlabs',
    id: 'a0000000-0000-4000-8000-000000000101',
    sourceFile: 'providers/lootlabs.png',
    originalName: 'provider-lootlabs.png',
  },
  {
    provider: 'linkvertise',
    id: 'a0000000-0000-4000-8000-000000000102',
    sourceFile: 'providers/linkvertise.png',
    originalName: 'provider-linkvertise.png',
  },
  {
    provider: 'workink',
    id: 'a0000000-0000-4000-8000-000000000103',
    sourceFile: 'providers/workink.png',
    originalName: 'provider-workink.png',
  },
];

const ALL_SEED_LIST = [...BRAND_LOGO_SEEDS, ...PROVIDER_LOGO_SEEDS];
const ALL_SEED_IDS = new Set(ALL_SEED_LIST.map((s) => s.id));

function ensureStorageDirs(): void {
  fs.mkdirSync(MEDIA_ROOT, { recursive: true });
}

function readRawMediaIndex(): MediaAssetRecord[] {
  ensureStorageDirs();
  if (!fs.existsSync(MEDIA_INDEX_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(MEDIA_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MediaAssetRecord[]) : [];
  } catch {
    return [];
  }
}

function writeMediaIndex(items: MediaAssetRecord[]): void {
  ensureStorageDirs();
  const tmp = `${MEDIA_INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
  fs.renameSync(tmp, MEDIA_INDEX_FILE);
}

function ensureLocalBrandMediaSeeded(): boolean {
  ensureStorageDirs();
  const needBrand = !fs.existsSync(MEDIA_SEED_MARKER);
  const needProviders = !fs.existsSync(PROVIDER_MEDIA_SEED_MARKER);
  if (!needBrand && !needProviders) return false;

  const current = readRawMediaIndex();
  const byId = new Map(current.map((item) => [item.id, item]));
  const assetsDir = path.resolve(process.cwd(), 'public', 'assets');
  const nowIso = new Date().toISOString();
  let changed = false;

  const seedsToApply: Array<{ id: string; sourceFile: string; originalName: string; label: string }> = [
    ...(needBrand ? BRAND_LOGO_SEEDS.map((s) => ({ ...s, label: 'Naero Brand Kit' })) : []),
    ...(needProviders ? PROVIDER_LOGO_SEEDS.map((s) => ({ ...s, label: 'Verification Providers' })) : []),
  ];

  for (const seed of seedsToApply) {
    const srcPath = path.join(assetsDir, seed.sourceFile);
    if (!fs.existsSync(srcPath)) continue;

    const storedName = `${seed.id}.png`;
    const destPath = path.join(MEDIA_ROOT, storedName);
    fs.copyFileSync(srcPath, destPath);

    const stat = fs.statSync(destPath);
    const existing = byId.get(seed.id);
    if (existing) {
      existing.originalName = seed.originalName;
      existing.storedName = storedName;
      existing.mimeType = 'image/png';
      existing.category = 'image';
      existing.sizeBytes = stat.size;
      existing.uploadedByLabel = seed.label;
      existing.createdAt = nowIso;
      changed = true;
    } else {
      const record: MediaAssetRecord = {
        id: seed.id,
        originalName: seed.originalName,
        storedName,
        mimeType: 'image/png',
        category: 'image',
        sizeBytes: stat.size,
        storageProvider: 'local',
        storagePath: null,
        uploadedById: null,
        uploadedByLabel: seed.label,
        createdAt: nowIso,
      };
      current.push(record);
      byId.set(seed.id, record);
      changed = true;
    }
  }

  if (changed) {
    writeMediaIndex(current);
  }
  if (needBrand) fs.writeFileSync(MEDIA_SEED_MARKER, nowIso, 'utf8');
  if (needProviders) fs.writeFileSync(PROVIDER_MEDIA_SEED_MARKER, nowIso, 'utf8');
  return true;
}

async function ensureDbBrandMediaSeeded(): Promise<void> {
  const refreshedLocal = ensureLocalBrandMediaSeeded();
  if (dbMediaSeeded && !refreshedLocal) return;
  const db = getDrizzleDb();
  const supaCfg = resolveSupabaseRuntimeConfig();

  if (refreshedLocal && supaCfg.configured) {
    const localItems = readRawMediaIndex();
    let indexDirty = false;
    for (const seed of ALL_SEED_LIST) {
      const item = localItems.find((x) => x.id === seed.id);
      const filePath = item ? resolveMediaFilePath(item.storedName) : null;
      if (!item || !filePath) continue;
      const uploaded = await uploadMediaFileToSupabaseStorage(item.storedName, filePath, item.mimeType);
      if (uploaded.ok) {
        item.storageProvider = 'supabase';
        item.storagePath = uploaded.storagePath ?? null;
        indexDirty = true;
      }
    }
    if (indexDirty) {
      writeMediaIndex(localItems);
    }
  }

  if (!db) return;

  try {
    const localItems = readRawMediaIndex();
    for (const item of localItems) {
      const isBrandSeed = ALL_SEED_IDS.has(item.id);
      if (isBrandSeed) {
        await db
          .insert(schema.mediaAssets)
          .values({
            id: item.id,
            originalName: item.originalName,
            storedName: item.storedName,
            mimeType: item.mimeType,
            category: item.category,
            sizeBytes: item.sizeBytes,
            storageProvider: item.storageProvider || 'local',
            storagePath: item.storagePath ?? null,
            uploadedById: item.uploadedById,
            uploadedByLabel: item.uploadedByLabel || 'Naero Brand Kit',
            createdAt: new Date(item.createdAt),
          })
          .onConflictDoUpdate({
            target: schema.mediaAssets.id,
            set: {
              originalName: item.originalName,
              storedName: item.storedName,
              mimeType: item.mimeType,
              sizeBytes: item.sizeBytes,
              uploadedByLabel: item.uploadedByLabel || 'Naero Brand Kit',
              createdAt: new Date(item.createdAt),
              ...(item.storageProvider === 'supabase'
                ? {
                    storageProvider: 'supabase',
                    storagePath: item.storagePath ?? null,
                  }
                : {}),
            },
          });
      } else {
        await db
          .insert(schema.mediaAssets)
          .values({
            id: item.id,
            originalName: item.originalName,
            storedName: item.storedName,
            mimeType: item.mimeType,
            category: item.category,
            sizeBytes: item.sizeBytes,
            storageProvider: item.storageProvider || 'local',
            storagePath: item.storagePath ?? null,
            uploadedById: item.uploadedById,
            uploadedByLabel: item.uploadedByLabel || 'Admin',
            createdAt: new Date(item.createdAt),
          })
          .onConflictDoNothing({ target: schema.mediaAssets.id });
      }
    }
    dbMediaSeeded = true;
  } catch {
    // Allow fallback to local index if Postgres is temporarily unreachable
  }
}

function readMediaIndex(): MediaAssetRecord[] {
  ensureLocalBrandMediaSeeded();
  return readRawMediaIndex();
}

function mapDbMediaRow(row: typeof schema.mediaAssets.$inferSelect): MediaAssetRecord {
  return {
    id: row.id,
    originalName: row.originalName,
    storedName: row.storedName,
    mimeType: row.mimeType,
    category: (row.category as MediaCategory) || 'image',
    sizeBytes: row.sizeBytes,
    storageProvider: row.storageProvider === 'supabase' ? 'supabase' : 'local',
    storagePath: row.storagePath ?? null,
    uploadedById: row.uploadedById,
    uploadedByLabel: row.uploadedByLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

function sanitizeFilename(rawName: string | undefined, fallbackExt: string): string {
  const base = path.basename((rawName || '').trim() || `media.${fallbackExt}`);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.');
  return cleaned.slice(0, 120) || `media.${fallbackExt}`;
}

function verifyMagicSignature(head: Buffer, claimedMime: string): boolean {
  if (head.length < 4) return false;
  const b0 = head[0];
  const b1 = head[1];
  const b2 = head[2];
  const b3 = head[3];

  // Block dangerous HTML/script/executable payloads unconditionally
  const asciiStart = head.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    asciiStart.startsWith('<!doctype') ||
    asciiStart.startsWith('<html') ||
    asciiStart.startsWith('<svg') ||
    asciiStart.startsWith('<script') ||
    (b0 === 0x4d && b1 === 0x5a) || // PE/MZ executable
    (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) // ELF
  ) {
    return false;
  }

  // PNG
  if (claimedMime === 'image/png') {
    return b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47;
  }
  // JPEG
  if (claimedMime === 'image/jpeg' || claimedMime === 'image/jpg') {
    return b0 === 0xff && b1 === 0xd8 && b2 === 0xff;
  }
  // GIF
  if (claimedMime === 'image/gif') {
    const hdr = head.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  // WEBP (RIFF....WEBP)
  if (claimedMime === 'image/webp') {
    return (
      head.length >= 12 &&
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  // ICO
  if (claimedMime.includes('icon')) {
    return b0 === 0x00 && b1 === 0x00 && (b2 === 0x01 || b2 === 0x02) && b3 === 0x00;
  }
  // WAV (RIFF....WAVE)
  if (claimedMime.includes('wav')) {
    return (
      head.length >= 12 &&
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  // OGG
  if (claimedMime.includes('ogg')) {
    return head.subarray(0, 4).toString('ascii') === 'OggS';
  }
  // FLAC
  if (claimedMime === 'audio/flac') {
    return head.subarray(0, 4).toString('ascii') === 'fLaC';
  }
  // WebM / Matroska EBML
  if (claimedMime.includes('webm')) {
    return b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3;
  }
  // ISO BMFF (MP4 / MOV / M4A / AVIF) -> bytes 4..7 == 'ftyp'
  if (
    claimedMime === 'video/mp4' ||
    claimedMime === 'video/quicktime' ||
    claimedMime === 'audio/mp4' ||
    claimedMime === 'audio/x-m4a' ||
    claimedMime === 'image/avif'
  ) {
    return head.length >= 8 && head.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  // MP3 (ID3 tag or MPEG frame sync)
  if (claimedMime === 'audio/mpeg' || claimedMime === 'audio/mp3') {
    const id3 = head.subarray(0, 3).toString('ascii') === 'ID3';
    const sync = b0 === 0xff && (b1 & 0xe0) === 0xe0;
    return id3 || sync;
  }
  // AAC ADTS or MP4 container
  if (claimedMime === 'audio/aac') {
    const adts = b0 === 0xff && (b1 & 0xf0) === 0xf0;
    const ftyp = head.length >= 8 && head.subarray(4, 8).toString('ascii') === 'ftyp';
    return adts || ftyp;
  }

  return false;
}

export async function listMediaAssets(): Promise<{
  items: MediaAssetRecord[];
  totalBytes: number;
  maxFileBytes: number;
  storageBackend: 'supabase-storage' | 'postgres' | 'local';
}> {
  await ensureDbBrandMediaSeeded();
  const db = getDrizzleDb();
  const supaCfg = resolveSupabaseRuntimeConfig();

  if (db) {
    try {
      const rows = await db
        .select()
        .from(schema.mediaAssets)
        .orderBy(desc(schema.mediaAssets.createdAt));
      const items = rows.map(mapDbMediaRow);
      const totalBytes = items.reduce((acc, item) => acc + item.sizeBytes, 0);
      return {
        items,
        totalBytes,
        maxFileBytes: MAX_MEDIA_FILE_BYTES,
        storageBackend: supaCfg.configured ? 'supabase-storage' : 'postgres',
      };
    } catch {
      // Fall through cleanly to local index
    }
  }

  const items = readMediaIndex().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const totalBytes = items.reduce((acc, item) => acc + item.sizeBytes, 0);
  return {
    items,
    totalBytes,
    maxFileBytes: MAX_MEDIA_FILE_BYTES,
    storageBackend: supaCfg.configured ? 'supabase-storage' : 'local',
  };
}

export async function findMediaAssetById(id: string): Promise<MediaAssetRecord | null> {
  if (!/^[a-f0-9-]{8,64}$/i.test(id)) return null;
  await ensureDbBrandMediaSeeded();
  const db = getDrizzleDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, id))
        .limit(1);
      if (rows[0]) {
        return mapDbMediaRow(rows[0]);
      }
    } catch {
      // Fall through to local index
    }
  }
  const items = readMediaIndex();
  return items.find((item) => item.id === id) ?? null;
}

export function resolveMediaFilePath(storedName: string): string | null {
  const safeBase = path.basename(storedName);
  const resolved = path.resolve(MEDIA_ROOT, safeBase);
  if (!resolved.startsWith(`${MEDIA_ROOT}${path.sep}`)) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

function getCacheTargetPath(storedName: string): string | null {
  const safeBase = path.basename(storedName);
  const resolved = path.resolve(MEDIA_ROOT, safeBase);
  if (!resolved.startsWith(`${MEDIA_ROOT}${path.sep}`)) {
    return null;
  }
  return resolved;
}

export async function ingestMediaStreamUpload(
  req: Request,
  uploader: { id: string | null; label: string }
): Promise<{ ok: true; item: MediaAssetRecord } | { ok: false; status: number; error: string }> {
  ensureStorageDirs();

  const rawNameHeader = req.headers['x-naero-filename'];
  const rawName = Array.isArray(rawNameHeader) ? rawNameHeader[0] : rawNameHeader;
  const rawMimeHeader = req.headers['x-naero-mimetype'] || req.headers['content-type'];
  let rawMime = (Array.isArray(rawMimeHeader) ? rawMimeHeader[0] : rawMimeHeader || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!rawMime || rawMime === 'application/octet-stream') {
    const ext = path.extname(rawName || '').replace(/^\./, '').toLowerCase();
    if (ext && EXT_TO_MIME[ext]) {
      rawMime = EXT_TO_MIME[ext];
    }
  }

  const typeInfo = ALLOWED_MEDIA_TYPES[rawMime];
  if (!typeInfo) {
    return {
      ok: false,
      status: 415,
      error:
        'Unsupported media type. Permitted formats: PNG, JPG, WEBP, GIF, AVIF, ICO, MP3, WAV, OGG, FLAC, AAC, M4A, MP4, WEBM, MOV.',
    };
  }

  const declaredLen = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_MEDIA_FILE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'File exceeds the 100 MB media host limit.',
    };
  }

  const id = crypto.randomUUID();
  const storedName = `${id}.${typeInfo.ext}`;
  const finalPath = path.resolve(MEDIA_ROOT, storedName);
  const tmpPath = path.resolve(MEDIA_ROOT, `${storedName}.part`);

  if (!finalPath.startsWith(`${MEDIA_ROOT}${path.sep}`)) {
    return { ok: false, status: 400, error: 'Invalid upload path.' };
  }

  const written = await new Promise<
    { ok: true; totalBytes: number } | { ok: false; status: number; error: string }
  >((resolve) => {
    const ws = fs.createWriteStream(tmpPath);
    let totalBytes = 0;
    const headChunks: Buffer[] = [];
    let headBytes = 0;
    let settled = false;

    const cleanupAndResolve = (result: { ok: false; status: number; error: string }) => {
      if (settled) return;
      settled = true;
      try {
        ws.destroy();
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      resolve(result);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_MEDIA_FILE_BYTES) {
        req.destroy();
        cleanupAndResolve({
          ok: false,
          status: 413,
          error: 'Upload rejected: exceeds 100 MB maximum file size.',
        });
        return;
      }

      if (headBytes < 64) {
        const needed = 64 - headBytes;
        const slice = chunk.subarray(0, needed);
        headChunks.push(slice);
        headBytes += slice.length;
      }

      if (!ws.write(chunk)) {
        req.pause();
        ws.once('drain', () => req.resume());
      }
    });

    req.on('aborted', () => {
      cleanupAndResolve({ ok: false, status: 499, error: 'Upload aborted.' });
    });

    req.on('error', () => {
      cleanupAndResolve({ ok: false, status: 500, error: 'Upload stream failed.' });
    });

    req.on('end', () => {
      if (settled) return;
      ws.end(() => {
        if (settled) return;
        if (totalBytes === 0) {
          cleanupAndResolve({ ok: false, status: 400, error: 'Uploaded file is empty.' });
          return;
        }
        const headBuf = Buffer.concat(headChunks);
        if (!verifyMagicSignature(headBuf, rawMime)) {
          cleanupAndResolve({
            ok: false,
            status: 415,
            error: 'File signature does not match declared audio, image, or video format.',
          });
          return;
        }

        try {
          fs.renameSync(tmpPath, finalPath);
        } catch {
          cleanupAndResolve({ ok: false, status: 500, error: 'Failed to finalize uploaded file.' });
          return;
        }
        settled = true;
        resolve({ ok: true, totalBytes });
      });
    });
  });

  if (!written.ok) {
    return written;
  }

  const normalizedMime =
    rawMime === 'image/jpg' ? 'image/jpeg' : rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
  const supaUpload = await uploadMediaFileToSupabaseStorage(storedName, finalPath, normalizedMime);

  const record: MediaAssetRecord = {
    id,
    originalName: sanitizeFilename(rawName, typeInfo.ext),
    storedName,
    mimeType: normalizedMime,
    category: typeInfo.category,
    sizeBytes: written.totalBytes,
    storageProvider: supaUpload.ok ? 'supabase' : 'local',
    storagePath: supaUpload.ok ? supaUpload.storagePath ?? null : null,
    uploadedById: uploader.id,
    uploadedByLabel: uploader.label,
    createdAt: new Date().toISOString(),
  };

  const db = getDrizzleDb();
  if (db) {
    try {
      await db.insert(schema.mediaAssets).values({
        id: record.id,
        originalName: record.originalName,
        storedName: record.storedName,
        mimeType: record.mimeType,
        category: record.category,
        sizeBytes: record.sizeBytes,
        storageProvider: record.storageProvider || 'local',
        storagePath: record.storagePath ?? null,
        uploadedById: record.uploadedById,
        uploadedByLabel: record.uploadedByLabel,
        createdAt: new Date(record.createdAt),
      });
    } catch {
      // Fallback to local index below
    }
  }

  const index = readMediaIndex();
  index.unshift(record);
  writeMediaIndex(index);

  return { ok: true, item: record };
}

export async function deleteMediaAsset(id: string): Promise<MediaAssetRecord | null> {
  if (!/^[a-f0-9-]{8,64}$/i.test(id)) return null;

  let removed: MediaAssetRecord | null = null;
  const db = getDrizzleDb();
  if (db) {
    try {
      const deleted = await db
        .delete(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, id))
        .returning();
      if (deleted[0]) {
        removed = mapDbMediaRow(deleted[0]);
      }
    } catch {
      // Fall through cleanly
    }
  }

  const items = readMediaIndex();
  const idx = items.findIndex((i) => i.id === id);
  if (idx !== -1) {
    const [localRemoved] = items.splice(idx, 1);
    writeMediaIndex(items);
    if (!removed) removed = localRemoved;
  }

  if (!removed) return null;

  const filePath = resolveMediaFilePath(removed.storedName);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }

  if (removed.storageProvider === 'supabase') {
    await deleteMediaFileFromSupabaseStorage(removed.storedName).catch(() => false);
  }

  return removed;
}

export async function syncAllLocalMediaToSupabaseStorage(): Promise<{
  total: number;
  synced: number;
  failed: number;
}> {
  const { items } = await listMediaAssets();
  let synced = 0;
  let failed = 0;
  const db = getDrizzleDb();
  const localIndex = readMediaIndex();

  for (const item of items) {
    const filePath = resolveMediaFilePath(item.storedName);
    if (!filePath) continue;
    const res = await uploadMediaFileToSupabaseStorage(item.storedName, filePath, item.mimeType);
    if (res.ok) {
      synced += 1;
      if (db) {
        await db
          .update(schema.mediaAssets)
          .set({
            storageProvider: 'supabase',
            storagePath: res.storagePath ?? null,
          })
          .where(eq(schema.mediaAssets.id, item.id))
          .catch(() => {});
      }
      const idxEntry = localIndex.find((x) => x.id === item.id);
      if (idxEntry) {
        idxEntry.storageProvider = 'supabase';
        idxEntry.storagePath = res.storagePath ?? null;
      }
    } else {
      failed += 1;
    }
  }

  writeMediaIndex(localIndex);
  return { total: items.length, synced, failed };
}

export async function streamMediaResponse(
  req: Request,
  res: Response,
  asset: MediaAssetRecord
): Promise<void> {
  let filePath = resolveMediaFilePath(asset.storedName);

  // Restore brand kit assets automatically from public/assets if container restarted
  if (!filePath) {
    const brandSeed = BRAND_LOGO_SEEDS.find((s) => s.id === asset.id);
    if (brandSeed) {
      const srcPath = path.resolve(process.cwd(), 'public', 'assets', brandSeed.sourceFile);
      const cacheTarget = getCacheTargetPath(asset.storedName);
      if (cacheTarget && fs.existsSync(srcPath)) {
        fs.mkdirSync(path.dirname(cacheTarget), { recursive: true });
        fs.copyFileSync(srcPath, cacheTarget);
        filePath = cacheTarget;
      }
    }
  }

  // Restore uploaded assets transparently from Supabase Storage if local container disk was rebuilt
  if (!filePath && (asset.storageProvider === 'supabase' || resolveSupabaseRuntimeConfig().configured)) {
    const cacheTarget = getCacheTargetPath(asset.storedName);
    if (cacheTarget) {
      const downloaded = await downloadMediaFileFromSupabaseStorage(asset.storedName, cacheTarget);
      if (downloaded && fs.existsSync(cacheTarget)) {
        filePath = cacheTarget;
      }
    }
  }

  if (!filePath) {
    res.status(404).json({ error: 'Media file missing on disk and remote storage.' });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.status(404).json({ error: 'Media file unavailable.' });
    return;
  }

  const total = stat.size;
  res.setHeader('Content-Type', asset.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Content-Disposition', `inline; filename="${asset.originalName.replace(/"/g, '')}"`);

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
    const [rawStart, rawEnd] = rangeHeader.replace(/bytes=/i, '').split('-');
    const start = rawStart ? Number.parseInt(rawStart, 10) : 0;
    const end = rawEnd ? Math.min(total - 1, Number.parseInt(rawEnd, 10)) : total - 1;

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(chunkSize),
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': String(total),
  });
  fs.createReadStream(filePath).pipe(res);
}
