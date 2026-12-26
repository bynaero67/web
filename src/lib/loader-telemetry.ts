import crypto from 'node:crypto';
import type { Request } from 'express';

export type LoaderMetricsRange = '1h' | '24h' | '7d' | '30d';

export const LOADER_ACTIVE_WINDOW_MS = 45_000;
const MAX_TRACKED_SESSIONS = 50_000;
const PRUNE_INTERVAL_MS = 10_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const MAX_MINUTE_BUCKETS = 1_500; // ~25 hours
const MAX_HOUR_BUCKETS = 744; // ~31 days

const PROCESS_SALT = crypto.randomBytes(16).toString('hex');

const activeSessions = new Map<string, number>();
const minutePeakUsers = new Map<number, number>();
const hourPeakUsers = new Map<number, number>();

let lastPruneAt = 0;

function pruneExpiredSessions(now: number, force = false): void {
  if (!force && now - lastPruneAt < PRUNE_INTERVAL_MS && activeSessions.size < MAX_TRACKED_SESSIONS) {
    return;
  }
  lastPruneAt = now;
  const cutoff = now - LOADER_ACTIVE_WINDOW_MS;
  for (const [sessionId, lastSeen] of activeSessions.entries()) {
    if (lastSeen < cutoff) {
      activeSessions.delete(sessionId);
    }
  }
  // Hard cap protection against unbounded memory usage under flood conditions
  if (activeSessions.size > MAX_TRACKED_SESSIONS) {
    const overflow = activeSessions.size - MAX_TRACKED_SESSIONS;
    let removed = 0;
    for (const key of activeSessions.keys()) {
      activeSessions.delete(key);
      removed += 1;
      if (removed >= overflow) break;
    }
  }

  // Bound historical ring maps
  if (minutePeakUsers.size > MAX_MINUTE_BUCKETS) {
    const minCutoff = now - MAX_MINUTE_BUCKETS * MINUTE_MS;
    for (const ts of minutePeakUsers.keys()) {
      if (ts < minCutoff) minutePeakUsers.delete(ts);
    }
  }
  if (hourPeakUsers.size > MAX_HOUR_BUCKETS) {
    const hourCutoff = now - MAX_HOUR_BUCKETS * HOUR_MS;
    for (const ts of hourPeakUsers.keys()) {
      if (ts < hourCutoff) hourPeakUsers.delete(ts);
    }
  }
}

function recordActiveCountSample(now: number, count: number): void {
  const minuteKey = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  const prevMin = minutePeakUsers.get(minuteKey) ?? 0;
  if (count > prevMin) minutePeakUsers.set(minuteKey, count);

  const hourKey = Math.floor(now / HOUR_MS) * HOUR_MS;
  const prevHour = hourPeakUsers.get(hourKey) ?? 0;
  if (count > prevHour) hourPeakUsers.set(hourKey, count);
}

function deriveAnonymousSessionId(req: Request, keyHint?: string): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.socket?.remoteAddress ||
    'unknown';
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const keyScope = keyHint ? keyHint.slice(0, 64) : '';
  return crypto
    .createHash('sha256')
    .update(`${PROCESS_SALT}|${rawIp}|${ua}|${keyScope}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * Marks an executor session as currently active using an ephemeral salted hash.
 * Raw IPs, user agents, and license keys are never persisted or exposed.
 */
export function recordLoaderHeartbeat(req: Request, keyHint?: string): void {
  const now = Date.now();
  const sessionId = deriveAnonymousSessionId(req, keyHint);
  activeSessions.set(sessionId, now);
  pruneExpiredSessions(now);
  recordActiveCountSample(now, activeSessions.size);
}

export function getActiveLoaderCount(): number {
  const now = Date.now();
  pruneExpiredSessions(now, true);
  const count = activeSessions.size;
  if (count > 0) {
    recordActiveCountSample(now, count);
  }
  return count;
}

export function getPeakActiveUsersInWindow(startMs: number, endMs: number, useMinuteResolution: boolean): number {
  const now = Date.now();
  const currentActive = getActiveLoaderCount();
  let peak = now >= startMs && now < endMs ? currentActive : 0;

  if (useMinuteResolution) {
    const firstKey = Math.floor(startMs / MINUTE_MS) * MINUTE_MS;
    const lastKey = Math.floor(Math.max(startMs, endMs - 1) / MINUTE_MS) * MINUTE_MS;
    for (let ts = firstKey; ts <= lastKey; ts += MINUTE_MS) {
      const val = minutePeakUsers.get(ts);
      if (val && val > peak) peak = val;
    }
    return peak;
  }

  // Prefer hourly buckets for multi-hour/day windows
  const firstHour = Math.floor(startMs / HOUR_MS) * HOUR_MS;
  const lastHour = Math.floor(Math.max(startMs, endMs - 1) / HOUR_MS) * HOUR_MS;
  for (let ts = firstHour; ts <= lastHour; ts += HOUR_MS) {
    const val = hourPeakUsers.get(ts);
    if (val && val > peak) peak = val;
  }
  return peak;
}

export function parseLoaderMetricsRange(raw: unknown): LoaderMetricsRange {
  if (raw === '1h' || raw === '24h' || raw === '7d' || raw === '30d') return raw;
  return '24h';
}

export function getLoaderMetricsRangeConfig(range: LoaderMetricsRange): {
  spanMs: number;
  bucketCount: number;
  mode: 'minute' | 'hour' | 'day';
} {
  switch (range) {
    case '1h':
      return { spanMs: HOUR_MS, bucketCount: 12, mode: 'minute' };
    case '7d':
      return { spanMs: 7 * 24 * HOUR_MS, bucketCount: 14, mode: 'day' };
    case '30d':
      return { spanMs: 30 * 24 * HOUR_MS, bucketCount: 30, mode: 'day' };
    case '24h':
    default:
      return { spanMs: 24 * HOUR_MS, bucketCount: 24, mode: 'hour' };
  }
}
