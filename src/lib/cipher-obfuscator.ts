import crypto from 'node:crypto';
import { SeededRng } from './obfuscator/prng.ts';
import type { IntegrityMode } from './obfuscator/types.ts';

export type CipherPreset = 'standard' | 'high' | 'extreme';

export interface CipherOptions {
  preset?: CipherPreset;
  version?: string;
  includeAsciiBanner?: boolean;
  robloxGuard?: boolean;
  stripComments?: boolean;
  controlFlowFlattening?: boolean;
  opaquePredicates?: boolean;
  antiTamper?: boolean;
  integrityMode?: IntegrityMode;
  shardCount?: number;
  watermark?: string;
  rng?: SeededRng;
}

export interface DualLaneIntegrityParams {
  seedA: number;
  mulA: number;
  modA: number;
  seedB: number;
  mulB: number;
  modB: number;
}

export interface DualLaneDigest {
  laneA: number;
  laneB: number;
  entangleByte: number;
}

export interface CipherResult {
  code: string;
  preset: CipherPreset;
  checksum: string;
  originalBytes: number;
  obfuscatedBytes: number;
  layersApplied: string[];
  integrityMode: IntegrityMode;
  integrityMeta: {
    payloadBytes: number;
    shardCount: number;
    laneA: number;
    laneB: number;
    padChar: string;
    loopStyle: 'while' | 'repeat';
  };
}

// Guaranteed exact under IEEE-754 53-bit doubles when mul < 2048:
// max intermediate = mod * mul + 255 < 2^31 * 2^11 = 2^42 << 2^53.
const MOD_A = 2147483647; // Mersenne prime 2^31 - 1
const MOD_B = 2147483629; // Largest prime below 2^31 - 1

export function computeDualLaneDigest(
  bytes: Uint8Array,
  params: DualLaneIntegrityParams
): DualLaneDigest {
  // Exact 53-bit double arithmetic matching Luau/Lua 5.1-5.4 identically
  let a = params.seedA;
  let b = params.seedB;
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i];
    const x = a ^ v; // both < 2^31, exact in bit32 / Lua fallback xor
    a = (x * params.mulA + (i + 1)) % params.modA;
    b = (b * params.mulB + v + (i + 1) * 3) % params.modB;
  }
  const entangleByte = ((a % 251) ^ (b % 239)) & 0xff;
  return { laneA: a, laneB: b, entangleByte };
}

function makeConfusedIdent(used: Set<string>, rng: SeededRng, minLen = 5, maxLen = 10): string {
  const headChars = ['_0x', '_lI', '_Il', '_O0', '_1l', '_x0'];
  const tailChars = 'lI10Oo_xXaAbBcCdDeEfF23456789';
  let ident = '';
  let guard = 0;
  do {
    guard++;
    const prefix = rng.pick(headChars);
    const targetLen = rng.int(minLen, maxLen);
    let body = '';
    for (let i = 0; i < targetLen; i++) {
      body += tailChars[rng.int(0, tailChars.length - 1)];
    }
    ident = `${prefix}${body}`;
    if (guard > 200) ident = `_n${guard}_${rng.int(1000, 9999)}`;
  } while (used.has(ident));
  used.add(ident);
  return ident;
}

function obfuscateNumberExpr(n: number, complexity: 1 | 2 | 3, rng: SeededRng): string {
  const shape = rng.int(0, complexity === 1 ? 1 : complexity === 2 ? 3 : 5);
  if (shape === 0) {
    const k = rng.int(17, 240);
    return `(${n + k}-${k})`;
  }
  if (shape === 1) {
    const k = rng.int(13, 199);
    return `(${k + n}-${k})`;
  }
  if (shape === 2) {
    const a = rng.int(11, 199);
    const b = rng.int(7, 149);
    return `(${n + a - b}-${a}+${b})`;
  }
  if (shape === 3) {
    const a = rng.int(13, 89);
    const b = rng.int(3, 17);
    const offset = n - a * b;
    return offset >= 0 ? `(${a}*${b}+${offset})` : `(${a}*${b}-${Math.abs(offset)})`;
  }
  if (shape === 4) {
    const d = rng.int(2, 9);
    const r = rng.int(1, 23);
    return `((${n * d + r}-${r})/${d})`;
  }
  const x = rng.int(7, 61);
  const y = rng.int(5, 19);
  const z = n + x - x * y;
  return `(${x}*${y}-${x}${z >= 0 ? `+${z}` : z})`;
}

function makeVariedOpaqueFalse(rng: SeededRng): string {
  const n = rng.int(17, 211);
  const m = rng.int(11, 97);
  const choice = rng.int(0, 4);
  if (choice === 0) return `((${n}*${n}+${n})%2~=0)`;
  if (choice === 1) return `((${n}*${n}+${m})<${m})`;
  if (choice === 2) return `((${n}-${n})~=(${m}-${m}))`;
  if (choice === 3) return `(((${n}*3)%3)~=0)`;
  return `((${n}+${m})==${n})`;
}

/**
 * Lexer-aware Lua / Luau comment & blank-line stripper.
 * Preserves strings ("...", '...', [[...]], [=[...]=]) intact.
 */
export function stripLuaComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;

  const matchLongBracket = (pos: number): number => {
    if (source[pos] !== '[') return -1;
    let eq = 0;
    let p = pos + 1;
    while (p < len && source[p] === '=') {
      eq++;
      p++;
    }
    if (p < len && source[p] === '[') return eq;
    return -1;
  };

  const findClosingBracket = (startPos: number, eqCount: number): number => {
    let p = startPos;
    while (p < len) {
      if (source[p] === ']') {
        let eq = 0;
        let q = p + 1;
        while (q < len && source[q] === '=' && eq < eqCount) {
          eq++;
          q++;
        }
        if (eq === eqCount && q < len && source[q] === ']') return q + 1;
      }
      p++;
    }
    return len;
  };

  while (i < len) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = source[i];
        out += c;
        i++;
        if (c === '\\' && i < len) {
          out += source[i];
          i++;
          continue;
        }
        if (c === quote) break;
      }
      continue;
    }
    if (ch === '[') {
      const eq = matchLongBracket(i);
      if (eq >= 0) {
        const endPos = findClosingBracket(i + eq + 2, eq);
        out += source.slice(i, endPos);
        i = endPos;
        continue;
      }
    }
    if (ch === '-' && i + 1 < len && source[i + 1] === '-') {
      const eq = matchLongBracket(i + 2);
      if (eq >= 0) {
        const endPos = findClosingBracket(i + 2 + eq + 2, eq);
        out += source.slice(i, endPos).includes('\n') ? '\n' : ' ';
        i = endPos;
        continue;
      }
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    out += ch;
    i++;
  }

  return out
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

const RADIX64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const PAD_CANDIDATES = ['~', '-', '_', '.', '!', ':', ';', '*', '@', '|'];

function encodeWithCustomAlphabet(
  bytes: Uint8Array,
  shuffledAlphabet: string,
  padChar: string
): string {
  const groups = Math.ceil(bytes.length / 3);
  const out = new Uint8Array(groups * 4);
  const padCode = padChar.charCodeAt(0);
  let pos = 0;
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    out[pos++] = shuffledAlphabet.charCodeAt((triple >> 18) & 0x3f);
    out[pos++] = shuffledAlphabet.charCodeAt((triple >> 12) & 0x3f);
    out[pos++] = hasB1 ? shuffledAlphabet.charCodeAt((triple >> 6) & 0x3f) : padCode;
    out[pos++] = hasB2 ? shuffledAlphabet.charCodeAt(triple & 0x3f) : padCode;
  }
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength).toString('ascii');
}

export function buildNaeroAsciiBanner(version = '1.0.0', watermark?: string): string {
  const cleanVer =
    version
      .replace(/^v/i, '')
      .replace(/\]\]/g, '')
      .trim() || '1.0.0';
  const subtitle = `v${cleanVer} | naero.cyou`;
  const artWidth = 44;
  const pad = Math.max(0, Math.floor((artWidth - subtitle.length) / 2));
  const centeredSub = `${' '.repeat(pad)}${subtitle}`;
  const lines = [
    '--[[',
    ' ███▄    █  ▄▄▄      ▓█████  ██▀███   ▒█████',
    ' ██ ▀█   █ ▒████▄    ▓█   ▀ ▓██ ▒ ██▒▒██▒  ██▒',
    '▓██  ▀█ ██▒▒██  ▀█▄  ▒███   ▓██ ░▄█ ▒▒██░  ██▒',
    '▓██▒  ▐▌██▒░██▄▄▄▄██ ▒▓█  ▄ ▒██▀▀█▄  ▒██   ██░',
    '▒██░   ▓██░ ▓█   ▓██▒░▒████▒░██▓ ▒██▒░ ████▓▒░',
    '░ ▒░   ▒ ▒  ▒▒   ▓▒█░░░ ▒░ ░░ ▒▓ ░▒▓░░ ▒░▒░▒░',
    `  ${centeredSub}`,
  ];
  const extra = watermark?.replace(/\]\]/g, '').trim();
  if (extra && extra !== 'Protected by Naero Cipher Engine') {
    const extraPad = Math.max(0, Math.floor((artWidth - extra.length) / 2));
    lines.push(`  ${' '.repeat(extraPad)}${extra}`);
  }
  lines.push(']]');
  return lines.join('\n');
}

/**
 * Naero Staged Envelope Runtime v3.0.
 *
 * Security upgrades over legacy v1 (fetched__8__cff34853.lua):
 * - Deterministic when passed a SeededRng (fixes non-reproducible Extreme builds).
 * - Replaces static 19790521/131 rolling checksum with per-build randomized dual-lane
 *   integrity digests (Lane A XOR-multiply + Lane B position-weighted prime mix).
 * - Supports keystream-entangled integrity so patching the guard branch alone cannot
 *   reconstruct valid source.
 * - Replaces static Base64 '=' (61) padding with a randomized non-alphabet pad byte.
 * - Per-shard manifest length validation + immediate shard clearing during decode.
 * - Varied dispatch loop styles (`while` vs `repeat..until`) with wide non-sequential
 *   masked states and varied algebraic opaque predicates.
 * - Aggressive cleanup of intermediate tables before chunk execution + safe `pcall` error handling.
 *
 * NOTE: As with any client-side Luau `loadstring` envelope, the reconstructed source must
 * exist momentarily in memory at compile time. Use `runtimeMode: 'ast_direct'` to avoid
 * `loadstring` completely, or host sensitive logic server-side.
 */
export function obfuscateWithCipher(sourceCode: string, options: CipherOptions = {}): CipherResult {
  const rng = options.rng ?? new SeededRng();
  const preset: CipherPreset = options.preset ?? 'extreme';
  const version = options.version?.trim() || '1.0.0';
  const includeAsciiBanner = options.includeAsciiBanner ?? true;
  const robloxGuard = options.robloxGuard ?? false;
  const stripComments = options.stripComments ?? true;
  const controlFlowFlattening = options.controlFlowFlattening ?? preset !== 'standard';
  const opaquePredicates = options.opaquePredicates ?? preset !== 'standard';
  const integrityMode: IntegrityMode =
    options.integrityMode ??
    (options.antiTamper === false ? 'off' : preset === 'extreme' ? 'entangled' : 'standard');
  const requestedShards =
    options.shardCount ?? (preset === 'extreme' ? 6 : preset === 'high' ? 4 : 2);
  const shardCount = Math.max(1, Math.min(12, requestedShards));

  const originalBytes = Buffer.byteLength(sourceCode, 'utf8');
  const prepared = stripComments ? stripLuaComments(sourceCode) : sourceCode;
  const payloadSource = prepared.length > 0 ? prepared : 'return nil';
  const rawBytes = Buffer.from(payloadSource, 'utf8');

  // Layer 1: Bijective 256-byte S-Box (seeded)
  const sbox = rng.shuffle(Array.from({ length: 256 }, (_, idx) => idx));
  const invSbox = new Array<number>(256);
  for (let i = 0; i < 256; i++) {
    invSbox[sbox[i]] = i;
  }
  const sboxBias = rng.int(29, 211);

  // Layer 2: Randomized keystream parameters
  const keyLen = preset === 'extreme' ? 28 : preset === 'high' ? 18 : 12;
  const keyBytes = Array.from({ length: keyLen }, () => rng.int(19, 241));
  const keyBias = rng.int(13, 127);
  const multiplier = rng.oddInt(7, 89);
  const basePrev = rng.int(17, 233);

  // Pre-generate dual-lane integrity parameters so we can encrypt cleanly with optional entanglement
  const integrityParams: DualLaneIntegrityParams = {
    seedA: rng.int(100003, 999983),
    mulA: rng.oddInt(37, 1999),
    modA: MOD_A,
    seedB: rng.int(200009, 999979),
    mulB: rng.oddInt(41, 1997),
    modB: MOD_B,
  };

  // For entangled mode, compute the ciphertext first using a temporary IV derived from the
  // randomized integrity salt, wait — ciphertext depends on IV, and digest depends on ciphertext!
  // So we encrypt plaintext -> S-box -> ciphertext with `basePrev`, compute dual-lane digest
  // over the ciphertext, and then during decryption: `prev` is derived at runtime as
  // `((storedMaskedPrev) ^ entangleByte)` so the stored IV is masked by the real digest!
  const encrypted = new Uint8Array(rawBytes.length);
  let prev = basePrev;
  for (let i = 0; i < rawBytes.length; i++) {
    const sub = sbox[rawBytes[i]];
    const kVal = keyBytes[i % keyLen];
    const stream = (kVal + (i + 1) * multiplier + prev) & 0xff;
    const cipherByte = (sub ^ stream) & 0xff;
    encrypted[i] = cipherByte;
    prev = cipherByte;
  }

  const digest = computeDualLaneDigest(encrypted, integrityParams);
  const maskedInitPrev =
    integrityMode === 'entangled' ? (basePrev ^ digest.entangleByte) & 0xff : basePrev;

  // Layer 3: Shuffled Radix-64 Alphabet with randomized non-standard padding byte
  const shuffledAlphabet = rng.shuffle(RADIX64_ALPHABET.split('')).join('');
  const padChar = rng.pick(PAD_CANDIDATES);
  const padByte = padChar.charCodeAt(0);
  const encodedPayload = encodeWithCustomAlphabet(encrypted, shuffledAlphabet, padChar);

  // Split encoded payload into shards, track exact expected lengths, shuffle table order
  const actualShards = Math.min(shardCount, Math.max(1, Math.floor(encodedPayload.length / 4)));
  const chunkLen = Math.ceil(encodedPayload.length / actualShards);
  const shards: Array<{ order: number; data: string; len: number }> = [];
  for (let s = 0; s < actualShards; s++) {
    const slice = encodedPayload.slice(s * chunkLen, (s + 1) * chunkLen);
    shards.push({
      order: s + 1,
      data: slice,
      len: slice.length,
    });
  }
  const shuffledShards = rng.shuffle(shards);

  // Allocate collision-free obfuscated Lua identifiers using seeded RNG
  const used = new Set<string>();
  const id = {
    env: makeConfusedIdent(used, rng),
    bxor: makeConfusedIdent(used, rng),
    inv: makeConfusedIdent(used, rng),
    invSrc: makeConfusedIdent(used, rng),
    keyTbl: makeConfusedIdent(used, rng),
    keyRaw: makeConfusedIdent(used, rng),
    alpha: makeConfusedIdent(used, rng),
    alphaMap: makeConfusedIdent(used, rng),
    shards: makeConfusedIdent(used, rng),
    lens: makeConfusedIdent(used, rng),
    shardBuf: makeConfusedIdent(used, rng),
    bytes: makeConfusedIdent(used, rng),
    out: makeConfusedIdent(used, rng),
    prev: makeConfusedIdent(used, rng),
    state: makeConfusedIdent(used, rng),
    exitState: makeConfusedIdent(used, rng),
    laneA: makeConfusedIdent(used, rng),
    laneB: makeConfusedIdent(used, rng),
    entangle: makeConfusedIdent(used, rng),
    decoyFn: makeConfusedIdent(used, rng),
    decoyTbl: makeConfusedIdent(used, rng),
    runner: makeConfusedIdent(used, rng),
    err: makeConfusedIdent(used, rng),
    loader: makeConfusedIdent(used, rng),
    okFlag: makeConfusedIdent(used, rng),
    byteFn: makeConfusedIdent(used, rng),
    charFn: makeConfusedIdent(used, rng),
    concatFn: makeConfusedIdent(used, rng),
    lenFn: makeConfusedIdent(used, rng),
    pcallFn: makeConfusedIdent(used, rng),
    keyLen: makeConfusedIdent(used, rng),
    i: makeConfusedIdent(used, rng),
    idx: makeConfusedIdent(used, rng),
    v: makeConfusedIdent(used, rng),
    a: makeConfusedIdent(used, rng),
    b: makeConfusedIdent(used, rng),
    r: makeConfusedIdent(used, rng),
    p: makeConfusedIdent(used, rng),
    ra: makeConfusedIdent(used, rng),
    rb: makeConfusedIdent(used, rng),
    b0: makeConfusedIdent(used, rng),
    b1: makeConfusedIdent(used, rng),
    b2: makeConfusedIdent(used, rng),
    b3: makeConfusedIdent(used, rng),
    val: makeConfusedIdent(used, rng),
    n: makeConfusedIdent(used, rng),
    c1: makeConfusedIdent(used, rng),
    c2: makeConfusedIdent(used, rng),
    c3: makeConfusedIdent(used, rng),
    ks: makeConfusedIdent(used, rng),
    ch: makeConfusedIdent(used, rng),
    seg: makeConfusedIdent(used, rng),
    pad: makeConfusedIdent(used, rng),
  };

  const exprComplexity: 1 | 2 | 3 = preset === 'extreme' ? 3 : preset === 'high' ? 2 : 1;

  // Mask invSbox & keyBytes with per-build randomized offsets
  const invEntries = invSbox.map((v) => String((v + sboxBias) % 256)).join(',');
  const keyEntries = keyBytes
    .map((v) => obfuscateNumberExpr((v + keyBias) % 256, exprComplexity, rng))
    .join(',');

  // Split alphabet into 4–5 randomized segments
  const cut1 = rng.int(11, 16);
  const cut2 = cut1 + rng.int(11, 16);
  const cut3 = cut2 + rng.int(11, 16);
  const alphaExpr = `"${shuffledAlphabet.slice(0, cut1)}".."${shuffledAlphabet.slice(cut1, cut2)}".."${shuffledAlphabet.slice(cut2, cut3)}".."${shuffledAlphabet.slice(cut3)}"`;

  const shardEntries = shuffledShards
    .map((s) => `[${obfuscateNumberExpr(s.order, exprComplexity, rng)}]="${s.data}"`)
    .join(',');
  const lenEntries = shuffledShards
    .map((s) => `[${obfuscateNumberExpr(s.order, exprComplexity, rng)}]=${obfuscateNumberExpr(s.len, exprComplexity, rng)}`)
    .join(',');

  // Wide non-sequential randomized state values + state mask offset
  const statePool = new Set<number>();
  const pickState = (): number => {
    let s: number;
    do {
      s = rng.int(1100, 9899);
    } while (statePool.has(s));
    statePool.add(s);
    return s;
  };
  const ST_INIT = pickState();
  const ST_DECODE = pickState();
  const ST_VERIFY = pickState();
  const ST_DECRYPT = pickState();
  const ST_EXEC = pickState();
  const ST_EXIT = pickState();
  const stateMask = rng.int(211, 797);
  const encState = (s: number) => `(${s + stateMask}-${stateMask})`;

  const loopStyle: 'while' | 'repeat' = rng.int(0, 1) === 0 ? 'while' : 'repeat';

  const opaqueGuard = opaquePredicates
    ? `local ${id.decoyTbl}={${rng.int(10, 99)},${rng.int(10, 99)},${rng.int(10, 99)}} local function ${id.decoyFn}() return ${makeVariedOpaqueFalse(rng)} end if ${id.decoyFn}() then ${id.decoyTbl}[1]=${rng.int(1, 9)} return nil end`
    : '';

  // Dual-lane integrity verification Lua snippet
  const verifyLua =
    integrityMode === 'off'
      ? `if #${id.bytes}~=${obfuscateNumberExpr(encrypted.length, exprComplexity, rng)} then return nil, "naero: payload length mismatch" end`
      : integrityMode === 'standard'
        ? `local ${id.laneA}=${obfuscateNumberExpr(integrityParams.seedA, exprComplexity, rng)} local ${id.laneB}=${obfuscateNumberExpr(integrityParams.seedB, exprComplexity, rng)} for ${id.i}=1,#${id.bytes} do local ${id.v}=${id.bytes}[${id.i}] ${id.laneA}=(${id.bxor}(${id.laneA},${id.v})*${obfuscateNumberExpr(integrityParams.mulA, exprComplexity, rng)}+${id.i})%${MOD_A} ${id.laneB}=(${id.laneB}*${obfuscateNumberExpr(integrityParams.mulB, exprComplexity, rng)}+${id.v}+${id.i}*3)%${MOD_B} end if #${id.bytes}~=${obfuscateNumberExpr(encrypted.length, exprComplexity, rng)} or ${id.laneA}~=${digest.laneA} or ${id.laneB}~=${digest.laneB} then return nil, "naero: integrity verification failed" end`
        : // Entangled mode: derives `entangle` byte from actual runtime digest AND mixes into initial IV
          `local ${id.laneA}=${obfuscateNumberExpr(integrityParams.seedA, exprComplexity, rng)} local ${id.laneB}=${obfuscateNumberExpr(integrityParams.seedB, exprComplexity, rng)} for ${id.i}=1,#${id.bytes} do local ${id.v}=${id.bytes}[${id.i}] ${id.laneA}=(${id.bxor}(${id.laneA},${id.v})*${obfuscateNumberExpr(integrityParams.mulA, exprComplexity, rng)}+${id.i})%${MOD_A} ${id.laneB}=(${id.laneB}*${obfuscateNumberExpr(integrityParams.mulB, exprComplexity, rng)}+${id.v}+${id.i}*3)%${MOD_B} end if #${id.bytes}~=${obfuscateNumberExpr(encrypted.length, exprComplexity, rng)} or ${id.laneA}~=${digest.laneA} or ${id.laneB}~=${digest.laneB} then return nil, "naero: payload integrity check failed" end ${id.entangle}=${id.bxor}(${id.laneA}%251,${id.laneB}%239)`;

  // Streaming per-shard decode + immediate shard buffer clearing (reduces memory retention)
  const shardDecodeLua =
    `local ${id.pad}=${obfuscateNumberExpr(padByte, exprComplexity, rng)} ` +
    `for ${id.i}=1,${obfuscateNumberExpr(actualShards, exprComplexity, rng)} do ` +
    `local ${id.seg}=${id.shards}[${id.i}] ${id.shards}[${id.i}]=nil ` +
    `if not ${id.seg} or ${id.lenFn}(${id.seg})~=${id.lens}[${id.i}] then return nil, "naero: corrupted payload shard" end ` +
    `local ${id.n}=${id.lenFn}(${id.seg}) local ${id.idx}=1 ` +
    `while ${id.idx}<=${id.n} do ` +
    `local ${id.b0}=${id.alphaMap}[${id.byteFn}(${id.seg},${id.idx})] or 0 ` +
    `local ${id.b1}=${id.alphaMap}[${id.byteFn}(${id.seg},${id.idx}+1)] or 0 ` +
    `local ${id.c2}=${id.byteFn}(${id.seg},${id.idx}+2) ` +
    `local ${id.c3}=${id.byteFn}(${id.seg},${id.idx}+3) ` +
    `local ${id.b2}=(${id.c2}~=${id.pad} and ${id.alphaMap}[${id.c2}]) or 0 ` +
    `local ${id.b3}=(${id.c3}~=${id.pad} and ${id.alphaMap}[${id.c3}]) or 0 ` +
    `local ${id.val}=${id.b0}*262144+${id.b1}*4096+${id.b2}*64+${id.b3} ` +
    `${id.bytes}[#${id.bytes}+1]=((${id.val}-(${id.val}%65536))/65536)%256 ` +
    `if ${id.c2}~=${id.pad} then ${id.bytes}[#${id.bytes}+1]=((${id.val}-(${id.val}%256))/256)%256 end ` +
    `if ${id.c3}~=${id.pad} then ${id.bytes}[#${id.bytes}+1]=${id.val}%256 end ` +
    `${id.idx}=${id.idx}+4 end ${id.seg}=nil end ${id.shards}=nil ${id.lens}=nil ${id.alphaMap}=nil`;

  const initLua =
    `for ${id.i}=1,256 do ${id.inv}[${id.i}-1]=(${id.invSrc}[${id.i}]-${obfuscateNumberExpr(sboxBias, exprComplexity, rng)})%256 end ${id.invSrc}=nil ` +
    `for ${id.i}=1,#${id.keyRaw} do ${id.keyTbl}[${id.i}]=(${id.keyRaw}[${id.i}]-${obfuscateNumberExpr(keyBias, exprComplexity, rng)})%256 end ${id.keyRaw}=nil ` +
    `for ${id.i}=1,64 do ${id.alphaMap}[${id.byteFn}(${id.alpha},${id.i})]=${id.i}-1 end ${id.alpha}=nil`;

  const ivExpr =
    integrityMode === 'entangled'
      ? `${id.bxor}(${obfuscateNumberExpr(maskedInitPrev, exprComplexity, rng)},${id.entangle})`
      : obfuscateNumberExpr(basePrev, exprComplexity, rng);

  const decryptLua =
    `local ${id.prev}=${ivExpr} ` +
    `local ${id.ks}=${obfuscateNumberExpr(multiplier, exprComplexity, rng)} ` +
    `local ${id.keyLen}=${keyBytes.length} ` +
    `for ${id.i}=1,#${id.bytes} do ` +
    `local ${id.c1}=${id.bytes}[${id.i}] ` +
    `local ${id.v}=(${id.keyTbl}[((${id.i}-1)%${id.keyLen})+1]+(${id.i}*${id.ks})+${id.prev})%256 ` +
    `local ${id.ch}=${id.inv}[${id.bxor}(${id.c1},${id.v})] ` +
    `${id.out}[${id.i}]=${id.charFn}(${id.ch}) ` +
    `${id.prev}=${id.c1} end ` +
    `${id.bytes}=nil ${id.inv}=nil ${id.keyTbl}=nil`;

  // Aggressive memory cleanup before execution + controlled compatibility check
  const execLua =
    `local ${id.loader}=loadstring or load ` +
    `if type(${id.loader})~="function" then ${id.out}=nil return nil, "naero: runtime does not expose loadstring/load" end ` +
    `local ${id.env}=${id.concatFn}(${id.out}) ${id.out}=nil ` +
    `local ${id.okFlag},${id.runner},${id.err}=${id.pcallFn}(${id.loader},${id.env}) ${id.env}=nil ` +
    `if not ${id.okFlag} or type(${id.runner})~="function" then return nil, "naero: payload compile failed: "..tostring(${id.err} or ${id.runner}) end ` +
    `return ${id.runner}(...)`;

  const coreLines: string[] = [];
  if (includeAsciiBanner) {
    coreLines.push(buildNaeroAsciiBanner(version, options.watermark));
  } else {
    const banner =
      options.watermark || `Protected by Naero Engine v3 | v${version.replace(/^v/i, '')} | naero.cyou`;
    coreLines.push(`-- ${banner}`);
  }
  coreLines.push(`return (function(...)`);
  if (robloxGuard) {
    coreLines.push(
      `if not game or (type(game)~="userdata" and type(game)~="table") then return nil, "naero: incompatible environment" end`
    );
  }
  coreLines.push(
    `local ${id.byteFn},${id.charFn},${id.concatFn},${id.lenFn},${id.pcallFn}=string.byte,string.char,table.concat,string.len,pcall`
  );
  coreLines.push(
    `local ${id.bxor}=(bit32 and bit32.bxor) or function(${id.a},${id.b}) local ${id.r},${id.p}=0,1 while ${id.a}>0 or ${id.b}>0 do local ${id.ra},${id.rb}=${id.a}%2,${id.b}%2 if ${id.ra}~=${id.rb} then ${id.r}=${id.r}+${id.p} end ${id.a}=(${id.a}-${id.ra})/2 ${id.b}=(${id.b}-${id.rb})/2 ${id.p}=${id.p}*2 end return ${id.r} end`
  );
  if (opaqueGuard) coreLines.push(opaqueGuard);

  coreLines.push(`local ${id.invSrc}={${invEntries}} local ${id.inv}={}`);
  coreLines.push(`local ${id.keyRaw}={${keyEntries}} local ${id.keyTbl}={}`);
  coreLines.push(`local ${id.alpha}=${alphaExpr} local ${id.alphaMap}={}`);
  coreLines.push(
    `local ${id.shards}={${shardEntries}} local ${id.lens}={${lenEntries}} local ${id.bytes}={} local ${id.out}={} local ${id.entangle}=0`
  );

  if (controlFlowFlattening) {
    const shuffledStages = rng.shuffle([
      {
        state: ST_INIT,
        body: `${initLua} ${id.state}=${encState(ST_DECODE)}`,
      },
      {
        state: ST_DECODE,
        body: `${shardDecodeLua} ${id.state}=${encState(ST_VERIFY)}`,
      },
      {
        state: ST_VERIFY,
        body: `${verifyLua} ${id.state}=${encState(ST_DECRYPT)}`,
      },
      {
        state: ST_DECRYPT,
        body: `${decryptLua} ${id.state}=${encState(ST_EXEC)}`,
      },
      {
        state: ST_EXEC,
        body: `${id.state}=${encState(ST_EXIT)} ${execLua}`,
      },
    ]);

    coreLines.push(`local ${id.state}=${encState(ST_INIT)} local ${id.exitState}=${ST_EXIT}`);
    coreLines.push(loopStyle === 'while' ? `while ${id.state}~=${id.exitState} do` : `repeat`);
    shuffledStages.forEach((stage, sIdx) => {
      coreLines.push(`${sIdx === 0 ? 'if' : 'elseif'} ${id.state}==${stage.state} then`);
      coreLines.push(stage.body);
    });
    coreLines.push(`else ${id.state}=${id.exitState} end`);
    coreLines.push(loopStyle === 'while' ? `end` : `until ${id.state}==${id.exitState}`);
  } else {
    coreLines.push(initLua);
    coreLines.push(shardDecodeLua);
    coreLines.push(verifyLua);
    coreLines.push(decryptLua);
    coreLines.push(execLua);
  }

  // Silence unused variable warning reference if needed (shardBuf intentionally omitted)
  void id.shardBuf;

  coreLines.push(`end)(...)`);

  const finalCode = coreLines.join('\n');
  const checksum = crypto.createHash('sha256').update(finalCode).digest('hex').slice(0, 16);
  const layersApplied = [
    ...(stripComments ? ['Comment & Whitespace Stripping'] : []),
    '256-Byte Seeded Bijective S-Box',
    'Masked Rolling CBC XOR Keystream',
    `Randomized Radix-64 (${actualShards} Validated Shards, pad "${padChar}")`,
    ...(opaquePredicates ? ['Varied Algebraic Opaque Predicates'] : []),
    ...(controlFlowFlattening ? [`Masked Dispatch Machine (${loopStyle})`] : []),
    ...(integrityMode === 'entangled'
      ? ['Entangled Dual-Lane Integrity Check']
      : integrityMode === 'standard'
        ? ['Dual-Lane Integrity Check']
        : ['Payload Length Check']),
    'Pre-Exec Memory Scrubbing & Safe pcall',
  ];

  return {
    code: finalCode,
    preset,
    checksum,
    originalBytes,
    obfuscatedBytes: Buffer.byteLength(finalCode, 'utf8'),
    layersApplied,
    integrityMode,
    integrityMeta: {
      payloadBytes: encrypted.length,
      shardCount: actualShards,
      laneA: digest.laneA,
      laneB: digest.laneB,
      padChar,
      loopStyle,
    },
  };
}
