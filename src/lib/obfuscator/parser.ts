import type {
  Block,
  CallExpr,
  Chunk,
  CompoundAssignStmt,
  Expression,
  IdentifierNode,
  Statement,
  TableField,
} from './ast.ts';
import { lexLuau } from './lexer.ts';
import { ObfuscatorError, type SourceLocation, type Token } from './types.ts';

const COMPOUND_OPS = new Set(['+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=']);

const BINARY_PRECEDENCE: Record<string, { prec: number; rightAssoc?: boolean }> = {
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

const UNARY_PRECEDENCE = 7;

export interface ParseResult {
  chunk: Chunk;
  tokens: Token[];
  comments: Token[];
  statementCount: number;
}

class LuauParser {
  private readonly tokens: Token[];
  private pos = 0;
  public typeAnnotationsStripped = 0;
  public statementCount = 0;
  private depth = 0;
  private readonly maxDepth = 180;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    const idx = this.pos + offset;
    return this.tokens[idx < this.tokens.length ? idx : this.tokens.length - 1];
  }

  private loc(tok?: Token): SourceLocation {
    const t = tok ?? this.peek();
    return { line: t.line, column: t.column, offset: t.offset };
  }

  private advance(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return tok;
  }

  private matchSymbol(sym: string): boolean {
    const t = this.peek();
    if (t.type === 'symbol' && t.value === sym) {
      this.advance();
      return true;
    }
    return false;
  }

  private matchKeyword(kw: string): boolean {
    const t = this.peek();
    if (t.type === 'keyword' && t.value === kw) {
      this.advance();
      return true;
    }
    return false;
  }

  private expectSymbol(sym: string): Token {
    const t = this.peek();
    if (t.type === 'symbol' && t.value === sym) {
      return this.advance();
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Expected "${sym}" but found ${t.type === 'eof' ? 'end of input' : JSON.stringify(t.value)}`,
      this.loc(t)
    );
  }

  private expectKeyword(kw: string): Token {
    const t = this.peek();
    if (t.type === 'keyword' && t.value === kw) {
      return this.advance();
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Expected keyword "${kw}" but found ${t.type === 'eof' ? 'end of input' : JSON.stringify(t.value)}`,
      this.loc(t)
    );
  }

  private expectIdentifier(context = 'identifier'): IdentifierNode {
    const t = this.peek();
    if (t.type === 'identifier') {
      this.advance();
      return {
        kind: 'Identifier',
        name: t.value,
        originalName: t.value,
        loc: this.loc(t),
      };
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Expected ${context} but found ${t.type === 'eof' ? 'end of input' : JSON.stringify(t.value)}`,
      this.loc(t)
    );
  }

  private isBlockEnd(): boolean {
    const t = this.peek();
    if (t.type === 'eof') return true;
    return (
      t.type === 'keyword' &&
      (t.value === 'end' || t.value === 'else' || t.value === 'elseif' || t.value === 'until')
    );
  }

  private enterDepth(): void {
    this.depth++;
    if (this.depth > this.maxDepth) {
      throw new ObfuscatorError(
        'PARSE_ERROR',
        'Maximum nesting depth exceeded',
        this.loc()
      );
    }
  }

  private exitDepth(): void {
    this.depth--;
  }

  // Safely skip a Luau type expression (handles unions, intersections, generics, tables, functions, optionals)
  private skipTypeExpr(): void {
    this.enterDepth();
    try {
      this.skipTypeAtom();
      while (true) {
        if (this.matchSymbol('?')) continue;
        if (this.matchSymbol('|') || this.matchSymbol('&')) {
          this.skipTypeAtom();
          continue;
        }
        if (this.matchSymbol('->')) {
          this.skipTypeExpr();
          continue;
        }
        break;
      }
    } finally {
      this.exitDepth();
    }
  }

  private skipTypeAtom(): void {
    const t = this.peek();
    if (t.type === 'symbol' && (t.value === '|' || t.value === '&')) {
      this.advance();
    }
    const cur = this.peek();
    if (cur.type === 'keyword' && (cur.value === 'nil' || cur.value === 'true' || cur.value === 'false')) {
      this.advance();
      return;
    }
    if (cur.type === 'string') {
      this.advance();
      return;
    }
    if (cur.type === 'symbol' && cur.value === '...') {
      this.advance();
      return;
    }
    if (cur.type === 'symbol' && cur.value === '(') {
      this.advance();
      let pDepth = 1;
      while (pDepth > 0 && this.peek().type !== 'eof') {
        const next = this.advance();
        if (next.type === 'symbol' && next.value === '(') pDepth++;
        else if (next.type === 'symbol' && next.value === ')') pDepth--;
      }
      if (this.matchSymbol('->')) {
        this.skipTypeExpr();
      }
      return;
    }
    if (cur.type === 'symbol' && cur.value === '{') {
      this.advance();
      let bDepth = 1;
      while (bDepth > 0 && this.peek().type !== 'eof') {
        const next = this.advance();
        if (next.type === 'symbol' && next.value === '{') bDepth++;
        else if (next.type === 'symbol' && next.value === '}') bDepth--;
      }
      return;
    }
    if (cur.type === 'identifier' && cur.value === 'typeof') {
      this.advance();
      if (this.matchSymbol('(')) {
        let pDepth = 1;
        while (pDepth > 0 && this.peek().type !== 'eof') {
          const next = this.advance();
          if (next.type === 'symbol' && next.value === '(') pDepth++;
          else if (next.type === 'symbol' && next.value === ')') pDepth--;
        }
      }
      return;
    }
    if (cur.type === 'symbol' && cur.value === '<') {
      this.skipGenericBracket();
      if (this.peek().type === 'symbol' && this.peek().value === '(') {
        this.skipTypeAtom();
      }
      return;
    }
    if (cur.type === 'identifier') {
      this.advance();
      while (this.matchSymbol('.')) {
        if (this.peek().type === 'identifier') this.advance();
      }
      if (this.peek().type === 'symbol' && this.peek().value === '<') {
        this.skipGenericBracket();
      }
      return;
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Unexpected token in Luau type annotation: ${JSON.stringify(cur.value)}`,
      this.loc(cur)
    );
  }

  private skipGenericBracket(): void {
    if (!this.matchSymbol('<')) return;
    let depth = 1;
    while (depth > 0 && this.peek().type !== 'eof') {
      const t = this.advance();
      if (t.type === 'symbol' && t.value === '<') depth++;
      else if (t.type === 'symbol' && t.value === '>') depth--;
    }
  }

  private trySkipTypeAnnotation(): void {
    if (this.peek().type === 'symbol' && this.peek().value === ':') {
      this.advance();
      this.typeAnnotationsStripped++;
      this.skipTypeExpr();
    }
  }

  private trySkipReturnType(): void {
    if (this.peek().type === 'symbol' && this.peek().value === ':') {
      this.advance();
      this.typeAnnotationsStripped++;
      this.skipTypeExpr();
    }
  }

  private isTypeAliasStart(): boolean {
    const t0 = this.peek(0);
    const t1 = this.peek(1);
    const t2 = this.peek(2);
    if (t0.type === 'identifier' && t0.value === 'export' && t1.type === 'identifier' && t1.value === 'type' && t2.type === 'identifier') {
      return true;
    }
    if (t0.type === 'identifier' && t0.value === 'type' && t1.type === 'identifier') {
      const t3 = this.peek(3);
      if (t2.type === 'symbol' && (t2.value === '=' || t2.value === '<')) {
        return true;
      }
      if (t2.type === 'symbol' && t2.value === '.' && t3.type === 'identifier') {
        return false;
      }
    }
    return false;
  }

  private skipTypeAlias(): void {
    if (this.peek().type === 'identifier' && this.peek().value === 'export') {
      this.advance();
    }
    this.advance(); // 'type'
    this.advance(); // name
    if (this.peek().type === 'symbol' && this.peek().value === '<') {
      this.skipGenericBracket();
    }
    this.expectSymbol('=');
    this.skipTypeExpr();
    this.typeAnnotationsStripped++;
  }

  public parseChunk(): Chunk {
    const body = this.parseBlock();
    const t = this.peek();
    if (t.type !== 'eof') {
      throw new ObfuscatorError(
        'PARSE_ERROR',
        `Unexpected token ${JSON.stringify(t.value)}`,
        this.loc(t)
      );
    }
    return {
      kind: 'Chunk',
      body,
      typeAnnotationsStripped: this.typeAnnotationsStripped,
    };
  }

  private parseBlock(): Block {
    this.enterDepth();
    try {
      const statements: Statement[] = [];
      while (!this.isBlockEnd()) {
        if (this.matchSymbol(';')) continue;
        if (this.isTypeAliasStart()) {
          this.skipTypeAlias();
          this.matchSymbol(';');
          continue;
        }
        const stmt = this.parseStatement();
        if (stmt) {
          statements.push(stmt);
          this.statementCount++;
        }
        this.matchSymbol(';');
        if (stmt && (stmt.kind === 'ReturnStmt' || stmt.kind === 'BreakStmt' || stmt.kind === 'ContinueStmt')) {
          // Consume optional trailing semicolons; in Luau nothing may follow return/break/continue inside same block
          while (this.matchSymbol(';')) {
            // empty
          }
          break;
        }
      }
      return { statements };
    } finally {
      this.exitDepth();
    }
  }

  private parseStatement(): Statement {
    const t = this.peek();

    if (t.type === 'keyword') {
      switch (t.value) {
        case 'local':
          return this.parseLocalStmt();
        case 'function':
          return this.parseFunctionStmt();
        case 'do': {
          const loc = this.loc(this.advance());
          const body = this.parseBlock();
          this.expectKeyword('end');
          return { kind: 'DoStmt', body, loc };
        }
        case 'while': {
          const loc = this.loc(this.advance());
          const condition = this.parseExpr();
          this.expectKeyword('do');
          const body = this.parseBlock();
          this.expectKeyword('end');
          return { kind: 'WhileStmt', condition, body, loc };
        }
        case 'repeat': {
          const loc = this.loc(this.advance());
          const body = this.parseBlock();
          this.expectKeyword('until');
          const condition = this.parseExpr();
          return { kind: 'RepeatStmt', body, condition, loc };
        }
        case 'if':
          return this.parseIfStmt();
        case 'for':
          return this.parseForStmt();
        case 'return': {
          const loc = this.loc(this.advance());
          const values: Expression[] = [];
          if (!this.isBlockEnd() && !(this.peek().type === 'symbol' && this.peek().value === ';')) {
            values.push(this.parseExpr());
            while (this.matchSymbol(',')) {
              values.push(this.parseExpr());
            }
          }
          return { kind: 'ReturnStmt', values, loc };
        }
        case 'break':
          return { kind: 'BreakStmt', loc: this.loc(this.advance()) };
        case 'goto': {
          const loc = this.loc(this.advance());
          const label = this.expectIdentifier('label name');
          return { kind: 'GotoStmt', label: label.name, loc };
        }
      }
    }

    // Luau contextual 'continue' statement (only if not followed by '=', '(', '.', ':', '[', ',', or compound op)
    if (t.type === 'identifier' && t.value === 'continue') {
      const next = this.peek(1);
      const isContinueStmt =
        next.type === 'eof' ||
        (next.type === 'keyword' &&
          (next.value === 'end' ||
            next.value === 'else' ||
            next.value === 'elseif' ||
            next.value === 'until' ||
            next.value === 'local' ||
            next.value === 'return' ||
            next.value === 'if' ||
            next.value === 'for' ||
            next.value === 'while' ||
            next.value === 'repeat' ||
            next.value === 'do' ||
            next.value === 'function' ||
            next.value === 'break')) ||
        (next.type === 'symbol' && next.value === ';') ||
        (next.type === 'identifier' && next.line > t.line);
      if (isContinueStmt) {
        return { kind: 'ContinueStmt', loc: this.loc(this.advance()) };
      }
    }

    // Label statement ::name::
    if (t.type === 'symbol' && t.value === '::') {
      const loc = this.loc(this.advance());
      const label = this.expectIdentifier('label name');
      this.expectSymbol('::');
      return { kind: 'LabelStmt', label: label.name, loc };
    }

    // Assignment, compound assignment, or call statement
    const exprLoc = this.loc(t);
    const expr = this.parseSuffixedExpr();

    if (this.peek().type === 'symbol' && COMPOUND_OPS.has(this.peek().value)) {
      if (!this.isAssignable(expr)) {
        throw new ObfuscatorError('PARSE_ERROR', 'Invalid compound assignment target', exprLoc);
      }
      const op = this.advance().value as CompoundAssignStmt['operator'];
      const value = this.parseExpr();
      return { kind: 'CompoundAssignStmt', target: expr, operator: op, value, loc: exprLoc };
    }

    if (this.matchSymbol(',') || this.peek().type === 'symbol' && this.peek().value === '=') {
      const targets: Expression[] = [expr];
      // Re-check if we already consumed ','
      const prevTok = this.tokens[this.pos - 1];
      if (prevTok && prevTok.type === 'symbol' && prevTok.value === ',') {
        targets.push(this.parseSuffixedExpr());
        while (this.matchSymbol(',')) {
          targets.push(this.parseSuffixedExpr());
        }
      }
      for (const target of targets) {
        if (!this.isAssignable(target)) {
          throw new ObfuscatorError('PARSE_ERROR', 'Invalid assignment target', target.loc);
        }
      }
      this.expectSymbol('=');
      const values: Expression[] = [this.parseExpr()];
      while (this.matchSymbol(',')) {
        values.push(this.parseExpr());
      }
      return { kind: 'AssignStmt', targets, values, loc: exprLoc };
    }

    if (expr.kind !== 'CallExpr') {
      throw new ObfuscatorError(
        'PARSE_ERROR',
        'Expected assignment or function call statement',
        exprLoc
      );
    }

    return { kind: 'CallStmt', expression: expr, loc: exprLoc };
  }

  private isAssignable(expr: Expression): boolean {
    return expr.kind === 'Identifier' || expr.kind === 'MemberExpr' && expr.indexer === '.' || expr.kind === 'IndexExpr';
  }

  private parseLocalStmt(): Statement {
    const loc = this.loc(this.expectKeyword('local'));
    if (this.matchKeyword('function')) {
      const name = this.expectIdentifier('function name');
      const { params, hasVararg, body } = this.parseFunctionParamsAndBody();
      return { kind: 'LocalFunctionStmt', name, params, hasVararg, body, loc };
    }

    const names: IdentifierNode[] = [];
    const first = this.expectIdentifier('local variable name');
    this.trySkipTypeAnnotation();
    names.push(first);
    while (this.matchSymbol(',')) {
      const next = this.expectIdentifier('local variable name');
      this.trySkipTypeAnnotation();
      names.push(next);
    }

    const init: Expression[] = [];
    if (this.matchSymbol('=')) {
      init.push(this.parseExpr());
      while (this.matchSymbol(',')) {
        init.push(this.parseExpr());
      }
    }

    return { kind: 'LocalStmt', names, init, loc };
  }

  private parseFunctionStmt(): Statement {
    const loc = this.loc(this.expectKeyword('function'));
    const base = this.expectIdentifier('function name');
    const members: string[] = [];
    let method: string | null = null;
    while (this.matchSymbol('.')) {
      members.push(this.expectIdentifier('member name').name);
    }
    if (this.matchSymbol(':')) {
      method = this.expectIdentifier('method name').name;
    }
    const { params, hasVararg, body } = this.parseFunctionParamsAndBody();
    return { kind: 'FunctionStmt', base, members, method, params, hasVararg, body, loc };
  }

  private parseFunctionParamsAndBody(): {
    params: IdentifierNode[];
    hasVararg: boolean;
    body: Block;
  } {
    if (this.peek().type === 'symbol' && this.peek().value === '<') {
      this.skipGenericBracket();
      this.typeAnnotationsStripped++;
    }
    this.expectSymbol('(');
    const params: IdentifierNode[] = [];
    let hasVararg = false;
    if (!(this.peek().type === 'symbol' && this.peek().value === ')')) {
      while (true) {
        if (this.matchSymbol('...')) {
          hasVararg = true;
          this.trySkipTypeAnnotation();
          break;
        }
        const param = this.expectIdentifier('parameter name');
        this.trySkipTypeAnnotation();
        params.push(param);
        if (!this.matchSymbol(',')) break;
      }
    }
    this.expectSymbol(')');
    this.trySkipReturnType();
    const body = this.parseBlock();
    this.expectKeyword('end');
    return { params, hasVararg, body };
  }

  private parseIfStmt(): Statement {
    const loc = this.loc(this.expectKeyword('if'));
    const clauses: Array<{ condition: Expression; body: Block; loc: SourceLocation }> = [];
    const firstCond = this.parseExpr();
    this.expectKeyword('then');
    const firstBody = this.parseBlock();
    clauses.push({ condition: firstCond, body: firstBody, loc });

    while (this.peek().type === 'keyword' && this.peek().value === 'elseif') {
      const eLoc = this.loc(this.advance());
      const cond = this.parseExpr();
      this.expectKeyword('then');
      const body = this.parseBlock();
      clauses.push({ condition: cond, body, loc: eLoc });
    }

    let elseBody: Block | null = null;
    if (this.matchKeyword('else')) {
      elseBody = this.parseBlock();
    }
    this.expectKeyword('end');
    return { kind: 'IfStmt', clauses, elseBody, loc };
  }

  private parseForStmt(): Statement {
    const loc = this.loc(this.expectKeyword('for'));
    const firstVar = this.expectIdentifier('loop variable');
    this.trySkipTypeAnnotation();

    if (this.matchSymbol('=')) {
      const start = this.parseExpr();
      this.expectSymbol(',');
      const end = this.parseExpr();
      const step = this.matchSymbol(',') ? this.parseExpr() : null;
      this.expectKeyword('do');
      const body = this.parseBlock();
      this.expectKeyword('end');
      return { kind: 'ForNumericStmt', variable: firstVar, start, end, step, body, loc };
    }

    const variables: IdentifierNode[] = [firstVar];
    while (this.matchSymbol(',')) {
      const v = this.expectIdentifier('loop variable');
      this.trySkipTypeAnnotation();
      variables.push(v);
    }
    this.expectKeyword('in');
    const iterators: Expression[] = [this.parseExpr()];
    while (this.matchSymbol(',')) {
      iterators.push(this.parseExpr());
    }
    this.expectKeyword('do');
    const body = this.parseBlock();
    this.expectKeyword('end');
    return { kind: 'ForGenericStmt', variables, iterators, body, loc };
  }

  private parseExpr(minPrec = 0): Expression {
    this.enterDepth();
    try {
      let left = this.parseUnaryOrPrimary();

      // Luau type assertion: expr :: Type
      while (this.matchSymbol('::')) {
        this.typeAnnotationsStripped++;
        this.skipTypeExpr();
      }

      while (true) {
        const t = this.peek();
        const op = t.type === 'keyword' || t.type === 'symbol' ? t.value : '';
        const info = BINARY_PRECEDENCE[op];
        if (!info || info.prec < minPrec) break;

        this.advance();
        const nextMinPrec = info.rightAssoc ? info.prec : info.prec + 1;
        const right = this.parseExpr(nextMinPrec);
        left = {
          kind: 'BinaryExpr',
          operator: op,
          left,
          right,
          loc: left.loc,
        };
      }

      return left;
    } finally {
      this.exitDepth();
    }
  }

  private parseUnaryOrPrimary(): Expression {
    const t = this.peek();
    if (
      (t.type === 'symbol' && (t.value === '-' || t.value === '#')) ||
      (t.type === 'keyword' && t.value === 'not')
    ) {
      const loc = this.loc(this.advance());
      const argument = this.parseExpr(UNARY_PRECEDENCE);
      return {
        kind: 'UnaryExpr',
        operator: t.value as '-' | 'not' | '#',
        argument,
        loc,
      };
    }

    if (t.type === 'keyword' && t.value === 'nil') {
      return { kind: 'NilLiteral', loc: this.loc(this.advance()) };
    }
    if (t.type === 'keyword' && (t.value === 'true' || t.value === 'false')) {
      const tok = this.advance();
      return { kind: 'BooleanLiteral', value: tok.value === 'true', loc: this.loc(tok) };
    }
    if (t.type === 'number') {
      const tok = this.advance();
      return { kind: 'NumberLiteral', raw: tok.raw, loc: this.loc(tok) };
    }
    if (t.type === 'string') {
      const tok = this.advance();
      return {
        kind: 'StringLiteral',
        raw: tok.raw,
        value: tok.value,
        longBracketEq: tok.longBracketEq,
        loc: this.loc(tok),
      };
    }
    if (t.type === 'interp_string') {
      const tok = this.advance();
      return { kind: 'InterpStringLiteral', raw: tok.raw, loc: this.loc(tok) };
    }
    if (t.type === 'symbol' && t.value === '...') {
      return { kind: 'VarargLiteral', loc: this.loc(this.advance()) };
    }
    if (t.type === 'symbol' && t.value === '{') {
      return this.parseTableExpr();
    }
    if (t.type === 'keyword' && t.value === 'function') {
      const loc = this.loc(this.advance());
      const { params, hasVararg, body } = this.parseFunctionParamsAndBody();
      return { kind: 'FunctionExpr', params, hasVararg, body, loc };
    }
    if (t.type === 'keyword' && t.value === 'if') {
      return this.parseIfExpr();
    }

    return this.parseSuffixedExpr();
  }

  private parseIfExpr(): Expression {
    const loc = this.loc(this.expectKeyword('if'));
    const condition = this.parseExpr();
    this.expectKeyword('then');
    const consequent = this.parseExpr();
    const elseifClauses: Array<{ condition: Expression; consequent: Expression }> = [];
    while (this.matchKeyword('elseif')) {
      const eCond = this.parseExpr();
      this.expectKeyword('then');
      const eCons = this.parseExpr();
      elseifClauses.push({ condition: eCond, consequent: eCons });
    }
    this.expectKeyword('else');
    const alternate = this.parseExpr();
    return { kind: 'IfExpr', condition, consequent, elseifClauses, alternate, loc };
  }

  private parseSuffixedExpr(): Expression {
    let expr = this.parsePrimaryExpr();
    while (true) {
      const t = this.peek();
      if (t.type === 'symbol' && t.value === '.') {
        this.advance();
        const prop = this.expectIdentifier('property name');
        expr = {
          kind: 'MemberExpr',
          base: expr,
          property: prop.name,
          indexer: '.',
          loc: expr.loc,
        };
      } else if (t.type === 'symbol' && t.value === '[') {
        this.advance();
        const index = this.parseExpr();
        this.expectSymbol(']');
        expr = { kind: 'IndexExpr', base: expr, index, loc: expr.loc };
      } else if (t.type === 'symbol' && t.value === ':') {
        this.advance();
        const prop = this.expectIdentifier('method name');
        const methodBase: Expression = {
          kind: 'MemberExpr',
          base: expr,
          property: prop.name,
          indexer: ':',
          loc: expr.loc,
        };
        expr = this.parseCallExpr(methodBase);
      } else if (t.type === 'symbol' && (t.value === '(' || t.value === '{')) {
        expr = this.parseCallExpr(expr);
      } else if (t.type === 'string') {
        expr = this.parseCallExpr(expr);
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimaryExpr(): Expression {
    const t = this.peek();
    if (t.type === 'symbol' && t.value === '(') {
      const loc = this.loc(this.advance());
      const expression = this.parseExpr();
      this.expectSymbol(')');
      return { kind: 'GroupedExpr', expression, loc };
    }
    if (t.type === 'identifier') {
      this.advance();
      return {
        kind: 'Identifier',
        name: t.value,
        originalName: t.value,
        loc: this.loc(t),
      };
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Unexpected token ${t.type === 'eof' ? 'end of input' : JSON.stringify(t.value)} in expression`,
      this.loc(t)
    );
  }

  private parseCallExpr(callee: Expression): CallExpr {
    const t = this.peek();
    if (t.type === 'symbol' && t.value === '(') {
      this.advance();
      const args: Expression[] = [];
      if (!(this.peek().type === 'symbol' && this.peek().value === ')')) {
        args.push(this.parseExpr());
        while (this.matchSymbol(',')) {
          args.push(this.parseExpr());
        }
      }
      this.expectSymbol(')');
      return { kind: 'CallExpr', callee, args, style: 'paren', loc: callee.loc };
    }
    if (t.type === 'string') {
      const tok = this.advance();
      return {
        kind: 'CallExpr',
        callee,
        args: [
          {
            kind: 'StringLiteral',
            raw: tok.raw,
            value: tok.value,
            longBracketEq: tok.longBracketEq,
            loc: this.loc(tok),
          },
        ],
        style: 'string',
        loc: callee.loc,
      };
    }
    if (t.type === 'symbol' && t.value === '{') {
      const tbl = this.parseTableExpr();
      return { kind: 'CallExpr', callee, args: [tbl], style: 'table', loc: callee.loc };
    }
    throw new ObfuscatorError(
      'PARSE_ERROR',
      `Expected function arguments but found ${JSON.stringify(t.value)}`,
      this.loc(t)
    );
  }

  private parseTableExpr(): Expression {
    const loc = this.loc(this.expectSymbol('{'));
    const fields: TableField[] = [];
    while (!(this.peek().type === 'symbol' && this.peek().value === '}')) {
      const fLoc = this.loc();
      if (this.matchSymbol('[')) {
        const key = this.parseExpr();
        this.expectSymbol(']');
        this.expectSymbol('=');
        const value = this.parseExpr();
        fields.push({ kind: 'index', key, value, loc: fLoc });
      } else if (
        this.peek().type === 'identifier' &&
        this.peek(1).type === 'symbol' &&
        this.peek(1).value === '='
      ) {
        const name = this.advance().value;
        this.advance(); // '='
        const value = this.parseExpr();
        fields.push({ kind: 'name', name, value, loc: fLoc });
      } else {
        const value = this.parseExpr();
        fields.push({ kind: 'array', value, loc: fLoc });
      }
      if (!this.matchSymbol(',') && !this.matchSymbol(';')) {
        break;
      }
    }
    this.expectSymbol('}');
    return { kind: 'TableExpr', fields, loc };
  }
}

export function parseLuau(source: string): ParseResult {
  const { tokens, comments } = lexLuau(source);
  const parser = new LuauParser(tokens);
  const chunk = parser.parseChunk();
  return {
    chunk,
    tokens,
    comments,
    statementCount: parser.statementCount,
  };
}
