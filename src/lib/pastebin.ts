export type PasteVisibility = 'public' | 'unlisted' | 'private';

export type PasteExpiration = 'never' | '10m' | '1h' | '1d' | '7d' | '30d';

export type PasteLanguageId =
  | 'lua'
  | 'luau'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'css'
  | 'python'
  | 'json'
  | 'java'
  | 'cpp'
  | 'csharp'
  | 'php'
  | 'sql'
  | 'bash'
  | 'plaintext';

export interface PasteLanguageSpec {
  id: PasteLanguageId;
  label: string;
  extension: string;
  shortLabel: string;
}

export const PASTE_MAX_BYTES = 1_000_000; // 1 MB max paste size
export const PASTE_MAX_TITLE_LENGTH = 120;

export const PASTE_LANGUAGES: PasteLanguageSpec[] = [
  { id: 'luau', label: 'Luau', extension: 'luau', shortLabel: 'LUAU' },
  { id: 'lua', label: 'Lua', extension: 'lua', shortLabel: 'LUA' },
  { id: 'javascript', label: 'JavaScript', extension: 'js', shortLabel: 'JS' },
  { id: 'typescript', label: 'TypeScript', extension: 'ts', shortLabel: 'TS' },
  { id: 'html', label: 'HTML', extension: 'html', shortLabel: 'HTML' },
  { id: 'css', label: 'CSS', extension: 'css', shortLabel: 'CSS' },
  { id: 'python', label: 'Python', extension: 'py', shortLabel: 'PY' },
  { id: 'json', label: 'JSON', extension: 'json', shortLabel: 'JSON' },
  { id: 'java', label: 'Java', extension: 'java', shortLabel: 'JAVA' },
  { id: 'cpp', label: 'C++', extension: 'cpp', shortLabel: 'C++' },
  { id: 'csharp', label: 'C#', extension: 'cs', shortLabel: 'C#' },
  { id: 'php', label: 'PHP', extension: 'php', shortLabel: 'PHP' },
  { id: 'sql', label: 'SQL', extension: 'sql', shortLabel: 'SQL' },
  { id: 'bash', label: 'Bash', extension: 'sh', shortLabel: 'SH' },
  { id: 'plaintext', label: 'Plain Text', extension: 'txt', shortLabel: 'TXT' },
];

export const PASTE_LANGUAGE_MAP: Record<PasteLanguageId, PasteLanguageSpec> = PASTE_LANGUAGES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PasteLanguageId, PasteLanguageSpec>
);

export const PASTE_VISIBILITIES: Array<{
  id: PasteVisibility;
  label: string;
  description: string;
}> = [
  { id: 'public', label: 'Public', description: 'Discoverable in Explore and viewable by anyone.' },
  { id: 'unlisted', label: 'Unlisted', description: 'Hidden from Explore. Accessible only via link.' },
  { id: 'private', label: 'Private', description: 'Visible only to you while signed in.' },
];

export const PASTE_EXPIRATIONS: Array<{
  id: PasteExpiration;
  label: string;
  ms: number | null;
}> = [
  { id: 'never', label: 'Never', ms: null },
  { id: '10m', label: '10 minutes', ms: 10 * 60 * 1000 },
  { id: '1h', label: '1 hour', ms: 60 * 60 * 1000 },
  { id: '1d', label: '1 day', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '30d', label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 },
];

export interface PasteAuthorDto {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface PasteSummaryDto {
  id: string;
  userId: string;
  title: string;
  language: PasteLanguageId;
  visibility: PasteVisibility;
  rawSlug: string;
  sizeBytes: number;
  lineCount: number;
  views: number;
  copyCount: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  author: PasteAuthorDto;
  isOwner?: boolean;
  preview?: string;
}

export interface PasteDto extends PasteSummaryDto {
  content: string;
}

export interface PasteLibraryStatsDto {
  total: number;
  publicCount: number;
  unlistedCount: number;
  privateCount: number;
}

export interface PopularLanguageDto {
  language: PasteLanguageId;
  count: number;
}

export function isValidPasteLanguage(value: unknown): value is PasteLanguageId {
  return typeof value === 'string' && value in PASTE_LANGUAGE_MAP;
}

export function isValidPasteVisibility(value: unknown): value is PasteVisibility {
  return value === 'public' || value === 'unlisted' || value === 'private';
}

export function isValidPasteExpiration(value: unknown): value is PasteExpiration {
  return PASTE_EXPIRATIONS.some((item) => item.id === value);
}

export function computePasteExpiresAt(expiration: PasteExpiration, fromMs = Date.now()): string | null {
  const spec = PASTE_EXPIRATIONS.find((item) => item.id === expiration);
  if (!spec || spec.ms === null) return null;
  return new Date(fromMs + spec.ms).toISOString();
}

export function sanitizePasteTitle(rawTitle: unknown, language: PasteLanguageId): string {
  const cleaned =
    typeof rawTitle === 'string'
      ? rawTitle
          .replace(/[\u0000-\u001F\u007F]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, PASTE_MAX_TITLE_LENGTH)
      : '';
  if (cleaned) return cleaned;
  const spec = PASTE_LANGUAGE_MAP[language] || PASTE_LANGUAGE_MAP.plaintext;
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(
    now.getUTCDate()
  ).padStart(2, '0')} ${String(now.getUTCHours()).padStart(2, '0')}:${String(
    now.getUTCMinutes()
  ).padStart(2, '0')}`;
  return `Untitled ${spec.label} (${stamp})`;
}

export function getPasteLanguageLabel(language: string): string {
  return PASTE_LANGUAGE_MAP[language as PasteLanguageId]?.label ?? 'Plain Text';
}

export function getPasteLanguageExt(language: string): string {
  return PASTE_LANGUAGE_MAP[language as PasteLanguageId]?.extension ?? 'txt';
}

export function sanitizeDownloadFilename(title: string, language: string): string {
  const ext = getPasteLanguageExt(language);
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'naero-paste';
  return base.endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

export function detectPasteLanguage(content: string): PasteLanguageId {
  const sample = content.slice(0, 4000).trim();
  if (!sample) return 'plaintext';

  // JSON
  if (
    (sample.startsWith('{') && sample.endsWith('}')) ||
    (sample.startsWith('[') && sample.endsWith(']'))
  ) {
    try {
      JSON.parse(sample);
      return 'json';
    } catch {
      // fall through
    }
  }

  // HTML
  if (/<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<div[\s>]/i.test(sample)) {
    return 'html';
  }

  // PHP
  if (/<\?php|\$\w+\s*=.*->/i.test(sample)) {
    return 'php';
  }

  // Bash
  if (/^#!.*\b(bash|sh|zsh)\b/m.test(sample) || /\b(echo\s+["']|sudo\s+|apt-get\s+|chmod\s+|export\s+\w+=)/m.test(sample)) {
    return 'bash';
  }

  // SQL
  if (/\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/is.test(sample)) {
    return 'sql';
  }

  // Luau / Lua
  if (
    /\b(game:GetService|loadstring|Instance\.new|task\.wait|task\.spawn|workspace\.)\b/.test(sample) ||
    /:\s*(string|number|boolean|Instance|Vector3|CFrame)\b/.test(sample) && /\blocal\s+\w+/.test(sample)
  ) {
    return 'luau';
  }
  if (/\blocal\s+\w+\s*=|\bfunction\b[\s\S]*\bend\b|\bthen\b[\s\S]*\bend\b/.test(sample)) {
    return 'lua';
  }

  // C++
  if (/#include\s*<|std::|cout\s*<<|int\s+main\s*\(/.test(sample)) {
    return 'cpp';
  }

  // C#
  if (/\busing\s+System\b|\bnamespace\s+\w+|\bConsole\.WriteLine\b/.test(sample)) {
    return 'csharp';
  }

  // Java
  if (/\bpublic\s+(static\s+)?(class|void|int|String)\b|System\.out\.println/.test(sample)) {
    return 'java';
  }

  // Python
  if (/^(def|class)\s+\w+.*:$/m.test(sample) || /^(from\s+\w+\s+import|import\s+\w+)/m.test(sample)) {
    return 'python';
  }

  // TypeScript
  if (/\b(interface\s+\w+|type\s+\w+\s*=|:\s*(string|number|boolean|unknown|any)\b|as\s+const\b)/.test(sample)) {
    return 'typescript';
  }

  // JavaScript
  if (/\b(const|let|var)\s+\w+\s*=|\bexport\s+(default|function|const)|=>\s*\{|\bconsole\.log\(/.test(sample)) {
    return 'javascript';
  }

  // CSS
  if (/^[.#@a-zA-Z][\w\s,.:#>+~[\]="'()-]*\{[^}]*:[^;]+;/m.test(sample)) {
    return 'css';
  }

  return 'plaintext';
}

export function formatPasteBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const absSec = Math.floor(Math.abs(diffMs) / 1000);
  if (absSec < 45) return 'just now';
  const min = Math.floor(absSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatExpiryRemaining(expiresAt: string | null): string {
  if (!expiresAt) return 'Never';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const min = Math.floor(diffMs / 60_000);
  if (min < 60) return `Expires in ${Math.max(1, min)}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `Expires in ${hr}h`;
  const days = Math.floor(hr / 24);
  return `Expires in ${days}d`;
}
