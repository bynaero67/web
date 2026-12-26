import { ObfuscatorError, type Token } from './types.ts';

export const LUA_KEYWORDS = new Set<string>([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
]);

const THREE_CHAR_SYMBOLS = new Set(['...', '..=', '//=']);
const TWO_CHAR_SYMBOLS = new Set([
  '==',
  '~=',
  '<=',
  '>=',
  '..',
  '//',
  '::',
  '->',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '^=',
]);
const ONE_CHAR_SYMBOLS = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '#',
  '<',
  '>',
  '=',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  ';',
  ':',
  ',',
  '.',
  '?',
  '|',
  '&',
]);

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function isIdentPart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95;
}

function isDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function isBinDigit(ch: string): boolean {
  return ch === '0' || ch === '1';
}

export interface LexResult {
  tokens: Token[];
  comments: Token[];
}

export function lexLuau(source: string): LexResult {
  const tokens: Token[] = [];
  const comments: Token[] = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let column = 1;

  const advance = (count = 1): string => {
    let chunk = '';
    for (let k = 0; k < count && i < len; k++) {
      const ch = source[i++];
      chunk += ch;
      if (ch === '\n') {
        line++;
        column = 1;
      } else if (ch === '\r') {
        if (i < len && source[i] === '\n') {
          chunk += source[i++];
        }
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return chunk;
  };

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

  const readLongBracketBody = (eqCount: number, startLoc: { line: number; column: number; offset: number }, kind: string): string => {
    const closePattern = `]${'='.repeat(eqCount)}]`;
    let body = '';
    while (i < len) {
      if (source.startsWith(closePattern, i)) {
        advance(closePattern.length);
        return body;
      }
      body += advance(1);
    }
    throw new ObfuscatorError(
      'LEX_ERROR',
      `Unterminated long ${kind} (expected ${closePattern})`,
      startLoc
    );
  };

  const skipShebang = () => {
    if (i === 0 && source.startsWith('#!')) {
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        advance(1);
      }
    }
  };

  skipShebang();

  while (i < len) {
    const ch = source[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v' || ch === '\n' || ch === '\r') {
      advance(1);
      continue;
    }

    const loc = { line, column, offset: i };

    // Comments: -- or --[=[...]=]
    if (ch === '-' && i + 1 < len && source[i + 1] === '-') {
      advance(2);
      const eq = matchLongBracket(i);
      if (eq >= 0) {
        advance(eq + 2);
        const body = readLongBracketBody(eq, loc, 'comment');
        comments.push({
          type: 'comment',
          value: body,
          raw: source.slice(loc.offset, i),
          ...loc,
          longBracketEq: eq,
        });
      } else {
        let body = '';
        while (i < len && source[i] !== '\n' && source[i] !== '\r') {
          body += advance(1);
        }
        comments.push({
          type: 'comment',
          value: body,
          raw: source.slice(loc.offset, i),
          ...loc,
        });
      }
      continue;
    }

    // Long string literal: [[...]] or [=[...]=]
    if (ch === '[') {
      const eq = matchLongBracket(i);
      if (eq >= 0) {
        advance(eq + 2);
        const rawBody = readLongBracketBody(eq, loc, 'string');
        const value = rawBody.startsWith('\r\n')
          ? rawBody.slice(2)
          : rawBody.startsWith('\n') || rawBody.startsWith('\r')
            ? rawBody.slice(1)
            : rawBody;
        tokens.push({
          type: 'string',
          value,
          raw: source.slice(loc.offset, i),
          ...loc,
          longBracketEq: eq,
        });
        continue;
      }
    }

    // Quoted string literal: "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = advance(1);
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          advance(1);
          if (i >= len) {
            throw new ObfuscatorError('LEX_ERROR', 'Unterminated escape sequence in string', loc);
          }
          if (source[i] === 'z') {
            advance(1);
            while (
              i < len &&
              (source[i] === ' ' ||
                source[i] === '\t' ||
                source[i] === '\n' ||
                source[i] === '\r' ||
                source[i] === '\f' ||
                source[i] === '\v')
            ) {
              advance(1);
            }
          } else {
            advance(1);
          }
          continue;
        }
        if (c === '\n' || c === '\r') {
          throw new ObfuscatorError('LEX_ERROR', 'Unfinished string literal', loc);
        }
        if (c === quote) {
          advance(1);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        throw new ObfuscatorError('LEX_ERROR', 'Unterminated string literal', loc);
      }
      const raw = source.slice(loc.offset, i);
      tokens.push({
        type: 'string',
        value: raw.slice(1, -1),
        raw,
        ...loc,
      });
      continue;
    }

    // Luau backtick interpolated string: `hello {name}`
    if (ch === '`') {
      advance(1);
      let braceDepth = 0;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\' && braceDepth === 0) {
          advance(1);
          if (i < len) advance(1);
          continue;
        }
        if (c === '{') {
          braceDepth++;
          advance(1);
          continue;
        }
        if (c === '}' && braceDepth > 0) {
          braceDepth--;
          advance(1);
          continue;
        }
        if (c === '"' || c === "'") {
          if (braceDepth > 0) {
            const innerQ = advance(1);
            while (i < len) {
              const ic = source[i];
              if (ic === '\\') {
                advance(1);
                if (i < len) advance(1);
                continue;
              }
              if (ic === innerQ) {
                advance(1);
                break;
              }
              advance(1);
            }
            continue;
          }
        }
        if (c === '`' && braceDepth === 0) {
          advance(1);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        throw new ObfuscatorError('LEX_ERROR', 'Unterminated interpolated string literal', loc);
      }
      const raw = source.slice(loc.offset, i);
      tokens.push({
        type: 'interp_string',
        value: raw.slice(1, -1),
        raw,
        ...loc,
      });
      continue;
    }

    // Number literal (supports hex 0x, binary 0b, underscore separators, scientific notation)
    if (isDigit(ch) || (ch === '.' && i + 1 < len && isDigit(source[i + 1]))) {
      if (ch === '0' && i + 1 < len && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
        advance(2);
        let hasDigits = false;
        while (i < len && (isHexDigit(source[i]) || source[i] === '_')) {
          if (isHexDigit(source[i])) hasDigits = true;
          advance(1);
        }
        if (i < len && source[i] === '.') {
          advance(1);
          while (i < len && (isHexDigit(source[i]) || source[i] === '_')) {
            if (isHexDigit(source[i])) hasDigits = true;
            advance(1);
          }
        }
        if (i < len && (source[i] === 'p' || source[i] === 'P')) {
          advance(1);
          if (i < len && (source[i] === '+' || source[i] === '-')) advance(1);
          let expDigits = false;
          while (i < len && (isDigit(source[i]) || source[i] === '_')) {
            if (isDigit(source[i])) expDigits = true;
            advance(1);
          }
          if (!expDigits) {
            throw new ObfuscatorError('LEX_ERROR', 'Malformed hex exponent in number literal', loc);
          }
        }
        if (!hasDigits) {
          throw new ObfuscatorError('LEX_ERROR', 'Malformed hexadecimal number literal', loc);
        }
      } else if (ch === '0' && i + 1 < len && (source[i + 1] === 'b' || source[i + 1] === 'B')) {
        advance(2);
        let hasDigits = false;
        while (i < len && (isBinDigit(source[i]) || source[i] === '_')) {
          if (isBinDigit(source[i])) hasDigits = true;
          advance(1);
        }
        if (!hasDigits) {
          throw new ObfuscatorError('LEX_ERROR', 'Malformed binary number literal', loc);
        }
      } else {
        while (i < len && (isDigit(source[i]) || source[i] === '_')) advance(1);
        if (i < len && source[i] === '.' && source[i + 1] !== '.') {
          advance(1);
          while (i < len && (isDigit(source[i]) || source[i] === '_')) advance(1);
        }
        if (i < len && (source[i] === 'e' || source[i] === 'E')) {
          advance(1);
          if (i < len && (source[i] === '+' || source[i] === '-')) advance(1);
          let expDigits = false;
          while (i < len && (isDigit(source[i]) || source[i] === '_')) {
            if (isDigit(source[i])) expDigits = true;
            advance(1);
          }
          if (!expDigits) {
            throw new ObfuscatorError('LEX_ERROR', 'Malformed exponent in number literal', loc);
          }
        }
      }
      const raw = source.slice(loc.offset, i);
      tokens.push({ type: 'number', value: raw, raw, ...loc });
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      while (i < len && isIdentPart(source[i])) advance(1);
      const raw = source.slice(loc.offset, i);
      tokens.push({
        type: LUA_KEYWORDS.has(raw) ? 'keyword' : 'identifier',
        value: raw,
        raw,
        ...loc,
      });
      continue;
    }

    // Multi-char and single-char symbols
    const s3 = source.slice(i, i + 3);
    if (THREE_CHAR_SYMBOLS.has(s3)) {
      advance(3);
      tokens.push({ type: 'symbol', value: s3, raw: s3, ...loc });
      continue;
    }
    const s2 = source.slice(i, i + 2);
    if (TWO_CHAR_SYMBOLS.has(s2)) {
      advance(2);
      tokens.push({ type: 'symbol', value: s2, raw: s2, ...loc });
      continue;
    }
    if (ONE_CHAR_SYMBOLS.has(ch)) {
      advance(1);
      tokens.push({ type: 'symbol', value: ch, raw: ch, ...loc });
      continue;
    }

    throw new ObfuscatorError(
      'LEX_ERROR',
      `Unexpected character ${JSON.stringify(ch)}`,
      loc
    );
  }

  tokens.push({
    type: 'eof',
    value: '',
    raw: '',
    line,
    column,
    offset: i,
  });

  return { tokens, comments };
}

/**
 * Decode a Lua string literal token (quoted or long bracket) to exact raw bytes.
 * Returns null if the string cannot be decoded cleanly (e.g. malformed escape).
 */
export function decodeLuaStringBytes(token: { raw: string; value: string; longBracketEq?: number }): Uint8Array | null {
  if (token.longBracketEq !== undefined) {
    return new Uint8Array(Buffer.from(token.value, 'utf8'));
  }

  const inner = token.value;
  const bytes: number[] = [];
  let i = 0;

  while (i < inner.length) {
    const ch = inner[i];
    if (ch !== '\\') {
      const code = inner.codePointAt(i)!;
      const charStr = String.fromCodePoint(code);
      const buf = Buffer.from(charStr, 'utf8');
      for (const b of buf) bytes.push(b);
      i += charStr.length;
      continue;
    }

    i++;
    if (i >= inner.length) return null;
    const esc = inner[i++];
    switch (esc) {
      case 'a':
        bytes.push(7);
        break;
      case 'b':
        bytes.push(8);
        break;
      case 'f':
        bytes.push(12);
        break;
      case 'n':
        bytes.push(10);
        break;
      case 'r':
        bytes.push(13);
        break;
      case 't':
        bytes.push(9);
        break;
      case 'v':
        bytes.push(11);
        break;
      case '\\':
        bytes.push(92);
        break;
      case '"':
        bytes.push(34);
        break;
      case "'":
        bytes.push(39);
        break;
      case '\n':
        bytes.push(10);
        break;
      case '\r':
        if (inner[i] === '\n') i++;
        bytes.push(10);
        break;
      case 'z':
        while (
          i < inner.length &&
          (inner[i] === ' ' ||
            inner[i] === '\t' ||
            inner[i] === '\n' ||
            inner[i] === '\r' ||
            inner[i] === '\f' ||
            inner[i] === '\v')
        ) {
          i++;
        }
        break;
      case 'x': {
        const hex = inner.slice(i, i + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
        bytes.push(parseInt(hex, 16));
        i += 2;
        break;
      }
      case 'u': {
        if (inner[i] !== '{') return null;
        const close = inner.indexOf('}', i + 1);
        if (close < 0) return null;
        const hex = inner.slice(i + 1, close);
        if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff) return null;
        const buf = Buffer.from(String.fromCodePoint(cp), 'utf8');
        for (const b of buf) bytes.push(b);
        i = close + 1;
        break;
      }
      default: {
        if (isDigit(esc)) {
          let digits = esc;
          if (i < inner.length && isDigit(inner[i])) digits += inner[i++];
          if (i < inner.length && isDigit(inner[i])) digits += inner[i++];
          const val = parseInt(digits, 10);
          if (val > 255) return null;
          bytes.push(val);
        } else {
          // Unknown escape in Lua preserves literal char
          const buf = Buffer.from(esc, 'utf8');
          for (const b of buf) bytes.push(b);
        }
      }
    }
  }

  return new Uint8Array(bytes);
}

/**
 * Parse a Luau numeric literal (decimal, hex, binary, underscore separators) into JS number.
 * Returns null if value cannot be safely represented as an exact IEEE-754 double.
 */
export function parseLuauNumberLiteral(raw: string): number | null {
  const clean = raw.replace(/_/g, '');
  if (/^0[bB][01]+$/.test(clean)) {
    const n = parseInt(clean.slice(2), 2);
    return Number.isFinite(n) && Number.isSafeInteger(n) ? n : null;
  }
  if (/^0[xX]/.test(clean)) {
    if (/[pP]/.test(clean) || clean.includes('.')) return null; // preserve exact hex floats
    const n = parseInt(clean, 16);
    return Number.isFinite(n) && Number.isSafeInteger(n) ? n : null;
  }
  const n = Number(clean);
  if (!Number.isFinite(n)) return null;
  return n;
}
