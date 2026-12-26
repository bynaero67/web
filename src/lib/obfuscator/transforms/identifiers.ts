import { LUA_KEYWORDS } from '../lexer.ts';
import type { SeededRng } from '../prng.ts';
import { RESERVED_GLOBALS, type ScopeAnalysisResult } from '../scope.ts';
import type { IdentifierStyle } from '../types.ts';

const SHORT_ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

function encodeShortIndex(index: number): string {
  let n = index;
  let out = '';
  do {
    out = SHORT_ALPHA[n % SHORT_ALPHA.length] + out;
    n = Math.floor(n / SHORT_ALPHA.length) - 1;
  } while (n >= 0);
  return `_${out}`;
}

export class IdentifierAllocator {
  private readonly used: Set<string>;
  private readonly style: IdentifierStyle;
  private readonly rng: SeededRng;
  private seq = 0;

  constructor(reserved: Iterable<string>, style: IdentifierStyle, rng: SeededRng) {
    this.used = new Set<string>(reserved);
    for (const kw of LUA_KEYWORDS) this.used.add(kw);
    for (const g of RESERVED_GLOBALS) this.used.add(g);
    this.used.add('self');
    this.used.add('_ENV');
    this.style = style;
    this.rng = rng;
  }

  public next(): string {
    let candidate = '';
    let attempts = 0;
    do {
      attempts++;
      if (this.style === 'short') {
        candidate = encodeShortIndex(this.seq++);
      } else if (this.style === 'hex') {
        const val = this.rng.nextUint32().toString(16).padStart(8, '0').slice(0, 6);
        candidate = `_0x${val}`;
      } else {
        const prefixes = ['_lI', '_Il', '_0O', '_O0', '_1l', '_x0'];
        const alphabet = 'lI10Oo_xXaAbBcCdDeEfF';
        const len = this.rng.int(5, 8);
        let tail = '';
        for (let i = 0; i < len; i++) {
          tail += alphabet[this.rng.int(0, alphabet.length - 1)];
        }
        candidate = `${this.rng.pick(prefixes)}${tail}`;
      }
      if (attempts > 200) {
        candidate = `_n${this.seq++}_${this.rng.int(100, 999)}`;
      }
    } while (this.used.has(candidate) || LUA_KEYWORDS.has(candidate));
    this.used.add(candidate);
    return candidate;
  }
}

export interface RenameResult {
  renamedCount: number;
  allocator: IdentifierAllocator;
}

/**
 * Scope-aware collision-free identifier renaming.
 * Only renames verified local bindings (locals, local functions, parameters, for vars).
 * Never touches globals, table properties, method names, exports, or `self`.
 */
export function renameIdentifiers(
  scopeResult: ScopeAnalysisResult,
  style: IdentifierStyle,
  rng: SeededRng
): RenameResult {
  const reserved = new Set<string>([
    ...scopeResult.globals,
    ...scopeResult.allOriginalNames,
  ]);
  const allocator = new IdentifierAllocator(reserved, style, rng);
  let renamedCount = 0;

  for (const binding of scopeResult.bindings) {
    // Preserve implicit `self` references if someone explicitly declared a parameter named `self`
    if (binding.originalName === 'self' && binding.kind === 'param') {
      continue;
    }
    const newName = allocator.next();
    binding.renamedName = newName;
    for (const node of binding.nodes) {
      node.name = newName;
    }
    renamedCount++;
  }

  return { renamedCount, allocator };
}
