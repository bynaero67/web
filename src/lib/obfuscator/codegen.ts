import type { Block, Chunk, Expression, Statement, TableField } from './ast.ts';
import type { OutputFormatMode } from './types.ts';

const BINARY_PREC: Record<string, { prec: number; rightAssoc?: boolean }> = {
  or: { prec: 1 },
  and: { prec: 2 },
  '<': { prec: 3 },
  '>': { prec: 3 },
  '<=': { prec: 3 },
  '>=': { prec: 3 },
  '~=': { prec: 3 },
  '==': { prec: 3 },
  '..': { prec: 4, rightAssoc: true },
  '+': { prec: 5 },
  '-': { prec: 5 },
  '*': { prec: 6 },
  '/': { prec: 6 },
  '//': { prec: 6 },
  '%': { prec: 6 },
  '^': { prec: 8, rightAssoc: true },
};

const UNARY_PREC = 7;

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

/**
 * Safely joins two Luau tokens/fragments so adjacent identifiers/keywords never merge
 * and `-` + `-` never forms a comment `--`, nor `.` + `.` forms `..`.
 */
function safeJoin(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;
  const a = left[left.length - 1];
  const b = right[0];
  if (isWordChar(a) && isWordChar(b)) return `${left} ${right}`;
  if (a === '-' && b === '-') return `${left} ${right}`;
  if (a === '.' && b === '.') return `${left} ${right}`;
  if (a === '.' && isWordChar(b)) return `${left} ${right}`;
  if (a === '[' && (b === '[' || b === '=')) return `${left} ${right}`;
  if ((a === '=' || a === '~' || a === '<' || a === '>') && b === '=') return `${left} ${right}`;
  return `${left}${right}`;
}

export class LuauCodeGenerator {
  private readonly mode: OutputFormatMode;
  private indentLevel = 0;

  constructor(mode: OutputFormatMode) {
    this.mode = mode;
  }

  private indent(): string {
    return this.mode === 'readable' ? '  '.repeat(this.indentLevel) : '';
  }

  private stmtSep(prev: Statement | undefined, next: Statement): string {
    if (this.mode === 'readable') {
      return '\n';
    }
    // In compact mode, prevent Lua ambiguity when a statement starts with `(` after a call/assign/expr
    if (
      prev &&
      next.kind === 'CallStmt' &&
      this.exprStartsWithParen(next.expression)
    ) {
      return ';';
    }
    return ' ';
  }

  private exprStartsWithParen(expr: Expression): boolean {
    switch (expr.kind) {
      case 'GroupedExpr':
        return true;
      case 'CallExpr':
        return this.exprStartsWithParen(expr.callee);
      case 'MemberExpr':
        return this.exprStartsWithParen(expr.base);
      case 'IndexExpr':
        return this.exprStartsWithParen(expr.base);
      default:
        return false;
    }
  }

  public generate(chunk: Chunk): string {
    return this.emitBlock(chunk.body);
  }

  private emitBlock(block: Block): string {
    if (block.statements.length === 0) return '';
    if (this.mode === 'readable') {
      const lines: string[] = [];
      for (let i = 0; i < block.statements.length; i++) {
        const stmt = block.statements[i];
        const prev = i > 0 ? block.statements[i - 1] : undefined;
        let prefix = this.indent();
        if (
          prev &&
          stmt.kind === 'CallStmt' &&
          this.exprStartsWithParen(stmt.expression)
        ) {
          lines[lines.length - 1] += ';';
        }
        lines.push(`${prefix}${this.emitStmt(stmt)}`);
      }
      return lines.join('\n');
    }

    let out = '';
    for (let i = 0; i < block.statements.length; i++) {
      const stmt = block.statements[i];
      const prev = i > 0 ? block.statements[i - 1] : undefined;
      const rendered = this.emitStmt(stmt);
      if (i === 0) {
        out = rendered;
      } else {
        const sep = this.stmtSep(prev, stmt);
        out = sep === ';' ? `${out};${rendered}` : safeJoin(out, rendered);
      }
    }
    return out;
  }

  private emitNestedBlock(block: Block): string {
    if (this.mode === 'readable') {
      this.indentLevel++;
      const body = this.emitBlock(block);
      this.indentLevel--;
      return body ? `\n${body}\n${this.indent()}` : '\n' + this.indent();
    }
    const body = this.emitBlock(block);
    return body ? ` ${body} ` : ' ';
  }

  private emitParams(params: Array<{ name: string }>, hasVararg: boolean): string {
    const parts = params.map((p) => p.name);
    if (hasVararg) parts.push('...');
    return parts.join(this.mode === 'readable' ? ', ' : ',');
  }

  private emitStmt(stmt: Statement): string {
    const sp = this.mode === 'readable' ? ' ' : '';
    const comma = this.mode === 'readable' ? ', ' : ',';

    switch (stmt.kind) {
      case 'RawStmt':
        return stmt.code;
      case 'LocalStmt': {
        const names = stmt.names.map((n) => n.name).join(comma);
        if (stmt.init.length === 0) return `local ${names}`;
        const vals = stmt.init.map((e) => this.emitExpr(e, 0)).join(comma);
        return `local ${names}${sp}=${sp}${vals}`;
      }
      case 'LocalFunctionStmt': {
        const params = this.emitParams(stmt.params, stmt.hasVararg);
        const body = this.emitNestedBlock(stmt.body);
        return `local function ${stmt.name.name}(${params})${body}end`;
      }
      case 'FunctionStmt': {
        let name = stmt.base.name;
        for (const m of stmt.members) name += `.${m}`;
        if (stmt.method) name += `:${stmt.method}`;
        const params = this.emitParams(stmt.params, stmt.hasVararg);
        const body = this.emitNestedBlock(stmt.body);
        return `function ${name}(${params})${body}end`;
      }
      case 'AssignStmt': {
        const targets = stmt.targets.map((e) => this.emitExpr(e, 0)).join(comma);
        const values = stmt.values.map((e) => this.emitExpr(e, 0)).join(comma);
        return `${targets}${sp}=${sp}${values}`;
      }
      case 'CompoundAssignStmt': {
        const target = this.emitExpr(stmt.target, 0);
        const value = this.emitExpr(stmt.value, 0);
        return `${target}${sp}${stmt.operator}${sp}${value}`;
      }
      case 'CallStmt':
        return this.emitExpr(stmt.expression, 0);
      case 'DoStmt':
        return `do${this.emitNestedBlock(stmt.body)}end`;
      case 'WhileStmt': {
        const cond = this.emitExpr(stmt.condition, 0);
        return `while ${cond} do${this.emitNestedBlock(stmt.body)}end`;
      }
      case 'RepeatStmt': {
        const body = this.emitNestedBlock(stmt.body);
        const cond = this.emitExpr(stmt.condition, 0);
        return `repeat${body}until ${cond}`;
      }
      case 'IfStmt': {
        const parts: string[] = [];
        for (let i = 0; i < stmt.clauses.length; i++) {
          const c = stmt.clauses[i];
          const kw = i === 0 ? 'if' : 'elseif';
          const cond = this.emitExpr(c.condition, 0);
          parts.push(`${kw} ${cond} then${this.emitNestedBlock(c.body)}`);
        }
        if (stmt.elseBody) {
          parts.push(`else${this.emitNestedBlock(stmt.elseBody)}`);
        }
        parts.push('end');
        return parts.join(this.mode === 'readable' ? '' : '');
      }
      case 'ForNumericStmt': {
        const start = this.emitExpr(stmt.start, 0);
        const end = this.emitExpr(stmt.end, 0);
        const step = stmt.step ? `${comma}${this.emitExpr(stmt.step, 0)}` : '';
        return `for ${stmt.variable.name}${sp}=${sp}${start}${comma}${end}${step} do${this.emitNestedBlock(stmt.body)}end`;
      }
      case 'ForGenericStmt': {
        const vars = stmt.variables.map((v) => v.name).join(comma);
        const iters = stmt.iterators.map((e) => this.emitExpr(e, 0)).join(comma);
        return `for ${vars} in ${iters} do${this.emitNestedBlock(stmt.body)}end`;
      }
      case 'ReturnStmt': {
        if (stmt.values.length === 0) return 'return';
        const vals = stmt.values.map((e) => this.emitExpr(e, 0)).join(comma);
        return safeJoin('return', vals);
      }
      case 'BreakStmt':
        return 'break';
      case 'ContinueStmt':
        return 'continue';
      case 'GotoStmt':
        return `goto ${stmt.label}`;
      case 'LabelStmt':
        return `::${stmt.label}::`;
    }
  }

  private emitExpr(expr: Expression, parentPrec: number, isRightOfBinary = false, parentOp = ''): string {
    const sp = this.mode === 'readable' ? ' ' : '';
    const comma = this.mode === 'readable' ? ', ' : ',';

    switch (expr.kind) {
      case 'Identifier':
        return expr.name;
      case 'NilLiteral':
        return 'nil';
      case 'BooleanLiteral':
        return expr.value ? 'true' : 'false';
      case 'NumberLiteral':
        return expr.raw;
      case 'StringLiteral':
        return expr.raw;
      case 'InterpStringLiteral':
        return expr.raw;
      case 'VarargLiteral':
        return '...';
      case 'RawExpr':
        return expr.code;
      case 'GroupedExpr':
        return `(${this.emitExpr(expr.expression, 0)})`;
      case 'UnaryExpr': {
        const arg = this.emitExpr(expr.argument, UNARY_PREC);
        const rendered =
          expr.operator === 'not' ? safeJoin('not', arg) : safeJoin(expr.operator, arg);
        return parentPrec > UNARY_PREC ? `(${rendered})` : rendered;
      }
      case 'BinaryExpr': {
        const info = BINARY_PREC[expr.operator] ?? { prec: 0 };
        const left = this.emitExpr(expr.left, info.prec, false, expr.operator);
        const rightMinPrec = info.rightAssoc ? info.prec : info.prec + 1;
        const right = this.emitExpr(expr.right, rightMinPrec, true, expr.operator);

        const opText =
          expr.operator === 'and' || expr.operator === 'or'
            ? ` ${expr.operator} `
            : this.mode === 'readable'
              ? ` ${expr.operator} `
              : expr.operator;

        let combined = '';
        if (expr.operator === 'and' || expr.operator === 'or' || this.mode === 'readable') {
          combined = `${left}${opText}${right}`;
        } else {
          combined = safeJoin(safeJoin(left, expr.operator), right);
        }

        const needParens =
          info.prec < parentPrec ||
          (info.prec === parentPrec && isRightOfBinary && !info.rightAssoc && parentOp !== '');
        return needParens ? `(${combined})` : combined;
      }
      case 'IfExpr': {
        const cond = this.emitExpr(expr.condition, 0);
        const cons = this.emitExpr(expr.consequent, 0);
        let out = `if ${cond} then ${cons}`;
        for (const c of expr.elseifClauses) {
          out += ` elseif ${this.emitExpr(c.condition, 0)} then ${this.emitExpr(c.consequent, 0)}`;
        }
        out += ` else ${this.emitExpr(expr.alternate, 0)}`;
        return parentPrec > 0 ? `(${out})` : out;
      }
      case 'MemberExpr': {
        const baseNeedsParens =
          expr.base.kind === 'NilLiteral' ||
          expr.base.kind === 'BooleanLiteral' ||
          expr.base.kind === 'NumberLiteral' ||
          expr.base.kind === 'StringLiteral' ||
          expr.base.kind === 'InterpStringLiteral' ||
          expr.base.kind === 'VarargLiteral' ||
          expr.base.kind === 'FunctionExpr' ||
          expr.base.kind === 'TableExpr' ||
          expr.base.kind === 'BinaryExpr' ||
          expr.base.kind === 'UnaryExpr' ||
          expr.base.kind === 'IfExpr';
        const base = this.emitExpr(expr.base, 0);
        return `${baseNeedsParens ? `(${base})` : base}${expr.indexer}${expr.property}`;
      }
      case 'IndexExpr': {
        const baseNeedsParens =
          expr.base.kind === 'NilLiteral' ||
          expr.base.kind === 'BooleanLiteral' ||
          expr.base.kind === 'NumberLiteral' ||
          expr.base.kind === 'StringLiteral' ||
          expr.base.kind === 'FunctionExpr' ||
          expr.base.kind === 'TableExpr' ||
          expr.base.kind === 'BinaryExpr' ||
          expr.base.kind === 'UnaryExpr' ||
          expr.base.kind === 'IfExpr';
        const base = this.emitExpr(expr.base, 0);
        const index = this.emitExpr(expr.index, 0);
        return `${baseNeedsParens ? `(${base})` : base}[${index}]`;
      }
      case 'CallExpr': {
        const calleeNeedsParens =
          expr.callee.kind === 'FunctionExpr' ||
          expr.callee.kind === 'BinaryExpr' ||
          expr.callee.kind === 'UnaryExpr' ||
          expr.callee.kind === 'IfExpr';
        const callee = this.emitExpr(expr.callee, 0);
        const prefix = calleeNeedsParens ? `(${callee})` : callee;
        if (expr.style === 'string' && expr.args.length === 1 && expr.args[0].kind === 'StringLiteral') {
          return safeJoin(prefix, this.emitExpr(expr.args[0], 0));
        }
        if (expr.style === 'table' && expr.args.length === 1 && expr.args[0].kind === 'TableExpr') {
          return `${prefix}${this.emitExpr(expr.args[0], 0)}`;
        }
        const args = expr.args.map((a) => this.emitExpr(a, 0)).join(comma);
        return `${prefix}(${args})`;
      }
      case 'FunctionExpr': {
        const params = this.emitParams(expr.params, expr.hasVararg);
        const body = this.emitNestedBlock(expr.body);
        return `function(${params})${body}end`;
      }
      case 'TableExpr': {
        if (expr.fields.length === 0) return '{}';
        const items = expr.fields.map((f) => this.emitTableField(f, sp));
        return `{${items.join(comma)}}`;
      }
    }
  }

  private emitTableField(field: TableField, sp: string): string {
    if (field.kind === 'index' && field.key) {
      return `[${this.emitExpr(field.key, 0)}]${sp}=${sp}${this.emitExpr(field.value, 0)}`;
    }
    if (field.kind === 'name' && field.name) {
      return `${field.name}${sp}=${sp}${this.emitExpr(field.value, 0)}`;
    }
    return this.emitExpr(field.value, 0);
  }
}

export function generateLuauCode(chunk: Chunk, mode: OutputFormatMode = 'compact'): string {
  return new LuauCodeGenerator(mode).generate(chunk);
}
