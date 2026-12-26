import type { Block, Chunk, Expression, Statement } from '../ast.ts';
import { parseLuauNumberLiteral } from '../lexer.ts';
import type { SeededRng } from '../prng.ts';

export interface ConstantTransformOptions {
  protectNumbers: boolean;
  protectBooleans: boolean;
  intensity: 1 | 2 | 3;
}

export interface ConstantTransformResult {
  constantsProtected: number;
}

/**
 * Generates varied, exact IEEE-754 verified numeric expressions.
 * Uses 7 distinct algebraic templates across intensity tiers so constants
 * cannot be trivially folded by a single regex pattern.
 */
export function buildNumberExpr(n: number, intensity: 1 | 2 | 3, rng: SeededRng): string {
  if (Number.isInteger(n) && Math.abs(n) <= 500_000_000) {
    if (n === 0) {
      if (Object.is(n, -0)) return '(-0)';
      const k = rng.int(17, 251);
      const shape = rng.int(0, intensity === 1 ? 1 : 3);
      if (shape === 0) return `(${k}-${k})`;
      if (shape === 1) return `(${k}%${k})`;
      if (shape === 2) return `((${k}*2)-(${k}+${k}))`;
      const m = rng.int(3, 19);
      return `((${k}*${m})-(${m}*${k}))`;
    }

    const maxShape = intensity === 1 ? 2 : intensity === 2 ? 4 : 6;
    const shape = rng.int(0, maxShape);

    if (shape === 0) {
      const k = rng.int(13, 197);
      return `(${n + k}-${k})`;
    }
    if (shape === 1) {
      const k = rng.int(17, 233);
      return `(${k + n}-${k})`;
    }
    if (shape === 2) {
      const a = rng.int(19, 173);
      const b = rng.int(7, 131);
      return `(${n + a - b}-${a}+${b})`;
    }
    if (shape === 3) {
      const a = rng.int(11, 89);
      const b = rng.int(3, 19);
      const offset = n - a * b;
      return offset >= 0 ? `(${a}*${b}+${offset})` : `(${a}*${b}-${Math.abs(offset)})`;
    }
    if (shape === 4) {
      // Exact division identity: ((n*d + r) - r) / d === n
      const d = rng.pick([2, 3, 4, 5, 7, 8]);
      const r = rng.int(1, 29);
      if (Math.abs(n * d + r) < Number.MAX_SAFE_INTEGER) {
        return `((${n * d + r}-${r})/${d})`;
      }
      const k = rng.int(19, 191);
      return `(${n + k}-${k})`;
    }
    if (shape === 5) {
      // Linear factoring: a*(b+c) + rem === n
      const a = rng.int(5, 31);
      const b = rng.int(3, 17);
      const c = rng.int(2, 13);
      const rem = n - a * (b + c);
      return rem >= 0 ? `(${a}*(${b}+${c})+${rem})` : `(${a}*(${b}+${c})-${Math.abs(rem)})`;
    }
    // shape === 6: Modular cancellation identity: n + ((k*m)%m)
    const k = rng.int(5, 41);
    const m = rng.int(3, 17);
    const offset = rng.int(13, 97);
    return `((${n - offset}+${offset})+((${k * m})%${m}))`;
  }

  // Exact non-integer float protection using power-of-2 scaling (zero mantissa rounding)
  if (Number.isFinite(n) && Math.abs(n) > 0 && Math.abs(n) < 1e9) {
    const scale = rng.pick([2, 4, 8, 16]);
    const scaled = n * scale;
    if (scaled / scale === n) {
      const sLit = Number.isInteger(scaled) ? String(scaled) : scaled.toString();
      return `(${sLit}/${scale})`;
    }
  }

  return '';
}

function buildBooleanExpr(val: boolean, rng: SeededRng): string {
  const a = rng.int(11, 97);
  const b = a + rng.int(1, 29);
  const choice = rng.int(0, 3);
  if (val) {
    if (choice === 0) return `(${a}==${a})`;
    if (choice === 1) return `(${b}>${a})`;
    if (choice === 2) return `(${a}~=${b})`;
    return `((${a}+${b})>${b})`;
  }
  if (choice === 0) return `(${a}==${b})`;
  if (choice === 1) return `(${a}>${b})`;
  if (choice === 2) return `(${a}~=${a})`;
  return `((${a}*2)==(${a}+${b}))`;
}

/**
 * Protects numeric and boolean constants using exact IEEE-754 verified expressions.
 * Skips `-0`, very large numbers, and hex float literals to guarantee identical runtime semantics.
 */
export function transformConstants(
  chunk: Chunk,
  options: ConstantTransformOptions,
  rng: SeededRng
): ConstantTransformResult {
  let constantsProtected = 0;

  const visitExpr = (expr: Expression): Expression => {
    switch (expr.kind) {
      case 'NumberLiteral': {
        if (!options.protectNumbers) return expr;
        const parsed = parseLuauNumberLiteral(expr.raw);
        if (parsed === null) return expr;
        const replacement = buildNumberExpr(parsed, options.intensity, rng);
        if (!replacement) return expr;
        constantsProtected++;
        return { kind: 'RawExpr', code: replacement, loc: expr.loc };
      }
      case 'BooleanLiteral': {
        if (!options.protectBooleans) return expr;
        constantsProtected++;
        return { kind: 'RawExpr', code: buildBooleanExpr(expr.value, rng), loc: expr.loc };
      }
      case 'UnaryExpr':
        expr.argument = visitExpr(expr.argument);
        return expr;
      case 'BinaryExpr':
        expr.left = visitExpr(expr.left);
        expr.right = visitExpr(expr.right);
        return expr;
      case 'IfExpr':
        expr.condition = visitExpr(expr.condition);
        expr.consequent = visitExpr(expr.consequent);
        for (const c of expr.elseifClauses) {
          c.condition = visitExpr(c.condition);
          c.consequent = visitExpr(c.consequent);
        }
        expr.alternate = visitExpr(expr.alternate);
        return expr;
      case 'MemberExpr':
        expr.base = visitExpr(expr.base);
        return expr;
      case 'IndexExpr':
        expr.base = visitExpr(expr.base);
        expr.index = visitExpr(expr.index);
        return expr;
      case 'CallExpr':
        expr.callee = visitExpr(expr.callee);
        expr.args = expr.args.map(visitExpr);
        return expr;
      case 'FunctionExpr':
        visitBlock(expr.body);
        return expr;
      case 'TableExpr':
        for (const f of expr.fields) {
          if (f.key) f.key = visitExpr(f.key);
          f.value = visitExpr(f.value);
        }
        return expr;
      case 'GroupedExpr':
        expr.expression = visitExpr(expr.expression);
        return expr;
      default:
        return expr;
    }
  };

  const visitStmt = (stmt: Statement): void => {
    switch (stmt.kind) {
      case 'LocalStmt':
        stmt.init = stmt.init.map(visitExpr);
        break;
      case 'LocalFunctionStmt':
        visitBlock(stmt.body);
        break;
      case 'FunctionStmt':
        visitBlock(stmt.body);
        break;
      case 'AssignStmt':
        stmt.targets = stmt.targets.map(visitExpr);
        stmt.values = stmt.values.map(visitExpr);
        break;
      case 'CompoundAssignStmt':
        stmt.target = visitExpr(stmt.target);
        stmt.value = visitExpr(stmt.value);
        break;
      case 'CallStmt':
        stmt.expression = visitExpr(stmt.expression) as typeof stmt.expression;
        break;
      case 'DoStmt':
        visitBlock(stmt.body);
        break;
      case 'WhileStmt':
        stmt.condition = visitExpr(stmt.condition);
        visitBlock(stmt.body);
        break;
      case 'RepeatStmt':
        visitBlock(stmt.body);
        stmt.condition = visitExpr(stmt.condition);
        break;
      case 'IfStmt':
        for (const c of stmt.clauses) {
          c.condition = visitExpr(c.condition);
          visitBlock(c.body);
        }
        if (stmt.elseBody) visitBlock(stmt.elseBody);
        break;
      case 'ForNumericStmt':
        stmt.start = visitExpr(stmt.start);
        stmt.end = visitExpr(stmt.end);
        if (stmt.step) stmt.step = visitExpr(stmt.step);
        visitBlock(stmt.body);
        break;
      case 'ForGenericStmt':
        stmt.iterators = stmt.iterators.map(visitExpr);
        visitBlock(stmt.body);
        break;
      case 'ReturnStmt':
        stmt.values = stmt.values.map(visitExpr);
        break;
      default:
        break;
    }
  };

  const visitBlock = (block: Block): void => {
    for (const stmt of block.statements) visitStmt(stmt);
  };

  visitBlock(chunk.body);
  return { constantsProtected };
}
