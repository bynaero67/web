import type { Block, Chunk, IfStmt, Statement } from '../ast.ts';
import type { SeededRng } from '../prng.ts';
import type { IdentifierAllocator } from './identifiers.ts';

export interface ControlFlowOptions {
  opaquePredicates: boolean;
  controlFlowFlattening: boolean;
}

export interface ControlFlowResult {
  predicatesInserted: number;
  blocksFlattened: number;
}

// 7 varied always-true algebraic identities (no single predictable pattern)
function makeAlwaysTruePredicate(rng: SeededRng): string {
  const n = rng.int(11, 211);
  const m = rng.int(7, 97);
  const choice = rng.int(0, 6);
  if (choice === 0) return `((${n}*${n}+${n})%2==0)`;
  if (choice === 1) return `((${n}*${n})>=0)`;
  if (choice === 2) return `((${n + m}-${n})>${0})`;
  if (choice === 3) return `(((${n}*3)%3)==0)`;
  if (choice === 4) return `((${n}-${n})==(${m}-${m}))`;
  if (choice === 5) return `(((${n}+1)*(${n}+1)-${n}*${n})==(2*${n}+1))`;
  return `((${n}*${m})==(${m}*${n}))`;
}

// 7 varied always-false algebraic identities
function makeAlwaysFalsePredicate(rng: SeededRng): string {
  const n = rng.int(13, 199);
  const m = rng.int(9, 89);
  const choice = rng.int(0, 6);
  if (choice === 0) return `((${n}*${n}+${n})%2~=0)`;
  if (choice === 1) return `((${n}*${n}+${m})<${m})`;
  if (choice === 2) return `((${n}+1)==${n})`;
  if (choice === 3) return `(((${n}*3)%3)~=0)`;
  if (choice === 4) return `((${n}-${n})~=(${m}-${m}))`;
  if (choice === 5) return `(((${n}+${m})-${m})~=${n})`;
  return `((${n}*${m})~=(${m}*${n}))`;
}

function containsUnsafeControlTransfer(stmt: Statement): boolean {
  switch (stmt.kind) {
    case 'BreakStmt':
    case 'ContinueStmt':
    case 'GotoStmt':
    case 'LabelStmt':
    case 'ReturnStmt':
    case 'LocalStmt':
    case 'LocalFunctionStmt':
      return true;
    case 'DoStmt':
      return stmt.body.statements.some(containsUnsafeControlTransfer);
    case 'IfStmt':
      return (
        stmt.clauses.some((c) => c.body.statements.some(containsUnsafeControlTransfer)) ||
        (stmt.elseBody ? stmt.elseBody.statements.some(containsUnsafeControlTransfer) : false)
      );
    case 'WhileStmt':
    case 'RepeatStmt':
    case 'ForNumericStmt':
    case 'ForGenericStmt':
      return blockContainsReturnOrGoto(stmt.body);
    default:
      return false;
  }
}

function blockContainsReturnOrGoto(block: Block): boolean {
  for (const s of block.statements) {
    if (s.kind === 'ReturnStmt' || s.kind === 'GotoStmt' || s.kind === 'LabelStmt') {
      return true;
    }
    if (s.kind === 'DoStmt' && blockContainsReturnOrGoto(s.body)) return true;
    if (s.kind === 'IfStmt') {
      if (s.clauses.some((c) => blockContainsReturnOrGoto(c.body))) return true;
      if (s.elseBody && blockContainsReturnOrGoto(s.elseBody)) return true;
    }
    if (
      (s.kind === 'WhileStmt' ||
        s.kind === 'RepeatStmt' ||
        s.kind === 'ForNumericStmt' ||
        s.kind === 'ForGenericStmt') &&
      blockContainsReturnOrGoto(s.body)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Semantics-preserving control-flow obfuscation v3:
 * 1. Varied algebraic opaque predicates (7 true / 7 false shapes).
 * 2. Randomized state-machine flattening with wide non-sequential state IDs (1100..9899),
 *    masked transition expressions, shuffled dispatch order, and varied loop wrappers
 *    (`while` vs `repeat..until`) ONLY on self-contained statement runs.
 */
export function transformControlFlow(
  chunk: Chunk,
  options: ControlFlowOptions,
  allocator: IdentifierAllocator,
  rng: SeededRng
): ControlFlowResult {
  if (!options.opaquePredicates && !options.controlFlowFlattening) {
    return { predicatesInserted: 0, blocksFlattened: 0 };
  }

  let predicatesInserted = 0;
  let blocksFlattened = 0;

  const buildOpaqueDecoyStmt = (loc: Statement['loc']): IfStmt => {
    const decoyVar = allocator.next();
    const decoyVal = rng.int(100, 999);
    const delta = rng.int(3, 53);
    const bodyCode =
      rng.int(0, 1) === 0
        ? `local ${decoyVar}=${decoyVal} ${decoyVar}=${decoyVar}+${delta}`
        : `local ${decoyVar}=${decoyVal} if ${decoyVar}>0 then ${decoyVar}=${decoyVar}-${delta} end`;
    return {
      kind: 'IfStmt',
      clauses: [
        {
          condition: { kind: 'RawExpr', code: makeAlwaysFalsePredicate(rng), loc },
          body: {
            statements: [{ kind: 'RawStmt', code: bodyCode, loc }],
          },
          loc,
        },
      ],
      elseBody: null,
      loc,
    };
  };

  const flattenRun = (run: Statement[]): Statement => {
    const stateVar = allocator.next();
    const mask = rng.int(127, 899);
    const used = new Set<number>();
    const pickState = (): number => {
      let s: number;
      do {
        s = rng.int(1100, 9899);
      } while (used.has(s));
      used.add(s);
      return s;
    };

    const exitState = pickState();
    const states = run.map(() => pickState());
    const encodeTransition = (next: number): string =>
      rng.int(0, 1) === 0 ? `(${next + mask}-${mask})` : `(${mask + next}-${mask})`;

    const indices = rng.shuffle(run.map((_, idx) => idx));
    const clauses: IfStmt['clauses'] = indices.map((idx) => {
      const nextState = idx + 1 < states.length ? states[idx + 1] : exitState;
      return {
        condition: {
          kind: 'RawExpr',
          code: `${stateVar}==${states[idx]}`,
          loc: run[idx].loc,
        },
        body: {
          statements: [
            run[idx],
            {
              kind: 'RawStmt',
              code: `${stateVar}=${encodeTransition(nextState)}`,
              loc: run[idx].loc,
            },
          ],
        },
        loc: run[idx].loc,
      };
    });

    const loc = run[0].loc;
    blocksFlattened++;

    const dispatchIf: IfStmt = {
      kind: 'IfStmt',
      clauses,
      elseBody: {
        statements: [{ kind: 'BreakStmt', loc }],
      },
      loc,
    };

    const useRepeat = rng.int(0, 1) === 1;
    const loopStmt: Statement = useRepeat
      ? {
          kind: 'RepeatStmt',
          body: { statements: [dispatchIf] },
          condition: { kind: 'RawExpr', code: `${stateVar}==${exitState}`, loc },
          loc,
        }
      : {
          kind: 'WhileStmt',
          condition: { kind: 'RawExpr', code: `${stateVar}~=${exitState}`, loc },
          body: { statements: [dispatchIf] },
          loc,
        };

    return {
      kind: 'DoStmt',
      body: {
        statements: [
          {
            kind: 'RawStmt',
            code: `local ${stateVar}=${encodeTransition(states[0])}`,
            loc,
          },
          loopStmt,
        ],
      },
      loc,
    };
  };

  const processBlock = (block: Block, isRoot = false): void => {
    for (const stmt of block.statements) {
      switch (stmt.kind) {
        case 'LocalFunctionStmt':
        case 'FunctionStmt':
          processBlock(stmt.body);
          break;
        case 'DoStmt':
          processBlock(stmt.body);
          break;
        case 'WhileStmt':
        case 'RepeatStmt':
        case 'ForNumericStmt':
        case 'ForGenericStmt':
          processBlock(stmt.body);
          break;
        case 'IfStmt':
          for (const c of stmt.clauses) processBlock(c.body);
          if (stmt.elseBody) processBlock(stmt.elseBody);
          break;
        case 'LocalStmt':
          for (const e of stmt.init) visitExprForFunctions(e);
          break;
        case 'AssignStmt':
          for (const e of stmt.values) visitExprForFunctions(e);
          break;
        case 'CompoundAssignStmt':
          visitExprForFunctions(stmt.value);
          break;
        case 'CallStmt':
          visitExprForFunctions(stmt.expression);
          break;
        case 'ReturnStmt':
          for (const e of stmt.values) visitExprForFunctions(e);
          break;
        default:
          break;
      }
    }

    if (options.controlFlowFlattening && block.statements.length >= 2) {
      const next: Statement[] = [];
      let i = 0;
      while (i < block.statements.length) {
        if (containsUnsafeControlTransfer(block.statements[i])) {
          next.push(block.statements[i]);
          i++;
          continue;
        }
        let j = i;
        while (j < block.statements.length && !containsUnsafeControlTransfer(block.statements[j])) {
          j++;
        }
        const run = block.statements.slice(i, j);
        if (run.length >= 2 && run.length <= 16) {
          next.push(flattenRun(run));
        } else {
          next.push(...run);
        }
        i = j;
      }
      block.statements = next;
    }

    if (options.opaquePredicates && block.statements.length > 0 && !isRoot) {
      const anchor = block.statements[0].loc;
      const shouldWrap =
        block.statements.length === 1 &&
        !containsUnsafeControlTransfer(block.statements[0]) &&
        rng.int(0, 2) === 0;
      if (shouldWrap) {
        const inner = block.statements[0];
        block.statements = [
          {
            kind: 'IfStmt',
            clauses: [
              {
                condition: { kind: 'RawExpr', code: makeAlwaysTruePredicate(rng), loc: anchor },
                body: { statements: [inner] },
                loc: anchor,
              },
            ],
            elseBody: null,
            loc: anchor,
          },
        ];
        predicatesInserted++;
      } else if (
        block.statements.every(
          (s) => s.kind !== 'ReturnStmt' && s.kind !== 'BreakStmt' && s.kind !== 'ContinueStmt'
        )
      ) {
        block.statements.push(buildOpaqueDecoyStmt(anchor));
        predicatesInserted++;
      }
    } else if (options.opaquePredicates && isRoot && block.statements.length > 0) {
      const anchor = block.statements[0].loc;
      block.statements.unshift(buildOpaqueDecoyStmt(anchor));
      predicatesInserted++;
    }
  };

  const visitExprForFunctions = (expr: unknown): void => {
    if (!expr || typeof expr !== 'object') return;
    const node = expr as { kind?: string; [key: string]: unknown };
    if (node.kind === 'FunctionExpr') {
      processBlock(node.body as Block);
      return;
    }
    if (node.kind === 'TableExpr' && Array.isArray(node.fields)) {
      for (const f of node.fields as Array<{ key?: unknown; value?: unknown }>) {
        if (f.key) visitExprForFunctions(f.key);
        if (f.value) visitExprForFunctions(f.value);
      }
      return;
    }
    if (node.kind === 'CallExpr') {
      visitExprForFunctions(node.callee);
      if (Array.isArray(node.args)) {
        for (const a of node.args) visitExprForFunctions(a);
      }
      return;
    }
    if (node.kind === 'BinaryExpr') {
      visitExprForFunctions(node.left);
      visitExprForFunctions(node.right);
      return;
    }
    if (node.kind === 'UnaryExpr') {
      visitExprForFunctions(node.argument);
      return;
    }
    if (node.kind === 'GroupedExpr') {
      visitExprForFunctions(node.expression);
      return;
    }
    if (node.kind === 'MemberExpr') {
      visitExprForFunctions(node.base);
      return;
    }
    if (node.kind === 'IndexExpr') {
      visitExprForFunctions(node.base);
      visitExprForFunctions(node.index);
      return;
    }
    if (node.kind === 'IfExpr') {
      visitExprForFunctions(node.condition);
      visitExprForFunctions(node.consequent);
      visitExprForFunctions(node.alternate);
      if (Array.isArray(node.elseifClauses)) {
        for (const c of node.elseifClauses as Array<{ condition?: unknown; consequent?: unknown }>) {
          visitExprForFunctions(c.condition);
          visitExprForFunctions(c.consequent);
        }
      }
    }
  };

  processBlock(chunk.body, true);
  return { predicatesInserted, blocksFlattened };
}
