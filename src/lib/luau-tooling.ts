import type { Completion } from '@codemirror/autocomplete';

export interface LuauDiagnostic {
  line: number;
  col: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface LuauSymbol {
  kind: 'function' | 'method' | 'section';
  name: string;
  line: number;
  detail: string;
}

function matchLongBracket(src: string, pos: number): number {
  if (src[pos] !== '[') return -1;
  let eq = 0;
  let i = pos + 1;
  while (i < src.length && src[i] === '=') {
    eq++;
    i++;
  }
  if (i < src.length && src[i] === '[') return eq;
  return -1;
}

function findLongBracketClose(src: string, start: number, level: number): number {
  const closing = ']' + '='.repeat(level) + ']';
  return src.indexOf(closing, start);
}

interface RawToken {
  type: 'word' | 'punct';
  value: string;
  line: number;
  col: number;
}

/**
 * Lightweight Luau lexical scanner + block/bracket balance checker.
 * Ignores comments and strings (including long bracket strings/comments).
 */
export function checkLuauSyntax(code: string): { ok: boolean; issues: LuauDiagnostic[] } {
  const issues: LuauDiagnostic[] = [];
  if (!code.trim()) return { ok: true, issues };

  const tokens: RawToken[] = [];
  const bracketStack: Array<{ ch: string; line: number; col: number }> = [];
  const matchingOpen: Record<string, string> = { ')': '(', '}': '{', ']': '[' };

  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1) => {
    for (let k = 0; k < count && i < code.length; k++) {
      if (code[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < code.length) {
    const ch = code[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Comments
    if (ch === '-' && code[i + 1] === '-') {
      const startLine = line;
      const startCol = col;
      advance(2);
      const level = matchLongBracket(code, i);
      if (level >= 0) {
        advance(level + 2);
        const closeIdx = findLongBracketClose(code, i, level);
        if (closeIdx === -1) {
          issues.push({
            line: startLine,
            col: startCol,
            severity: 'error',
            message: 'Unclosed block comment (--[[ ... ]])',
          });
          break;
        }
        advance(closeIdx - i + level + 2);
      } else {
        while (i < code.length && code[i] !== '\n') advance();
      }
      continue;
    }

    // Long string literal
    if (ch === '[') {
      const level = matchLongBracket(code, i);
      if (level >= 0) {
        const startLine = line;
        const startCol = col;
        advance(level + 2);
        const closeIdx = findLongBracketClose(code, i, level);
        if (closeIdx === -1) {
          issues.push({
            line: startLine,
            col: startCol,
            severity: 'error',
            message: 'Unclosed long string literal',
          });
          break;
        }
        advance(closeIdx - i + level + 2);
        continue;
      }
    }

    // Quoted string literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      advance();
      let closed = false;
      while (i < code.length) {
        if (code[i] === '\\') {
          advance(code[i + 1] === '\r' && code[i + 2] === '\n' ? 3 : 2);
          continue;
        }
        if (code[i] === quote) {
          advance();
          closed = true;
          break;
        }
        if (code[i] === '\n') {
          break;
        }
        advance();
      }
      if (!closed) {
        issues.push({
          line: startLine,
          col: startCol,
          severity: 'error',
          message: `Unclosed string literal (${quote})`,
        });
      }
      continue;
    }

    // Backtick interpolated string (Luau)
    if (ch === '`') {
      const startLine = line;
      const startCol = col;
      advance();
      let closed = false;
      while (i < code.length) {
        if (code[i] === '\\') {
          advance(2);
          continue;
        }
        if (code[i] === '`') {
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        issues.push({
          line: startLine,
          col: startCol,
          severity: 'error',
          message: 'Unclosed interpolated string (`)',
        });
      }
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      advance();
      while (i < code.length && /[A-Za-z0-9_]/.test(code[i])) advance();
      tokens.push({ type: 'word', value: code.slice(startIdx, i), line: startLine, col: startCol });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      advance();
      while (i < code.length && /[A-Za-z0-9_.]/.test(code[i])) advance();
      continue;
    }

    // Brackets
    if (ch === '(' || ch === '{' || ch === '[') {
      bracketStack.push({ ch, line, col });
      tokens.push({ type: 'punct', value: ch, line, col });
      advance();
      continue;
    }
    if (ch === ')' || ch === '}' || ch === ']') {
      const expected = matchingOpen[ch];
      const top = bracketStack[bracketStack.length - 1];
      if (!top) {
        issues.push({
          line,
          col,
          severity: 'error',
          message: `Unexpected closing "${ch}"`,
        });
      } else if (top.ch !== expected) {
        issues.push({
          line,
          col,
          severity: 'error',
          message: `Mismatched "${ch}" (expected close for "${top.ch}" opened at line ${top.line})`,
        });
        // Pop matching if present deeper to avoid cascading noise
        const matchIdx = bracketStack.map((b) => b.ch).lastIndexOf(expected);
        if (matchIdx >= 0) bracketStack.splice(matchIdx, 1);
      } else {
        bracketStack.pop();
      }
      tokens.push({ type: 'punct', value: ch, line, col });
      advance();
      continue;
    }

    tokens.push({ type: 'punct', value: ch, line, col });
    advance();
  }

  for (const unclosed of bracketStack.slice(-5)) {
    issues.push({
      line: unclosed.line,
      col: unclosed.col,
      severity: 'error',
      message: `Unclosed "${unclosed.ch}"`,
    });
  }

  // Block balance pass (skip `if ... then ... else` expression inside assignments/returns in Luau)
  const blockStack: Array<{ kind: 'function' | 'if' | 'do' | 'repeat'; line: number; col: number }> = [];
  let skipIfExprDepth = 0;

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.type !== 'word') continue;
    const prev = tokens[t - 1];

    // Ignore field/method names like obj.end, obj:function, obj.if
    if (prev && prev.type === 'punct' && (prev.value === '.' || prev.value === ':')) {
      continue;
    }

    if (tok.value === 'function') {
      blockStack.push({ kind: 'function', line: tok.line, col: tok.col });
    } else if (tok.value === 'if') {
      // Distinguish Luau if-then-else expression from statement:
      // statement usually follows newline/semicolon/block opener. Heuristic: if previous token is =, (, {, [, comma, return, or binary op
      const isExpr =
        prev &&
        ((prev.type === 'punct' && ['=', '(', '{', '[', ','].includes(prev.value)) ||
          (prev.type === 'word' && ['return', 'and', 'or', 'not', 'then', 'else', 'elseif'].includes(prev.value)));
      if (isExpr) {
        skipIfExprDepth++;
      } else {
        blockStack.push({ kind: 'if', line: tok.line, col: tok.col });
      }
    } else if (tok.value === 'do') {
      blockStack.push({ kind: 'do', line: tok.line, col: tok.col });
    } else if (tok.value === 'repeat') {
      blockStack.push({ kind: 'repeat', line: tok.line, col: tok.col });
    } else if (tok.value === 'until') {
      const top = blockStack[blockStack.length - 1];
      if (top?.kind === 'repeat') {
        blockStack.pop();
      } else {
        issues.push({
          line: tok.line,
          col: tok.col,
          severity: 'error',
          message: 'Unexpected "until" without matching "repeat"',
        });
      }
    } else if (tok.value === 'end') {
      const top = blockStack[blockStack.length - 1];
      if (!top) {
        issues.push({
          line: tok.line,
          col: tok.col,
          severity: 'error',
          message: 'Unexpected "end" with no open block',
        });
      } else if (top.kind === 'repeat') {
        issues.push({
          line: tok.line,
          col: tok.col,
          severity: 'error',
          message: `Expected "until" to close "repeat" (line ${top.line}), found "end"`,
        });
        blockStack.pop();
      } else {
        blockStack.pop();
      }
    } else if (tok.value === 'else' && skipIfExprDepth > 0) {
      skipIfExprDepth = Math.max(0, skipIfExprDepth - 1);
    }
  }

  // Only emit block errors if code is reasonably small or errors are clear
  for (const unclosed of blockStack.slice(-6)) {
    const closer = unclosed.kind === 'repeat' ? 'until' : 'end';
    issues.push({
      line: unclosed.line,
      col: unclosed.col,
      severity: 'error',
      message: `Unclosed "${unclosed.kind}" (missing "${closer}")`,
    });
  }

  // Deduplicate and cap diagnostics to keep panel snappy on massive obfuscated files
  const seen = new Set<string>();
  const unique: LuauDiagnostic[] = [];
  for (const issue of issues) {
    const key = `${issue.line}:${issue.col}:${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(issue);
    if (unique.length >= 40) break;
  }

  return { ok: unique.length === 0, issues: unique };
}

/**
 * Extracts clickable outline symbols (functions, methods, section headers) from Luau source.
 */
export function extractLuauSymbols(code: string): LuauSymbol[] {
  if (!code || code.length > 500_000) return [];
  const symbols: LuauSymbol[] = [];
  const lines = code.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Function declarations
    const fnMatch = trimmed.match(/^(?:local\s+)?function\s+([A-Za-z_][A-Za-z0-9_.:]*)\s*\(([^)]*)\)/);
    if (fnMatch) {
      const fullName = fnMatch[1];
      const params = fnMatch[2].trim();
      symbols.push({
        kind: fullName.includes(':') || fullName.includes('.') ? 'method' : 'function',
        name: fullName,
        line: idx + 1,
        detail: `(${params})`,
      });
      continue;
    }

    // Assigned functions: local Foo = function(...) or Foo.Bar = function(...)
    const assignFn = trimmed.match(/^(?:local\s+)?([A-Za-z_][A-Za-z0-9_.:]*)\s*=\s*function\s*\(([^)]*)\)/);
    if (assignFn) {
      const fullName = assignFn[1];
      symbols.push({
        kind: fullName.includes(':') || fullName.includes('.') ? 'method' : 'function',
        name: fullName,
        line: idx + 1,
        detail: `(${assignFn[2].trim()})`,
      });
      continue;
    }

    // Section header comments: -- === Title === or -- --- Title --- or -- [ Title ]
    const sectionMatch = trimmed.match(/^--\s*(?:={2,}|-{2,}|\[)\s*(.+?)\s*(?:={2,}|-{2,}|\])?\s*$/);
    if (sectionMatch && sectionMatch[1].length >= 3 && sectionMatch[1].length <= 60) {
      const label = sectionMatch[1].replace(/[=-]+$/, '').trim();
      if (label.length >= 2) {
        symbols.push({
          kind: 'section',
          name: label,
          line: idx + 1,
          detail: 'Section',
        });
      }
    }

    if (symbols.length >= 200) break;
  }

  return symbols;
}

/**
 * Clean, string- and long-comment-safe Luau indentation formatter.
 */
export function formatLuauCode(code: string, indentSize: 2 | 4 = 2): string {
  const indentUnit = ' '.repeat(indentSize);
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  let depth = 0;
  let inLongLevel: number | null = null;

  for (const rawLine of lines) {
    // Inside a multi-line string/comment: preserve verbatim
    if (inLongLevel !== null) {
      out.push(rawLine);
      const closing = ']' + '='.repeat(inLongLevel) + ']';
      if (rawLine.includes(closing)) {
        inLongLevel = null;
      }
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }

    // Detect if this line starts an unclosed long bracket
    let lineOpensLong: number | null = null;
    let lineClosesSame = false;
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '"' || trimmed[i] === "'") {
        const q = trimmed[i];
        i++;
        while (i < trimmed.length) {
          if (trimmed[i] === '\\') {
            i += 2;
            continue;
          }
          if (trimmed[i] === q) break;
          i++;
        }
        continue;
      }
      if (trimmed[i] === '[') {
        const lvl = matchLongBracket(trimmed, i);
        if (lvl >= 0) {
          const closeIdx = findLongBracketClose(trimmed, i + lvl + 2, lvl);
          if (closeIdx === -1) {
            lineOpensLong = lvl;
            break;
          } else {
            lineClosesSame = true;
            i = closeIdx + lvl + 1;
          }
        }
      }
    }

    // Strip inline comments and quoted strings before measuring block deltas
    const stripped = trimmed
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
      .replace(/--.*$/, '');

    // Leading dedent keywords
    const startsWithClose = /^(?:end|until|elseif|else|\}|\))\b|^[}\])]/.test(trimmed);
    if (startsWithClose && depth > 0) {
      depth--;
    }

    out.push(indentUnit.repeat(depth) + trimmed);

    if (lineOpensLong !== null) {
      inLongLevel = lineOpensLong;
      continue;
    }

    // Compute net block & bracket change on this line
    let delta = 0;
    const isCommentOnly = trimmed.startsWith('--');
    if (!isCommentOnly) {
      const fnOpens = (stripped.match(/\bfunction\b/g) || []).length;
      const repeatOpens = (stripped.match(/\brepeat\b/g) || []).length;
      const doOpens = (stripped.match(/\bdo\b/g) || []).length;
      const ifStmt = /^\s*if\b/.test(stripped) ? 1 : 0;
      const ends = (stripped.match(/\bend\b/g) || []).length;
      const untils = (stripped.match(/\buntil\b/g) || []).length;
      const braceOpen = (stripped.match(/\{/g) || []).length;
      const braceClose = (stripped.match(/\}/g) || []).length;

      delta = fnOpens + repeatOpens + doOpens + ifStmt - ends - untils + braceOpen - braceClose;

      // Compensate if we already pre-dedented for `else`/`elseif` (they stay at current block depth after closing)
      if (/^(?:elseif|else)\b/.test(trimmed)) {
        delta += 1;
      } else if (startsWithClose) {
        // Pre-dedent already subtracted 1 for the leading `end`/`until`/`}`
        delta += 1;
      }

      if (lineClosesSame) {
        // nothing extra needed
      }
    }

    depth = Math.max(0, depth + delta);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * Rich Luau / Roblox / Executor autocomplete items for CodeMirror 6.
 */
export const LUAU_COMPLETIONS: Completion[] = [
  // Core keywords & snippets
  { label: 'local', type: 'keyword', detail: 'declaration' },
  { label: 'function', type: 'keyword', detail: 'function block' },
  { label: 'return', type: 'keyword' },
  { label: 'elseif', type: 'keyword' },
  { label: 'then', type: 'keyword' },
  { label: 'else', type: 'keyword' },
  { label: 'end', type: 'keyword' },
  { label: 'while', type: 'keyword' },
  { label: 'repeat', type: 'keyword' },
  { label: 'until', type: 'keyword' },
  { label: 'continue', type: 'keyword', detail: 'Luau' },
  { label: 'export', type: 'keyword', detail: 'Luau type' },
  { label: 'type', type: 'keyword', detail: 'Luau type' },
  { label: 'typeof', type: 'function', detail: '(value) -> string' },

  // Roblox Services & Globals
  { label: 'game', type: 'variable', detail: 'DataModel' },
  { label: 'workspace', type: 'variable', detail: 'Workspace' },
  { label: 'script', type: 'variable', detail: 'LuaSourceContainer' },
  { label: 'Instance.new', type: 'function', detail: '(className, parent?) -> Instance' },
  { label: 'Vector3.new', type: 'function', detail: '(x, y, z) -> Vector3' },
  { label: 'Vector2.new', type: 'function', detail: '(x, y) -> Vector2' },
  { label: 'CFrame.new', type: 'function', detail: '(x, y, z) -> CFrame' },
  { label: 'CFrame.Angles', type: 'function', detail: '(rx, ry, rz) -> CFrame' },
  { label: 'Color3.fromRGB', type: 'function', detail: '(r, g, b) -> Color3' },
  { label: 'Color3.fromHex', type: 'function', detail: '(hex) -> Color3' },
  { label: 'UDim.new', type: 'function', detail: '(scale, offset) -> UDim' },
  { label: 'UDim2.new', type: 'function', detail: '(xs, xo, ys, yo) -> UDim2' },
  { label: 'UDim2.fromOffset', type: 'function', detail: '(x, y) -> UDim2' },
  { label: 'UDim2.fromScale', type: 'function', detail: '(x, y) -> UDim2' },
  { label: 'Enum', type: 'namespace', detail: 'Roblox Enums' },
  { label: 'TweenInfo.new', type: 'function', detail: '(time, style?, dir?) -> TweenInfo' },

  // Task & Luau standard libs
  { label: 'task.spawn', type: 'function', detail: '(fn, ...)' },
  { label: 'task.defer', type: 'function', detail: '(fn, ...)' },
  { label: 'task.delay', type: 'function', detail: '(duration, fn, ...)' },
  { label: 'task.wait', type: 'function', detail: '(duration?) -> number' },
  { label: 'task.cancel', type: 'function', detail: '(thread)' },
  { label: 'pcall', type: 'function', detail: '(fn, ...) -> (boolean, ...)' },
  { label: 'xpcall', type: 'function', detail: '(fn, errHandler, ...)' },
  { label: 'loadstring', type: 'function', detail: '(source, chunkname?) -> function?' },
  { label: 'warn', type: 'function', detail: '(...)' },
  { label: 'print', type: 'function', detail: '(...)' },
  { label: 'error', type: 'function', detail: '(message, level?)' },
  { label: 'pairs', type: 'function', detail: '(table)' },
  { label: 'ipairs', type: 'function', detail: '(array)' },
  { label: 'next', type: 'function', detail: '(table, key?)' },
  { label: 'tonumber', type: 'function', detail: '(value, base?)' },
  { label: 'tostring', type: 'function', detail: '(value)' },
  { label: 'tick', type: 'function', detail: '() -> number' },
  { label: 'os.clock', type: 'function', detail: '() -> number' },
  { label: 'HttpService', type: 'class', detail: 'Service' },
  { label: 'Players', type: 'class', detail: 'Service' },
  { label: 'CoreGui', type: 'class', detail: 'Service' },
  { label: 'RunService', type: 'class', detail: 'Service' },
  { label: 'UserInputService', type: 'class', detail: 'Service' },
  { label: 'TweenService', type: 'class', detail: 'Service' },
  { label: 'ReplicatedStorage', type: 'class', detail: 'Service' },
  { label: 'StarterGui', type: 'class', detail: 'Service' },
  { label: 'TeleportService', type: 'class', detail: 'Service' },
  { label: 'MarketplaceService', type: 'class', detail: 'Service' },

  // Common executor environment globals
  { label: 'gethui', type: 'function', detail: 'executor -> Instance' },
  { label: 'getgenv', type: 'function', detail: 'executor -> table' },
  { label: 'getrenv', type: 'function', detail: 'executor -> table' },
  { label: 'getrawmetatable', type: 'function', detail: 'executor -> table' },
  { label: 'setreadonly', type: 'function', detail: 'executor (t, bool)' },
  { label: 'hookfunction', type: 'function', detail: 'executor (target, hook)' },
  { label: 'hookmetamethod', type: 'function', detail: 'executor (obj, method, hook)' },
  { label: 'newcclosure', type: 'function', detail: 'executor (fn) -> function' },
  { label: 'checkcaller', type: 'function', detail: 'executor () -> boolean' },
  { label: 'identifyexecutor', type: 'function', detail: 'executor () -> (string, string)' },
  { label: 'request', type: 'function', detail: 'executor (options) -> Response' },
  { label: 'setclipboard', type: 'function', detail: 'executor (text)' },
  { label: 'fireclickdetector', type: 'function', detail: 'executor (detector, dist?)' },
  { label: 'firetouchinterest', type: 'function', detail: 'executor (part, toTouch, toggle)' },
  { label: 'fireproximityprompt', type: 'function', detail: 'executor (prompt)' },
  { label: 'cloneref', type: 'function', detail: 'executor (instance) -> Instance' },
];
