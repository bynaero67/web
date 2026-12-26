const crypto = require('node:crypto');

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashVerificationCode(userId, code) {
  return crypto
    .createHash('sha256')
    .update(`${String(userId).trim()}:${String(code).trim()}`)
    .digest('hex');
}

function timingSafeHexEqual(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomKeySegment(length) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += KEY_ALPHABET[crypto.randomInt(0, KEY_ALPHABET.length)];
  }
  return out;
}

function generateLicenseKey(prefix = 'NR') {
  const cleanPrefix = String(prefix || 'NR')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10) || 'NR';
  return `${cleanPrefix}-${randomKeySegment(2)}-${randomKeySegment(3)}-${randomKeySegment(2)}`;
}

function maskKey(rawKey) {
  const s = String(rawKey || '').trim().toUpperCase();
  const parts = s.split('-');
  if (parts.length >= 4) {
    const seg1 = parts[1].length > 1 ? `${parts[1][0]}${'*'.repeat(parts[1].length - 1)}` : '*';
    const mid = parts
      .slice(2, -1)
      .map((seg) => '*'.repeat(Math.max(1, seg.length)))
      .join('-');
    const last = parts[parts.length - 1];
    const lastMasked = last.length > 1 ? `${'*'.repeat(last.length - 1)}${last.slice(-1)}` : '*';
    return `${parts[0]}-${seg1}-${mid}-${lastMasked}`;
  }
  if (parts.length >= 3) {
    return `${parts[0]}-****-${parts[parts.length - 1]}`;
  }
  if (s.length <= 6) return '****';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

module.exports = {
  generateSixDigitCode,
  hashVerificationCode,
  timingSafeHexEqual,
  generateLicenseKey,
  maskKey,
};
