import crypto from 'node:crypto';

/**
 * Deterministic seeded PRNG (xoshiro128** seeded from SHA-256).
 * Uses 256-bit OS cryptographic entropy when no seed is provided.
 * Same seed always produces identical outputs across all stages including the Cipher envelope.
 */
export class SeededRng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;
  public readonly seedHash: string;
  public readonly seeded: boolean;

  constructor(seed?: string) {
    this.seeded = Boolean(seed && seed.length > 0);
    const material = this.seeded
      ? `naero-seed:${seed}`
      : `naero-rand:${crypto.randomBytes(32).toString('hex')}`;
    const digest = crypto.createHash('sha256').update(material).digest();
    this.seedHash = digest.toString('hex').slice(0, 16);
    this.s0 = digest.readUInt32LE(0) || 0x9e3779b9;
    this.s1 = digest.readUInt32LE(4) || 0x85ebca6b;
    this.s2 = digest.readUInt32LE(8) || 0xc2b2ae35;
    this.s3 = digest.readUInt32LE(12) || 0x27d4eb2f;
    // Warm up 4 rounds for full diffusion across all state words
    for (let i = 0; i < 4; i++) this.nextUint32();
  }

  public nextUint32(): number {
    const result = Math.imul(this.rotl(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = this.rotl(this.s3, 11);
    return result;
  }

  public int(min: number, max: number): number {
    if (max <= min) return min;
    const span = max - min + 1;
    // Rejection sampling avoids modulo bias
    const limit = Math.floor(0x100000000 / span) * span;
    let v = this.nextUint32();
    while (v >= limit) {
      v = this.nextUint32();
    }
    return min + (v % span);
  }

  public oddInt(min: number, max: number): number {
    const low = min % 2 === 0 ? min + 1 : min;
    const high = max % 2 === 0 ? max - 1 : max;
    if (high <= low) return low;
    return low + this.int(0, Math.floor((high - low) / 2)) * 2;
  }

  public bytes(count: number): Uint8Array {
    const out = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = this.nextUint32() & 0xff;
    }
    return out;
  }

  public pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.length - 1)];
  }

  public shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  private rotl(x: number, k: number): number {
    return ((x << k) | (x >>> (32 - k))) >>> 0;
  }
}
