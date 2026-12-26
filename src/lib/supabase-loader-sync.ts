import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  getDatabaseDiagnostics,
  probePostgresConnection,
  setRuntimeDatabaseUrl,
} from '../db/index.ts';
import {
  fortressStore,
  type LoaderSettingsRecord,
  type LoaderVersionRecord,
} from '../db/fortress-store.ts';
import { maskSecretPreview } from './fortress-security.ts';

function rawHttpGet(
  targetUrl: string,
  headers: Record<string, string>,
  timeoutMs = 5500
): Promise<{ status: number; body: string; headers: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      reject(err);
      return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const normalizedHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') normalizedHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v)) normalizedHeaders[k.toLowerCase()] = v.join(', ');
          }
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
            headers: normalizedHeaders,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

interface SupabaseVaultCache {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  anonKey?: string;
  databaseUrl?: string;
  edgeLoaderUrl?: string;
  bucketName?: string;
}

const vaultCache: SupabaseVaultCache = {};
let bucketEnsuredForUrl: string | null = null;

export function setSupabaseRuntimeVaultCache(patch: Partial<SupabaseVaultCache>): void {
  if (patch.supabaseUrl !== undefined) {
    vaultCache.supabaseUrl = patch.supabaseUrl.trim().replace(/\/+$/, '') || undefined;
    bucketEnsuredForUrl = null;
  }
  if (patch.serviceRoleKey !== undefined) {
    vaultCache.serviceRoleKey = patch.serviceRoleKey.trim() || undefined;
    bucketEnsuredForUrl = null;
  }
  if (patch.anonKey !== undefined) {
    vaultCache.anonKey = patch.anonKey.trim() || undefined;
  }
  if (patch.databaseUrl !== undefined) {
    vaultCache.databaseUrl = patch.databaseUrl.trim() || undefined;
    setRuntimeDatabaseUrl(vaultCache.databaseUrl ?? null);
  }
  if (patch.edgeLoaderUrl !== undefined) {
    vaultCache.edgeLoaderUrl = patch.edgeLoaderUrl.trim() || undefined;
  }
  if (patch.bucketName !== undefined) {
    vaultCache.bucketName = patch.bucketName.trim() || undefined;
  }
}

export async function hydrateSupabaseRuntimeFromVault(): Promise<void> {
  try {
    const [url, serviceKey, anonKey, dbUrl, edgeUrl, bucket] = await Promise.all([
      fortressStore.getUnsealedIntegrationSecret('supabase', 'SUPABASE_URL'),
      fortressStore.getUnsealedIntegrationSecret('supabase', 'SUPABASE_SERVICE_ROLE_KEY'),
      fortressStore.getUnsealedIntegrationSecret('supabase', 'SUPABASE_ANON_KEY'),
      fortressStore.getUnsealedIntegrationSecret('supabase', 'SUPABASE_DATABASE_URL'),
      fortressStore.getUnsealedIntegrationSecret('supabase', 'NAERO_EDGE_LOADER_URL'),
      fortressStore.getUnsealedIntegrationSecret('supabase', 'SUPABASE_MEDIA_BUCKET'),
    ]);

    setSupabaseRuntimeVaultCache({
      supabaseUrl: url ?? '',
      serviceRoleKey: serviceKey ?? '',
      anonKey: anonKey ?? '',
      databaseUrl: dbUrl ?? '',
      edgeLoaderUrl: edgeUrl ?? '',
      bucketName: bucket ?? '',
    });
  } catch {
    // Non-fatal during cold startup before storage stabilizes
  }
}

export interface SupabaseRuntimeConfig {
  configured: boolean;
  supabaseUrl: string;
  supabaseUrlSource: 'env' | 'vault' | null;
  serviceRoleKey: string;
  hasServiceRoleKey: boolean;
  serviceKeySource: 'env' | 'vault' | null;
  anonKey: string;
  hasAnonKey: boolean;
  edgeLoaderUrl: string;
  bucketName: string;
  projectRef: string | null;
}

export function resolveSupabaseRuntimeConfig(): SupabaseRuntimeConfig {
  const envUrl = (
    process.env['SUPABASE_URL'] ||
    process.env['VITE_SUPABASE_URL'] ||
    process.env['NEXT_PUBLIC_SUPABASE_URL'] ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const envServiceKey = (
    process.env['SUPABASE_SERVICE_ROLE_KEY'] ||
    process.env['SUPABASE_SECRET_KEY'] ||
    ''
  ).trim();
  const envAnonKey = (
    process.env['SUPABASE_ANON_KEY'] ||
    process.env['SUPABASE_PUBLISHABLE_KEY'] ||
    process.env['VITE_SUPABASE_ANON_KEY'] ||
    process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY'] ||
    ''
  ).trim();
  const envEdge = (process.env['NAERO_EDGE_LOADER_URL'] || '').trim();
  const envBucket = (process.env['SUPABASE_MEDIA_BUCKET'] || '').trim();

  const supabaseUrl = envUrl || vaultCache.supabaseUrl || '';
  const serviceRoleKey = envServiceKey || vaultCache.serviceRoleKey || '';
  const anonKey = envAnonKey || vaultCache.anonKey || '';
  const explicitEdge = envEdge || vaultCache.edgeLoaderUrl || '';
  const edgeLoaderUrl =
    explicitEdge || (supabaseUrl ? `${supabaseUrl}/functions/v1/loader` : '');
  const bucketName = envBucket || vaultCache.bucketName || 'naero-media';

  let projectRef: string | null = null;
  if (supabaseUrl) {
    const m = supabaseUrl.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
    if (m?.[1]) projectRef = m[1];
  }
  if (!projectRef) {
    projectRef = getDatabaseDiagnostics().projectRef;
  }

  return {
    configured: Boolean(supabaseUrl && serviceRoleKey),
    supabaseUrl,
    supabaseUrlSource: envUrl ? 'env' : vaultCache.supabaseUrl ? 'vault' : null,
    serviceRoleKey,
    hasServiceRoleKey: Boolean(serviceRoleKey),
    serviceKeySource: envServiceKey ? 'env' : vaultCache.serviceRoleKey ? 'vault' : null,
    anonKey,
    hasAnonKey: Boolean(anonKey),
    edgeLoaderUrl,
    bucketName,
    projectRef,
  };
}

export interface SupabaseConfigSummary {
  configured: boolean;
  supabaseUrl: string;
  hasServiceRoleKey: boolean;
  edgeLoaderUrl: string;
  bucketName: string;
  projectRef: string | null;
}

export function getSupabaseLoaderConfig(): SupabaseConfigSummary {
  const cfg = resolveSupabaseRuntimeConfig();
  return {
    configured: cfg.configured,
    supabaseUrl: cfg.supabaseUrl,
    hasServiceRoleKey: cfg.hasServiceRoleKey,
    edgeLoaderUrl: cfg.edgeLoaderUrl,
    bucketName: cfg.bucketName,
    projectRef: cfg.projectRef,
  };
}

export function getSanitizedSupabaseSettingsSummary() {
  const cfg = resolveSupabaseRuntimeConfig();
  const dbDiag = getDatabaseDiagnostics();
  return {
    configured: cfg.configured,
    hasUrl: Boolean(cfg.supabaseUrl),
    supabaseUrl: cfg.supabaseUrl,
    supabaseUrlSource: cfg.supabaseUrlSource,
    projectRef: cfg.projectRef,
    hasServiceRoleKey: cfg.hasServiceRoleKey,
    serviceKeyPreview: cfg.hasServiceRoleKey ? maskSecretPreview(cfg.serviceRoleKey) : null,
    serviceKeySource: cfg.serviceKeySource,
    hasAnonKey: cfg.hasAnonKey,
    anonKeyPreview: cfg.hasAnonKey ? maskSecretPreview(cfg.anonKey) : null,
    hasDatabaseUrl: dbDiag.configured,
    databaseProvider: dbDiag.provider,
    databaseUrlPreview: dbDiag.maskedUrl,
    databaseSourceEnvVar: dbDiag.sourceEnvVar,
    databasePoolerMode: dbDiag.poolerMode,
    edgeLoaderUrl: cfg.edgeLoaderUrl,
    bucketName: cfg.bucketName,
  };
}

function getRestHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };
}

export async function fetchPublishedLoaderFromSupabase(): Promise<{
  version?: {
    id: string;
    version: string;
    code: string;
    checksum: string;
    publishedAt?: string | null;
  };
  settings?: {
    publicEndpoint?: string;
    requireValidKey?: boolean;
    autoObfuscate?: boolean;
    minLoaderVersion?: string;
    contentType?: string;
  };
} | null> {
  const { supabaseUrl, serviceRoleKey } = resolveSupabaseRuntimeConfig();
  if (!supabaseUrl || !serviceRoleKey) return null;

  try {
    const headers = getRestHeaders(serviceRoleKey);
    const [verRes, setRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/loader_versions?status=eq.published&order=published_at.desc&limit=1`,
        { headers, signal: AbortSignal.timeout(4500) }
      ),
      fetch(`${supabaseUrl}/rest/v1/loader_settings?id=eq.default&limit=1`, {
        headers,
        signal: AbortSignal.timeout(4500),
      }),
    ]);

    let version:
      | {
          id: string;
          version: string;
          code: string;
          checksum: string;
          publishedAt?: string | null;
        }
      | undefined;
    if (verRes.ok) {
      const rows = (await verRes.json()) as Array<{
        id?: string;
        version?: string;
        code?: string;
        checksum?: string;
        published_at?: string | null;
      }>;
      if (rows[0]?.code) {
        version = {
          id: rows[0].id || 'supabase-published',
          version: rows[0].version || '1.0.0',
          code: rows[0].code,
          checksum: rows[0].checksum || '',
          publishedAt: rows[0].published_at || null,
        };
      }
    }

    let settings:
      | {
          publicEndpoint?: string;
          requireValidKey?: boolean;
          autoObfuscate?: boolean;
          minLoaderVersion?: string;
          contentType?: string;
        }
      | undefined;
    if (setRes.ok) {
      const rows = (await setRes.json()) as Array<{
        public_endpoint?: string;
        require_valid_key?: boolean;
        auto_obfuscate?: boolean;
        min_loader_version?: string;
        content_type?: string;
      }>;
      if (rows[0]) {
        settings = {
          publicEndpoint: rows[0].public_endpoint || undefined,
          requireValidKey: Boolean(rows[0].require_valid_key),
          autoObfuscate: rows[0].auto_obfuscate !== false,
          minLoaderVersion: rows[0].min_loader_version || '1.0.0',
          contentType: rows[0].content_type || 'text/plain',
        };
      }
    }

    if (!version && !settings) return null;
    return { version, settings };
  } catch {
    return null;
  }
}

export async function syncLoaderVersionToSupabase(
  record: LoaderVersionRecord
): Promise<{ synced: boolean; error?: string }> {
  const { supabaseUrl, serviceRoleKey } = resolveSupabaseRuntimeConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    return { synced: false, error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured.' };
  }

  try {
    const headers = {
      ...getRestHeaders(serviceRoleKey),
      Prefer: 'resolution=merge-duplicates',
    };

    if (record.status === 'published') {
      await fetch(
        `${supabaseUrl}/rest/v1/loader_versions?status=eq.published&id=neq.${encodeURIComponent(record.id)}`,
        {
          method: 'PATCH',
          headers: getRestHeaders(serviceRoleKey),
          body: JSON.stringify({
            status: 'archived',
            updated_at: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(4500),
        }
      ).catch(() => {});
    }

    const res = await fetch(`${supabaseUrl}/rest/v1/loader_versions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: record.id,
        version: record.version,
        code: record.code,
        notes: record.notes,
        status: record.status,
        checksum: record.checksum,
        author_label: record.authorLabel || 'Admin',
        published_at: record.publishedAt ? new Date(record.publishedAt).toISOString() : null,
        created_at: new Date(record.createdAt).toISOString(),
        updated_at: new Date(record.updatedAt).toISOString(),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { synced: false, error: `Supabase REST (${res.status}): ${text.slice(0, 160)}` };
    }
    return { synced: true };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'Supabase loader version sync failed.',
    };
  }
}

export async function syncLoaderSettingsToSupabase(
  record: LoaderSettingsRecord
): Promise<{ synced: boolean; error?: string }> {
  const { supabaseUrl, serviceRoleKey } = resolveSupabaseRuntimeConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    return { synced: false, error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured.' };
  }

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/loader_settings`, {
      method: 'POST',
      headers: {
        ...getRestHeaders(serviceRoleKey),
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: record.id || 'default',
        public_endpoint: record.publicEndpoint,
        require_valid_key: record.requireValidKey,
        auto_obfuscate: record.autoObfuscate,
        min_loader_version: record.minLoaderVersion,
        content_type: record.contentType,
        updated_at: new Date(record.updatedAt).toISOString(),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { synced: false, error: `Supabase REST (${res.status}): ${text.slice(0, 160)}` };
    }
    return { synced: true };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'Supabase loader settings sync failed.',
    };
  }
}

// ---------------- SUPABASE STORAGE (MEDIA HOST PERSISTENCE) ----------------
export async function ensureSupabaseMediaBucket(): Promise<{
  ok: boolean;
  bucketName: string;
  error?: string;
}> {
  const { configured, supabaseUrl, serviceRoleKey, bucketName } = resolveSupabaseRuntimeConfig();
  if (!configured) {
    return { ok: false, bucketName, error: 'Supabase URL / Service Role Key not configured.' };
  }
  const cacheKey = `${supabaseUrl}::${bucketName}`;
  if (bucketEnsuredForUrl === cacheKey) {
    return { ok: true, bucketName };
  }

  try {
    const getRes = await fetch(
      `${supabaseUrl}/storage/v1/bucket/${encodeURIComponent(bucketName)}`,
      {
        method: 'GET',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: AbortSignal.timeout(5000),
      }
    );

    if (getRes.ok) {
      bucketEnsuredForUrl = cacheKey;
      return { ok: true, bucketName };
    }

    const createRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: getRestHeaders(serviceRoleKey),
      body: JSON.stringify({
        id: bucketName,
        name: bucketName,
        public: false,
        file_size_limit: 104857600,
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (createRes.ok || createRes.status === 409) {
      bucketEnsuredForUrl = cacheKey;
      return { ok: true, bucketName };
    }

    const errText = await createRes.text().catch(() => '');
    return {
      ok: false,
      bucketName,
      error: `Storage bucket init (${createRes.status}): ${errText.slice(0, 140)}`,
    };
  } catch (err) {
    return {
      ok: false,
      bucketName,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase Storage.',
    };
  }
}

export async function uploadMediaFileToSupabaseStorage(
  storedName: string,
  filePath: string,
  mimeType: string
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  const { configured, supabaseUrl, serviceRoleKey, bucketName } = resolveSupabaseRuntimeConfig();
  if (!configured) {
    return { ok: false, error: 'Supabase Storage not configured.' };
  }

  const bucketCheck = await ensureSupabaseMediaBucket();
  if (!bucketCheck.ok) {
    return { ok: false, error: bucketCheck.error };
  }

  try {
    const buffer = await fs.promises.readFile(filePath);
    const objectKey = encodeURIComponent(path.basename(storedName));
    const uploadRes = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucketName)}/${objectKey}`,
      {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': mimeType || 'application/octet-stream',
          'x-upsert': 'true',
          'cache-control': '3600',
        },
        body: buffer,
        signal: AbortSignal.timeout(60_000),
      }
    );

    if (!uploadRes.ok) {
      const txt = await uploadRes.text().catch(() => '');
      return {
        ok: false,
        error: `Supabase Storage upload (${uploadRes.status}): ${txt.slice(0, 160)}`,
      };
    }

    return {
      ok: true,
      storagePath: `${bucketName}/${path.basename(storedName)}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Supabase Storage upload failed.',
    };
  }
}

export async function downloadMediaFileFromSupabaseStorage(
  storedName: string,
  destPath: string
): Promise<boolean> {
  const { configured, supabaseUrl, serviceRoleKey, bucketName } = resolveSupabaseRuntimeConfig();
  if (!configured) return false;

  try {
    const objectKey = encodeURIComponent(path.basename(storedName));
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucketName)}/${objectKey}`,
      {
        method: 'GET',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: AbortSignal.timeout(30_000),
      }
    );

    if (!res.ok) return false;
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    if (buf.length === 0) return false;

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const tmpPath = `${destPath}.dl.part`;
    await fs.promises.writeFile(tmpPath, buf);
    await fs.promises.rename(tmpPath, destPath);
    return true;
  } catch {
    return false;
  }
}

export async function deleteMediaFileFromSupabaseStorage(storedName: string): Promise<boolean> {
  const { configured, supabaseUrl, serviceRoleKey, bucketName } = resolveSupabaseRuntimeConfig();
  if (!configured) return false;

  try {
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucketName)}`,
      {
        method: 'DELETE',
        headers: getRestHeaders(serviceRoleKey),
        body: JSON.stringify({ prefixes: [path.basename(storedName)] }),
        signal: AbortSignal.timeout(8000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function relayPublishedLoaderFromEdge(options: {
  providedKey?: string;
}): Promise<{ ok: boolean; code?: string; protectedHeader?: string | null; status?: number }> {
  const { edgeLoaderUrl } = getSupabaseLoaderConfig();
  if (!edgeLoaderUrl) return { ok: false };
  try {
    const target = options.providedKey
      ? `${edgeLoaderUrl}${edgeLoaderUrl.includes('?') ? '&' : '?'}key=${encodeURIComponent(options.providedKey)}`
      : edgeLoaderUrl;
    const res = await rawHttpGet(
      target,
      {
        'User-Agent': 'Roblox/WinInet',
        ...(options.providedKey ? { 'X-Naero-Key': options.providedKey } : {}),
      },
      5500
    );
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, status: res.status };
    }
    const text = res.body;
    if (!text.trim() || text.trim() === 'return {}') {
      return { ok: false, status: res.status };
    }
    return {
      ok: true,
      status: res.status,
      code: text,
      protectedHeader: res.headers['x-naero-protected'] ?? null,
    };
  } catch {
    return { ok: false };
  }
}

export interface LoaderEndpointDiagnostic {
  name: string;
  target: string;
  ok: boolean;
  status: number | null;
  detail: string;
  latencyMs: number;
}

export async function testSupabaseConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  databaseConnected: boolean;
  restConnected: boolean;
  storageConnected: boolean;
  edgeConnected: boolean;
  latencyMs: number;
  projectRef: string | null;
  checks: LoaderEndpointDiagnostic[];
  error: string | null;
}> {
  const startedAt = Date.now();
  const cfg = resolveSupabaseRuntimeConfig();
  const dbDiag = getDatabaseDiagnostics();
  const checks: LoaderEndpointDiagnostic[] = [];

  // 1. PostgreSQL Pooler / Direct Database check
  const dbProbeStart = Date.now();
  const dbProbe = await probePostgresConnection();
  const dbCheckOk = dbProbe.connected;
  checks.push({
    name: dbDiag.provider === 'supabase' ? 'Supabase PostgreSQL' : 'PostgreSQL Connection',
    target: dbDiag.maskedUrl || 'Not configured',
    ok: dbCheckOk,
    status: dbCheckOk ? 200 : dbProbe.configured ? 503 : null,
    latencyMs: dbProbe.latencyMs ?? Date.now() - dbProbeStart,
    detail: dbCheckOk
      ? `Connected via ${dbDiag.sourceEnvVar || 'DATABASE_URL'} (${dbDiag.poolerMode}${dbDiag.projectRef ? ` · ref ${dbDiag.projectRef}` : ''})`
      : dbProbe.configured
        ? dbProbe.error || 'PostgreSQL connection failed.'
        : 'Set SUPABASE_DATABASE_URL (or DATABASE_URL) in Railway or below.',
  });

  // 2. Supabase REST API & Schema readiness
  let restConnected = false;
  if (cfg.configured) {
    const restStart = Date.now();
    try {
      const headers = getRestHeaders(cfg.serviceRoleKey);
      const res = await fetch(`${cfg.supabaseUrl}/rest/v1/app_settings?select=id&limit=1`, {
        headers,
        signal: AbortSignal.timeout(5500),
      });
      if (res.ok) {
        restConnected = true;
        checks.push({
          name: 'Supabase REST API & Schema',
          target: `${cfg.supabaseUrl}/rest/v1/`,
          ok: true,
          status: res.status,
          latencyMs: Date.now() - restStart,
          detail: 'PostgREST API reachable and Naero schema tables exist.',
        });
      } else {
        const body = await res.text().catch(() => '');
        const needsSchema = res.status === 404 || body.includes('PGRST205') || body.includes('does not exist');
        checks.push({
          name: 'Supabase REST API & Schema',
          target: `${cfg.supabaseUrl}/rest/v1/`,
          ok: false,
          status: res.status,
          latencyMs: Date.now() - restStart,
          detail: needsSchema
            ? 'Connected to Supabase, but schema tables are missing. Run supabase/schema.sql in Supabase SQL Editor or connect SUPABASE_DATABASE_URL.'
            : `HTTP ${res.status}: ${body.slice(0, 140)}`,
        });
      }
    } catch (err) {
      checks.push({
        name: 'Supabase REST API & Schema',
        target: `${cfg.supabaseUrl}/rest/v1/`,
        ok: false,
        status: null,
        latencyMs: Date.now() - restStart,
        detail: err instanceof Error ? err.message : 'REST API request failed.',
      });
    }
  } else {
    checks.push({
      name: 'Supabase REST API & Schema',
      target: 'Not configured',
      ok: false,
      status: null,
      latencyMs: 0,
      detail: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for REST & Storage sync.',
    });
  }

  // 3. Supabase Storage Bucket (Media Host)
  let storageConnected = false;
  if (cfg.configured) {
    const stStart = Date.now();
    const bucketRes = await ensureSupabaseMediaBucket();
    storageConnected = bucketRes.ok;
    checks.push({
      name: `Supabase Storage (${cfg.bucketName})`,
      target: `${cfg.supabaseUrl}/storage/v1/bucket/${cfg.bucketName}`,
      ok: bucketRes.ok,
      status: bucketRes.ok ? 200 : null,
      latencyMs: Date.now() - stStart,
      detail: bucketRes.ok
        ? `Bucket "${cfg.bucketName}" ready for persistent Media Host uploads.`
        : bucketRes.error || 'Storage bucket unavailable.',
    });
  } else {
    checks.push({
      name: `Supabase Storage (${cfg.bucketName})`,
      target: 'Not configured',
      ok: false,
      status: null,
      latencyMs: 0,
      detail: 'Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    });
  }

  // 4. Supabase Edge Function (optional loader relay)
  let edgeConnected = false;
  if (cfg.edgeLoaderUrl) {
    const edgeStart = Date.now();
    try {
      const sep = cfg.edgeLoaderUrl.includes('?') ? '&' : '?';
      const res = await rawHttpGet(`${cfg.edgeLoaderUrl}${sep}format=json`, {}, 5000);
      edgeConnected = res.status >= 200 && res.status < 300;
      checks.push({
        name: 'Supabase Edge Loader',
        target: cfg.edgeLoaderUrl,
        ok: edgeConnected,
        status: res.status,
        latencyMs: Date.now() - edgeStart,
        detail: edgeConnected
          ? 'Edge function responded and is ready for executor delivery.'
          : `HTTP ${res.status} (deploy via: supabase functions deploy loader --no-verify-jwt)`,
      });
    } catch (err) {
      checks.push({
        name: 'Supabase Edge Loader',
        target: cfg.edgeLoaderUrl,
        ok: false,
        status: null,
        latencyMs: Date.now() - edgeStart,
        detail: err instanceof Error ? err.message : 'Edge function unreachable.',
      });
    }
  }

  const configured = Boolean(dbProbe.configured || cfg.configured);
  const connected = Boolean(dbCheckOk || restConnected);
  const totalLatencyMs = Date.now() - startedAt;
  const firstError = checks.find((c) => !c.ok)?.detail ?? null;

  await fortressStore
    .recordIntegrationStatus('supabase', {
      configured,
      connected,
      latencyMs: totalLatencyMs,
      statusMessage: connected
        ? [
            dbCheckOk ? 'PostgreSQL OK' : null,
            restConnected ? 'REST OK' : null,
            storageConnected ? 'Storage OK' : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : firstError || 'Supabase not connected',
      details: {
        projectRef: cfg.projectRef,
        databaseProvider: dbDiag.provider,
        poolerMode: dbDiag.poolerMode,
        databaseConnected: dbCheckOk,
        restConnected,
        storageConnected,
        edgeConnected,
      },
    })
    .catch(() => {});

  return {
    configured,
    connected,
    databaseConnected: dbCheckOk,
    restConnected,
    storageConnected,
    edgeConnected,
    latencyMs: totalLatencyMs,
    projectRef: cfg.projectRef,
    checks,
    error: connected ? null : firstError,
  };
}

export async function runLoaderDiagnostics(options: {
  localPort: number;
  publicEndpoint: string;
  testKey?: string;
}): Promise<{
  supabase: SupabaseConfigSummary;
  checks: LoaderEndpointDiagnostic[];
}> {
  const supa = getSupabaseLoaderConfig();
  const checks: LoaderEndpointDiagnostic[] = [];

  // 1. Test Railway / Local Express /api/loader with authentic executor headers
  const localUrl = `http://127.0.0.1:${options.localPort}/api/loader${
    options.testKey ? `?key=${encodeURIComponent(options.testKey)}` : ''
  }`;
  {
    const start = Date.now();
    try {
      const res = await rawHttpGet(
        localUrl,
        {
          'User-Agent': 'Roblox/WinInet',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(options.testKey ? { 'X-Naero-Key': options.testKey } : {}),
        },
        5000
      );
      const body = res.body;
      const ok = res.status >= 200 && res.status < 300;
      const hasValidLua =
        ok && (body.includes('return ') || body.includes('loadstring') || body.includes('Naero'));
      checks.push({
        name: 'Server Endpoint (/api/loader)',
        target: '/api/loader',
        ok: hasValidLua,
        status: res.status,
        latencyMs: Date.now() - start,
        detail: hasValidLua
          ? `Served ${Buffer.byteLength(body, 'utf8')} bytes (${res.headers['x-naero-protected'] || 'raw'})`
          : `HTTP ${res.status}: ${body.slice(0, 120)}`,
      });
    } catch (err) {
      checks.push({
        name: 'Server Endpoint (/api/loader)',
        target: '/api/loader',
        ok: false,
        status: null,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : 'Request failed',
      });
    }
  }

  // 2. Test Supabase REST tables if configured
  if (supa.configured) {
    const start = Date.now();
    const fetched = await fetchPublishedLoaderFromSupabase();
    checks.push({
      name: 'Supabase REST (loader_versions)',
      target: `${supa.supabaseUrl}/rest/v1/loader_versions`,
      ok: Boolean(fetched?.version?.code),
      status: fetched ? 200 : 404,
      latencyMs: Date.now() - start,
      detail: fetched?.version
        ? `Synced published v${fetched.version.version} (${fetched.version.checksum.slice(0, 8)})`
        : 'No published loader row found in Supabase loader_versions yet (publish/save to sync).',
    });
  } else {
    checks.push({
      name: 'Supabase REST (loader_versions)',
      target: 'Not configured',
      ok: false,
      status: null,
      latencyMs: 0,
      detail: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment variables or Admin Vault.',
    });
  }

  // 3. Test Supabase Edge Function URL if available
  const edgeTarget =
    supa.edgeLoaderUrl ||
    (options.publicEndpoint.includes('supabase.co/functions') ? options.publicEndpoint : '');
  if (edgeTarget) {
    const start = Date.now();
    try {
      const targetWithKey = options.testKey
        ? `${edgeTarget}${edgeTarget.includes('?') ? '&' : '?'}key=${encodeURIComponent(options.testKey)}`
        : edgeTarget;
      const res = await rawHttpGet(
        targetWithKey,
        {
          'User-Agent': 'Roblox/WinInet',
          ...(options.testKey ? { 'X-Naero-Key': options.testKey } : {}),
        },
        6000
      );
      const body = res.body;
      const ok = res.status >= 200 && res.status < 300 && body.trim().length > 20;
      checks.push({
        name: 'Supabase Edge Function',
        target: edgeTarget,
        ok,
        status: res.status,
        latencyMs: Date.now() - start,
        detail: ok
          ? `Edge function responded (${Buffer.byteLength(body, 'utf8')} bytes, ${res.headers['x-naero-protected'] || 'ok'})`
          : `HTTP ${res.status}: ${body.slice(0, 120)}`,
      });
    } catch (err) {
      checks.push({
        name: 'Supabase Edge Function',
        target: edgeTarget,
        ok: false,
        status: null,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : 'Edge request failed',
      });
    }
  } else {
    checks.push({
      name: 'Supabase Edge Function',
      target: 'Not set',
      ok: false,
      status: null,
      latencyMs: 0,
      detail: 'Set NAERO_EDGE_LOADER_URL or Public / Supabase Edge Loader URL to test Edge delivery.',
    });
  }

  return { supabase: supa, checks };
}
