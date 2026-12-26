import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export interface CollectedArchiveEntry {
  archivePath: string;
  sizeBytes: number;
  fullPath: string;
  mtime: Date;
  content?: Buffer;
  mode?: number;
}

export function createMemoryArchiveEntry(
  archivePath: string,
  content: string | Buffer,
  mode = 0o100644
): CollectedArchiveEntry {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  return {
    archivePath,
    sizeBytes: buf.length,
    fullPath: '',
    mtime: new Date(),
    content: buf,
    mode,
  };
}

const EXCLUDED_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.pytest_cache']);
const EXCLUDED_FILES = new Set(['.env', '.DS_Store', 'Thumbs.db']);
const EXCLUDED_EXTENSIONS = ['.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3', '.pyc'];

function shouldExclude(name: string, isDirectory: boolean): boolean {
  if (isDirectory) {
    return EXCLUDED_DIRS.has(name);
  }
  if (EXCLUDED_FILES.has(name)) {
    return true;
  }
  const lower = name.toLowerCase();
  return EXCLUDED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function collectArchiveEntries(
  sourceDir: string,
  archivePrefix = ''
): CollectedArchiveEntry[] {
  const resolvedRoot = path.resolve(sourceDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`Archive source directory not found: ${resolvedRoot}`);
  }

  const entries: CollectedArchiveEntry[] = [];
  const normalizedPrefix = archivePrefix.replace(/^\/+|\/+$/g, '');

  const walk = (currentDir: string) => {
    const dirents = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) continue;
      if (shouldExclude(dirent.name, dirent.isDirectory())) continue;

      const fullPath = path.resolve(currentDir, dirent.name);
      if (!fullPath.startsWith(resolvedRoot + path.sep)) continue;

      if (dirent.isDirectory()) {
        walk(fullPath);
      } else if (dirent.isFile()) {
        const stat = fs.statSync(fullPath);
        const rel = path.relative(resolvedRoot, fullPath).split(path.sep).join('/');
        const archivePath = normalizedPrefix ? `${normalizedPrefix}/${rel}` : rel;
        entries.push({
          archivePath,
          sizeBytes: stat.size,
          fullPath,
          mtime: stat.mtime,
        });
      }
    }
  };

  walk(resolvedRoot);
  return entries;
}

export function buildZipBuffer(entries: CollectedArchiveEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const rawData = entry.content ?? fs.readFileSync(entry.fullPath);
    const nameBuf = Buffer.from(entry.archivePath, 'utf8');
    const compressed = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = compressed.length < rawData.length;
    const payload = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawData);
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4); // Version made by (Unix / 2.0)
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk start
    centralHeader.writeUInt16LE(0, 36); // Internal attributes
    const unixMode = entry.mode ?? 0o100644;
    centralHeader.writeUInt32LE((unixMode << 16) >>> 0, 38); // External Unix file mode
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}
