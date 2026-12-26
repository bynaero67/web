import type { Block, Chunk, Expression, IdentifierNode, Statement } from './ast.ts';

export const RESERVED_GLOBALS = new Set<string>([
  // Standard Lua / Luau globals
  '_G',
  '_VERSION',
  'assert',
  'bit32',
  'buffer',
  'collectgarbage',
  'coroutine',
  'debug',
  'dofile',
  'error',
  'gcinfo',
  'getfenv',
  'getmetatable',
  'io',
  'ipairs',
  'load',
  'loadfile',
  'loadstring',
  'math',
  'module',
  'newproxy',
  'next',
  'os',
  'package',
  'pairs',
  'pcall',
  'print',
  'rawequal',
  'rawget',
  'rawlen',
  'rawset',
  'require',
  'select',
  'setfenv',
  'setmetatable',
  'string',
  'table',
  'tonumber',
  'tostring',
  'type',
  'typeof',
  'unpack',
  'utf8',
  'vector',
  'warn',
  'xpcall',
  // Roblox globals & datatypes
  'Axes',
  'BrickColor',
  'CatalogSearchParams',
  'CFrame',
  'Color3',
  'ColorSequence',
  'ColorSequenceKeypoint',
  'DateTime',
  'DockWidgetPluginGuiInfo',
  'Enum',
  'Faces',
  'FloatCurveKey',
  'Font',
  'game',
  'Game',
  'Instance',
  'NumberRange',
  'NumberSequence',
  'NumberSequenceKeypoint',
  'OverlapParams',
  'Path2DControlPoint',
  'PathWaypoint',
  'PhysicalProperties',
  'Random',
  'Ray',
  'RaycastParams',
  'Rect',
  'Region3',
  'Region3int16',
  'script',
  'settings',
  'shared',
  'stats',
  'task',
  'tick',
  'time',
  'TweenInfo',
  'UDim',
  'UDim2',
  'UserSettings',
  'Vector2',
  'Vector2int16',
  'Vector3',
  'Vector3int16',
  'workspace',
  'Workspace',
  'delay',
  'elapsedTime',
  'spawn',
  'wait',
  'plugin',
  // Common executor globals
  'getgenv',
  'getrenv',
  'gethui',
  'getrawmetatable',
  'setrawmetatable',
  'hookfunction',
  'hookmetamethod',
  'newcclosure',
  'checkcaller',
  'getnamecallmethod',
  'setreadonly',
  'isreadonly',
  'identifyexecutor',
  'getexecutorname',
  'request',
  'http_request',
  'syn',
  'fluxus',
  'Drawing',
  'isfolder',
  'isfile',
  'readfile',
  'writefile',
  'makefolder',
  'delfile',
  'listfiles',
  'setclipboard',
]);

export interface BindingInfo {
  id: number;
  originalName: string;
  renamedName?: string;
  scopeId: number;
  kind: 'local' | 'param' | 'local_function' | 'for_var';
  isCaptured: boolean;
  referenceCount: number;
  nodes: IdentifierNode[];
}

export interface ScopeInfo {
  id: number;
  parentId: number | null;
  functionDepth: number;
  bindings: Map<string, BindingInfo>;
  childIds: number[];
  referencedGlobals: Set<string>;
  visibleNames: Set<string>;
}

export interface ScopeAnalysisResult {
  scopes: ScopeInfo[];
  bindings: BindingInfo[];
  globals: Set<string>;
  allOriginalNames: Set<string>;
}

export function analyzeScopes(chunk: Chunk): ScopeAnalysisResult {
  const scopes: ScopeInfo[] = [];
  const bindings: BindingInfo[] = [];
  const globals = new Set<string>();
  const allOriginalNames = new Set<string>();

  const createScope = (parentId: number | null, functionDepth: number): ScopeInfo => {
    const scope: ScopeInfo = {
      id: scopes.length,
      parentId,
      functionDepth,
      bindings: new Map(),
      childIds: [],
      referencedGlobals: new Set(),
      visibleNames: new Set(),
    };
    scopes.push(scope);
    if (parentId !== null) {
      scopes[parentId].childIds.push(scope.id);
    }
    return scope;
  };

  const declareBinding = (
    scope: ScopeInfo,
    node: IdentifierNode,
    kind: BindingInfo['kind']
  ): BindingInfo => {
    const binding: BindingInfo = {
      id: bindings.length,
      originalName: node.originalName,
      scopeId: scope.id,
      kind,
      isCaptured: false,
      referenceCount: 0,
      nodes: [node],
    };
    bindings.push(binding);
    scope.bindings.set(node.originalName, binding);
    scope.visibleNames.add(node.originalName);
    allOriginalNames.add(node.originalName);
    node.bindingId = binding.id;
    node.isGlobal = false;
    return binding;
  };

  const resolveIdent = (scope: ScopeInfo, node: IdentifierNode): void => {
    allOriginalNames.add(node.originalName);
    let current: ScopeInfo | undefined = scope;
    while (current) {
      const found = current.bindings.get(node.originalName);
      if (found) {
        found.referenceCount++;
        found.nodes.push(node);
        if (current.functionDepth < scope.functionDepth) {
          found.isCaptured = true;
        }
        node.bindingId = found.id;
        node.isGlobal = false;
        scope.visibleNames.add(node.originalName);
        return;
      }
      current = current.parentId !== null ? scopes[current.parentId] : undefined;
    }
    node.isGlobal = true;
    scope.referencedGlobals.add(node.originalName);
    globals.add(node.originalName);
  };

  const visitExpr = (expr: Expression, scope: ScopeInfo): void => {
    switch (expr.kind) {
      case 'Identifier':
        resolveIdent(scope, expr);
        break;
      case 'UnaryExpr':
        visitExpr(expr.argument, scope);
        break;
      case 'BinaryExpr':
        visitExpr(expr.left, scope);
        visitExpr(expr.right, scope);
        break;
      case 'IfExpr':
        visitExpr(expr.condition, scope);
        visitExpr(expr.consequent, scope);
        for (const c of expr.elseifClauses) {
          visitExpr(c.condition, scope);
          visitExpr(c.consequent, scope);
        }
        visitExpr(expr.alternate, scope);
        break;
      case 'MemberExpr':
        visitExpr(expr.base, scope);
        break;
      case 'IndexExpr':
        visitExpr(expr.base, scope);
        visitExpr(expr.index, scope);
        break;
      case 'CallExpr':
        visitExpr(expr.callee, scope);
        for (const arg of expr.args) visitExpr(arg, scope);
        break;
      case 'FunctionExpr': {
        const fnScope = createScope(scope.id, scope.functionDepth + 1);
        for (const p of expr.params) declareBinding(fnScope, p, 'param');
        visitBlock(expr.body, fnScope, true);
        break;
      }
      case 'TableExpr':
        for (const f of expr.fields) {
          if (f.key) visitExpr(f.key, scope);
          visitExpr(f.value, scope);
        }
        break;
      case 'GroupedExpr':
        visitExpr(expr.expression, scope);
        break;
      case 'NilLiteral':
      case 'BooleanLiteral':
      case 'NumberLiteral':
      case 'StringLiteral':
      case 'InterpStringLiteral':
      case 'VarargLiteral':
      case 'RawExpr':
        break;
    }
  };

  const visitStmt = (stmt: Statement, scope: ScopeInfo): void => {
    switch (stmt.kind) {
      case 'LocalStmt':
        // In Lua, initializers execute BEFORE the new locals enter scope
        for (const initExpr of stmt.init) visitExpr(initExpr, scope);
        for (const name of stmt.names) declareBinding(scope, name, 'local');
        break;
      case 'LocalFunctionStmt': {
        // In Lua, local function name IS visible inside its own body (recursion)
        declareBinding(scope, stmt.name, 'local_function');
        const fnScope = createScope(scope.id, scope.functionDepth + 1);
        for (const p of stmt.params) declareBinding(fnScope, p, 'param');
        visitBlock(stmt.body, fnScope, true);
        break;
      }
      case 'FunctionStmt': {
        resolveIdent(scope, stmt.base);
        const fnScope = createScope(scope.id, scope.functionDepth + 1);
        if (stmt.method !== null) {
          // Implicit `self` parameter inside colon methods
          const syntheticSelf: IdentifierNode = {
            kind: 'Identifier',
            name: 'self',
            originalName: 'self',
            loc: stmt.loc,
          };
          fnScope.visibleNames.add('self');
          allOriginalNames.add('self');
          void syntheticSelf;
        }
        for (const p of stmt.params) declareBinding(fnScope, p, 'param');
        visitBlock(stmt.body, fnScope, true);
        break;
      }
      case 'AssignStmt':
        for (const v of stmt.values) visitExpr(v, scope);
        for (const t of stmt.targets) visitExpr(t, scope);
        break;
      case 'CompoundAssignStmt':
        visitExpr(stmt.target, scope);
        visitExpr(stmt.value, scope);
        break;
      case 'CallStmt':
        visitExpr(stmt.expression, scope);
        break;
      case 'DoStmt':
        visitBlock(stmt.body, createScope(scope.id, scope.functionDepth), true);
        break;
      case 'WhileStmt':
        visitExpr(stmt.condition, scope);
        visitBlock(stmt.body, createScope(scope.id, scope.functionDepth), true);
        break;
      case 'RepeatStmt': {
        const repeatScope = createScope(scope.id, scope.functionDepth);
        visitBlock(stmt.body, repeatScope, true);
        // In Lua, repeat..until condition sees locals declared inside the repeat body
        visitExpr(stmt.condition, repeatScope);
        break;
      }
      case 'IfStmt':
        for (const clause of stmt.clauses) {
          visitExpr(clause.condition, scope);
          visitBlock(clause.body, createScope(scope.id, scope.functionDepth), true);
        }
        if (stmt.elseBody) {
          visitBlock(stmt.elseBody, createScope(scope.id, scope.functionDepth), true);
        }
        break;
      case 'ForNumericStmt': {
        visitExpr(stmt.start, scope);
        visitExpr(stmt.end, scope);
        if (stmt.step) visitExpr(stmt.step, scope);
        const loopScope = createScope(scope.id, scope.functionDepth);
        declareBinding(loopScope, stmt.variable, 'for_var');
        visitBlock(stmt.body, loopScope, true);
        break;
      }
      case 'ForGenericStmt': {
        for (const iter of stmt.iterators) visitExpr(iter, scope);
        const loopScope = createScope(scope.id, scope.functionDepth);
        for (const v of stmt.variables) declareBinding(loopScope, v, 'for_var');
        visitBlock(stmt.body, loopScope, true);
        break;
      }
      case 'ReturnStmt':
        for (const v of stmt.values) visitExpr(v, scope);
        break;
      case 'BreakStmt':
      case 'ContinueStmt':
      case 'GotoStmt':
      case 'LabelStmt':
      case 'RawStmt':
        break;
    }
  };

  const visitBlock = (block: Block, scope: ScopeInfo, reuseScope: boolean): void => {
    const target = reuseScope ? scope : createScope(scope.id, scope.functionDepth);
    for (const stmt of block.statements) {
      visitStmt(stmt, target);
    }
  };

  const rootScope = createScope(null, 0);
  visitBlock(chunk.body, rootScope, true);

  return {
    scopes,
    bindings,
    globals,
    allOriginalNames,
  };
}
