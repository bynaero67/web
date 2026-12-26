import crypto from 'node:crypto';
import { OBFUSCATOR_ENGINE_VERSION } from './obfuscator/config.ts';

// Process-wide signing key: always prefers LOADER_SIGNING_SECRET env var,
// falls back to an in-memory random 256-bit key so no secret is ever hardcoded.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getSigningKey(): { key: Buffer; mode: 'configured-env' | 'ephemeral-session' } {
  const configured = process.env.LOADER_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return {
      key: crypto.createHash('sha256').update(configured, 'utf8').digest(),
      mode: 'configured-env',
    };
  }
  return {
    key: EPHEMERAL_FALLBACK_KEY,
    mode: 'ephemeral-session',
  };
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hmacSha256Hex(message: string): { signature: string; mode: 'configured-env' | 'ephemeral-session' } {
  const { key, mode } = getSigningKey();
  const signature = crypto.createHmac('sha256', key).update(message, 'utf8').digest('hex');
  return { signature, mode };
}

export interface LoaderManifest {
  schemaVersion: number;
  product: 'naero-loader';
  version: string;
  minLoaderVersion: string;
  requireValidKey: boolean;
  autoObfuscate: boolean;
  obfuscatorEngine: string;
  obfuscatorVersion: string;
  payloadSha256: string | null;
  checksum: string | null;
  endpointUrl: string;
  issuedAt: string;
  algorithm: 'HMAC-SHA256';
  signatureMode: 'configured-env' | 'ephemeral-session';
  signature: string;
}

export function buildLoaderManifest(input: {
  version: string;
  minLoaderVersion: string;
  requireValidKey: boolean;
  autoObfuscate: boolean;
  checksum: string | null;
  sourceCode?: string;
  endpointUrl: string;
}): LoaderManifest {
  const issuedAt = new Date().toISOString();
  const payloadSha256 =
    typeof input.sourceCode === 'string' && input.sourceCode.length > 0
      ? sha256Hex(input.sourceCode)
      : null;

  const canonical = [
    'naero-loader',
    'v1',
    input.version,
    input.minLoaderVersion,
    input.requireValidKey ? '1' : '0',
    input.autoObfuscate ? '1' : '0',
    payloadSha256 || input.checksum || 'none',
    input.endpointUrl,
    issuedAt,
  ].join('|');

  const { signature, mode } = hmacSha256Hex(canonical);

  return {
    schemaVersion: 1,
    product: 'naero-loader',
    version: input.version,
    minLoaderVersion: input.minLoaderVersion,
    requireValidKey: input.requireValidKey,
    autoObfuscate: input.autoObfuscate,
    obfuscatorEngine: 'naero-luau-ast',
    obfuscatorVersion: OBFUSCATOR_ENGINE_VERSION,
    payloadSha256,
    checksum: input.checksum,
    endpointUrl: input.endpointUrl,
    issuedAt,
    algorithm: 'HMAC-SHA256',
    signatureMode: mode,
    signature,
  };
}

const NONCE_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function sanitizeValidationNonce(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!NONCE_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function signValidationReceipt(input: {
  valid: boolean;
  status: string;
  tier: string | null;
  expiresAt: string | null;
  nonce: string | null;
  loaderVersion: string | null;
  serverTime: string;
}): { integrityToken: string; algorithm: 'HMAC-SHA256' } {
  const canonical = [
    input.valid ? '1' : '0',
    input.status,
    input.tier || '',
    input.expiresAt || '',
    input.nonce || '',
    input.loaderVersion || '',
    input.serverTime,
  ].join('|');
  const { signature } = hmacSha256Hex(canonical);
  return {
    integrityToken: signature,
    algorithm: 'HMAC-SHA256',
  };
}
