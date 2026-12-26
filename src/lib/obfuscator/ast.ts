import type { SourceLocation } from './types.ts';

export interface IdentifierNode {
  kind: 'Identifier';
  name: string;
  originalName: string;
  loc: SourceLocation;
  bindingId?: number;
  isGlobal?: boolean;
}

export interface NilLiteral {
  kind: 'NilLiteral';
  loc: SourceLocation;
}

export interface BooleanLiteral {
  kind: 'BooleanLiteral';
  value: boolean;
  loc: SourceLocation;
}

export interface NumberLiteral {
  kind: 'NumberLiteral';
  raw: string;
  loc: SourceLocation;
}

export interface StringLiteral {
  kind: 'StringLiteral';
  raw: string;
  value: string;
  longBracketEq?: number;
  loc: SourceLocation;
  /** True when used as a table field key or module path that should not be rewritten in compat mode */
  preserve?: boolean;
}

export interface InterpStringLiteral {
  kind: 'InterpStringLiteral';
  raw: string;
  loc: SourceLocation;
}

export interface VarargLiteral {
  kind: 'VarargLiteral';
  loc: SourceLocation;
}

export interface RawExpr {
  kind: 'RawExpr';
  code: string;
  loc: SourceLocation;
}

export interface RawStmt {
  kind: 'RawStmt';
  code: string;
  loc: SourceLocation;
}

export interface UnaryExpr {
  kind: 'UnaryExpr';
  operator: '-' | 'not' | '#';
  argument: Expression;
  loc: SourceLocation;
}

export interface BinaryExpr {
  kind: 'BinaryExpr';
  operator: string;
  left: Expression;
  right: Expression;
  loc: SourceLocation;
}

export interface IfExpr {
  kind: 'IfExpr';
  condition: Expression;
  consequent: Expression;
  elseifClauses: Array<{ condition: Expression; consequent: Expression }>;
  alternate: Expression;
  loc: SourceLocation;
}

export interface MemberExpr {
  kind: 'MemberExpr';
  base: Expression;
  property: string;
  indexer: '.' | ':';
  loc: SourceLocation;
}

export interface IndexExpr {
  kind: 'IndexExpr';
  base: Expression;
  index: Expression;
  loc: SourceLocation;
}

export interface CallExpr {
  kind: 'CallExpr';
  callee: Expression;
  args: Expression[];
  style: 'paren' | 'string' | 'table';
  loc: SourceLocation;
}

export interface FunctionExpr {
  kind: 'FunctionExpr';
  params: IdentifierNode[];
  hasVararg: boolean;
  body: Block;
  loc: SourceLocation;
}

export interface TableField {
  kind: 'index' | 'name' | 'array';
  key?: Expression;
  name?: string;
  value: Expression;
  loc: SourceLocation;
}

export interface TableExpr {
  kind: 'TableExpr';
  fields: TableField[];
  loc: SourceLocation;
}

export interface GroupedExpr {
  kind: 'GroupedExpr';
  expression: Expression;
  loc: SourceLocation;
}

export type Expression =
  | IdentifierNode
  | NilLiteral
  | BooleanLiteral
  | NumberLiteral
  | StringLiteral
  | InterpStringLiteral
  | VarargLiteral
  | RawExpr
  | UnaryExpr
  | BinaryExpr
  | IfExpr
  | MemberExpr
  | IndexExpr
  | CallExpr
  | FunctionExpr
  | TableExpr
  | GroupedExpr;

export interface LocalStmt {
  kind: 'LocalStmt';
  names: IdentifierNode[];
  init: Expression[];
  loc: SourceLocation;
}

export interface LocalFunctionStmt {
  kind: 'LocalFunctionStmt';
  name: IdentifierNode;
  params: IdentifierNode[];
  hasVararg: boolean;
  body: Block;
  loc: SourceLocation;
}

export interface FunctionStmt {
  kind: 'FunctionStmt';
  base: IdentifierNode;
  members: string[];
  method: string | null;
  params: IdentifierNode[];
  hasVararg: boolean;
  body: Block;
  loc: SourceLocation;
}

export interface AssignStmt {
  kind: 'AssignStmt';
  targets: Expression[];
  values: Expression[];
  loc: SourceLocation;
}

export interface CompoundAssignStmt {
  kind: 'CompoundAssignStmt';
  target: Expression;
  operator: '+=' | '-=' | '*=' | '/=' | '//=' | '%=' | '^=' | '..=';
  value: Expression;
  loc: SourceLocation;
}

export interface CallStmt {
  kind: 'CallStmt';
  expression: CallExpr;
  loc: SourceLocation;
}

export interface DoStmt {
  kind: 'DoStmt';
  body: Block;
  loc: SourceLocation;
}

export interface WhileStmt {
  kind: 'WhileStmt';
  condition: Expression;
  body: Block;
  loc: SourceLocation;
}

export interface RepeatStmt {
  kind: 'RepeatStmt';
  body: Block;
  condition: Expression;
  loc: SourceLocation;
}

export interface IfStmt {
  kind: 'IfStmt';
  clauses: Array<{ condition: Expression; body: Block; loc: SourceLocation }>;
  elseBody: Block | null;
  loc: SourceLocation;
}

export interface ForNumericStmt {
  kind: 'ForNumericStmt';
  variable: IdentifierNode;
  start: Expression;
  end: Expression;
  step: Expression | null;
  body: Block;
  loc: SourceLocation;
}

export interface ForGenericStmt {
  kind: 'ForGenericStmt';
  variables: IdentifierNode[];
  iterators: Expression[];
  body: Block;
  loc: SourceLocation;
}

export interface ReturnStmt {
  kind: 'ReturnStmt';
  values: Expression[];
  loc: SourceLocation;
}

export interface BreakStmt {
  kind: 'BreakStmt';
  loc: SourceLocation;
}

export interface ContinueStmt {
  kind: 'ContinueStmt';
  loc: SourceLocation;
}

export interface GotoStmt {
  kind: 'GotoStmt';
  label: string;
  loc: SourceLocation;
}

export interface LabelStmt {
  kind: 'LabelStmt';
  label: string;
  loc: SourceLocation;
}

export type Statement =
  | LocalStmt
  | LocalFunctionStmt
  | FunctionStmt
  | AssignStmt
  | CompoundAssignStmt
  | CallStmt
  | DoStmt
  | WhileStmt
  | RepeatStmt
  | IfStmt
  | ForNumericStmt
  | ForGenericStmt
  | ReturnStmt
  | BreakStmt
  | ContinueStmt
  | GotoStmt
  | LabelStmt
  | RawStmt;

export interface Block {
  statements: Statement[];
}

export interface Chunk {
  kind: 'Chunk';
  body: Block;
  typeAnnotationsStripped: number;
}
