import type { Block, Chunk, Expression, RawStmt, Statement } from '../ast.ts';
import { decodeLuaStringBytes } from '../lexer.ts';
import type { SeededRng } from '../prng.ts';
import type { StringEncodingMode } from '../types.ts';
import type { IdentifierAllocator } from './identifiers.ts';

export interface StringTransformResult {
  stringsProtected: number;
  skippedStrings: number;
  strategiesUsed: string[];
}

function bytesToDecimalEscapes(bytes: Uint8Array): string {
  let out = '"';
  for (let i = 0; i < bytes.length; i++) {
    out += `\\${String(bytes[i]).padStart(3, '0')}`;
  }
  out += '"';
  return out;
}

export function encodeRollingXor(bytes: Uint8Array, key: Uint8Array, salt: number): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const k = (key[i % key.length] + i * salt) & 0xff;
    out[i] = (bytes[i] ^ k) & 0xff;
  }
  return out;
}

export function encodeAffine(
  bytes: Uint8Array,
  key: Uint8Array,
  oddMul: number,
  salt: number
): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const k = (key[i % key.length] + i * salt) & 0xff;
    out[i] = (bytes[i] * oddMul + k) & 0xff;
  }
  return out;
}

export function encodeNibbleXor(bytes: Uint8Array, key: Uint8Array, salt: number): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const swapped = ((b << 4) | (b >>> 4)) & 0xff;
    const k = (key[i % key.length] + i * salt) & 0xff;
    out[i] = (swapped ^ k) & 0xff;
  }
  return out;
}

function modInverse256(odd: number): number {
  for (let x = 1; x < 256; x += 2) {
    if ((odd * x) % 256 === 1) return x;
  }
  throw new Error(`No multiplicative inverse mod 256 for ${odd}`);
}

/**
 * Lossless Luau string transformer with masked key tables and lazy memoized decoding.
 *
 * Strategies:
 *  - `escape`: decimal byte escapes (zero runtime decoder overhead)
 *  - `xor`: inline masked rolling XOR transform
 *  - `pool`: deduplicated pool with masked rolling XOR & lazy decode-once caching
 *  - `mixed`: deduplicated pool rotating per-string across 3 distinct transforms
 *    (0 = rolling XOR, 1 = affine modular multiply-add, 2 = nibble-swap XOR)
 *    using a per-build randomized key table & odd affine multiplier.
 *
 * NOTE: Transformations deter casual static extraction; they are NOT advertised as
 * unbreakable encryption.
 */
export function transformStrings(
  chunk: Chunk,
  mode: StringEncodingMode,
  allocator: IdentifierAllocator,
  rng: SeededRng
): StringTransformResult {
  if (mode === 'none') {
    return { stringsProtected: 0, skippedStrings: 0, strategiesUsed: [] };
  }

  let stringsProtected = 0;
  let skippedStrings = 0;
  const strategySet = new Set<string>();

  const needsRuntime = mode === 'xor' || mode === 'pool' || mode === 'mixed';
  const decoderFnName = needsRuntime ? allocator.next() : '';
  const bxorName = needsRuntime ? allocator.next() : '';
  const byteFnName = needsRuntime ? allocator.next() : '';
  const charFnName = needsRuntime ? allocator.next() : '';
  const concatFnName = needsRuntime ? allocator.next() : '';
  const keyTblName = needsRuntime ? allocator.next() : '';
  const keyMaskName = needsRuntime ? allocator.next() : '';
  const poolName = mode === 'pool' || mode === 'mixed' ? allocator.next() : '';
  const modeTblName = mode === 'mixed' ? allocator.next() : '';
  const cacheName = mode === 'pool' || mode === 'mixed' ? allocator.next() : '';

  const keyLen = rng.int(11, 19);
  const keyBytes = Uint8Array.from({ length: keyLen }, () => rng.int(17, 239));
  const keyBias = rng.int(23, 149);
  const salt = rng.oddInt(5, 47);
  const affineMul = rng.oddInt(7, 127);
  const affineInv = modInverse256(affineMul);

  const poolEntries: string[] = [];
  const poolModes: number[] = [];
  const poolIndexByHex = new Map<string, number>();

  const rewriteString = (expr: Expression): Expression => {
    if (expr.kind !== 'StringLiteral') return expr;
    const bytes = decodeLuaStringBytes(expr);
    if (!bytes) {
      skippedStrings++;
      return expr;
    }
    if (bytes.length === 0) {
      return expr;
    }

    stringsProtected++;
    if (mode === 'escape') {
      strategySet.add('escape');
      return {
        kind: 'RawExpr',
        code: bytesToDecimalEscapes(bytes),
        loc: expr.loc,
      };
    }

    if (mode === 'xor') {
      strategySet.add('masked_xor');
      const encoded = bytesToDecimalEscapes(encodeRollingXor(bytes, keyBytes, salt));
      return {
        kind: 'RawExpr',
        code: `${decoderFnName}(${encoded})`,
        loc: expr.loc,
      };
    }

    // pool or mixed: deduplicate exact byte sequences
    const hexKey = Buffer.from(bytes).toString('hex');
    let idx = poolIndexByHex.get(hexKey);
    if (idx === undefined) {
      idx = poolEntries.length + 1; // Lua 1-based indexing
      poolIndexByHex.set(hexKey, idx);
      if (mode === 'mixed') {
        const strat = rng.int(0, 2);
        poolModes.push(strat);
        if (strat === 0) {
          strategySet.add('masked_xor');
          poolEntries.push(bytesToDecimalEscapes(encodeRollingXor(bytes, keyBytes, salt)));
        } else if (strat === 1) {
          strategySet.add('affine_mod256');
          poolEntries.push(bytesToDecimalEscapes(encodeAffine(bytes, keyBytes, affineMul, salt)));
        } else {
          strategySet.add('nibble_swap_xor');
          poolEntries.push(bytesToDecimalEscapes(encodeNibbleXor(bytes, keyBytes, salt)));
        }
      } else {
        strategySet.add('masked_xor');
        poolEntries.push(bytesToDecimalEscapes(encodeRollingXor(bytes, keyBytes, salt)));
      }
    }
    return {
      kind: 'RawExpr',
      code: `${decoderFnName}(${idx})`,
      loc: expr.loc,
    };
  };

  const visitCallArgs = (expr: Expression & { kind: 'CallExpr' }): void => {
    if (expr.style === 'string' && expr.args.length === 1 && expr.args[0].kind === 'StringLiteral') {
      const rewritten = rewriteString(expr.args[0]);
      if (rewritten !== expr.args[0]) {
        expr.args[0] = rewritten;
        expr.style = 'paren';
        return;
      }
    }
    expr.args = expr.args.map(visitExpr);
  };

  const visitExpr = (expr: Expression): Expression => {
    switch (expr.kind) {
      case 'StringLiteral':
        return rewriteString(expr);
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
        visitCallArgs(expr);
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

  // Inject runtime decoder preamble ONLY if at least one string actually needs it
  if (stringsProtected > 0 && needsRuntime) {
    const pA = allocator.next();
    const pB = allocator.next();
    const pR = allocator.next();
    const pP = allocator.next();
    const pRa = allocator.next();
    const pRb = allocator.next();
    const pS = allocator.next();
    const pOut = allocator.next();
    const pI = allocator.next();
    const pK = allocator.next();
    const pByte = allocator.next();
    const pRes = allocator.next();
    const loc = { line: 1, column: 1, offset: 0 };

    // Store key biased so raw key bytes are never visible verbatim in source
    const maskedKeyCsv = Array.from(keyBytes, (b) => (b + keyBias) % 256).join(',');
    const preambleParts: string[] = [
      `local ${byteFnName},${charFnName},${concatFnName}=string.byte,string.char,table.concat`,
      `local ${bxorName}=(bit32 and bit32.bxor) or function(${pA},${pB}) local ${pR},${pP}=0,1 while ${pA}>0 or ${pB}>0 do local ${pRa},${pRb}=${pA}%2,${pB}%2 if ${pRa}~=${pRb} then ${pR}=${pR}+${pP} end ${pA}=(${pA}-${pRa})/2 ${pB}=(${pB}-${pRb})/2 ${pP}=${pP}*2 end return ${pR} end`,
      `local ${keyMaskName}={${maskedKeyCsv}} local ${keyTblName}={} for ${pI}=1,${keyLen} do ${keyTblName}[${pI}]=(${keyMaskName}[${pI}]-${keyBias})%256 end ${keyMaskName}=nil`,
    ];

    if (mode === 'xor') {
      preambleParts.push(
        `local function ${decoderFnName}(${pS}) local ${pOut}={} for ${pI}=1,#${pS} do local ${pK}=(${keyTblName}[((${pI}-1)%${keyLen})+1]+(${pI}-1)*${salt})%256 ${pOut}[${pI}]=${charFnName}(${bxorName}(${byteFnName}(${pS},${pI}),${pK})) end return ${concatFnName}(${pOut}) end`
      );
    } else if (mode === 'pool') {
      const pIdx = allocator.next();
      preambleParts.push(
        `local ${poolName}={${poolEntries.join(',')}}`,
        `local ${cacheName}={}`,
        `local function ${decoderFnName}(${pIdx}) local ${pRes}=${cacheName}[${pIdx}] if ${pRes}~=nil then return ${pRes} end local ${pS}=${poolName}[${pIdx}] ${poolName}[${pIdx}]=nil local ${pOut}={} for ${pI}=1,#${pS} do local ${pK}=(${keyTblName}[((${pI}-1)%${keyLen})+1]+(${pI}-1)*${salt})%256 ${pOut}[${pI}]=${charFnName}(${bxorName}(${byteFnName}(${pS},${pI}),${pK})) end ${pRes}=${concatFnName}(${pOut}) ${cacheName}[${pIdx}]=${pRes} return ${pRes} end`
      );
    } else {
      // mode === 'mixed': 3 distinct byte transforms + lazy decode-once + pool entry clearing
      const pIdx = allocator.next();
      const pStrat = allocator.next();
      const pT = allocator.next();
      preambleParts.push(
        `local ${poolName}={${poolEntries.join(',')}}`,
        `local ${modeTblName}={${poolModes.join(',')}}`,
        `local ${cacheName}={}`,
        `local function ${decoderFnName}(${pIdx}) local ${pRes}=${cacheName}[${pIdx}] if ${pRes}~=nil then return ${pRes} end local ${pS}=${poolName}[${pIdx}] local ${pStrat}=${modeTblName}[${pIdx}] ${poolName}[${pIdx}]=nil ${modeTblName}[${pIdx}]=nil local ${pOut}={} for ${pI}=1,#${pS} do local ${pK}=(${keyTblName}[((${pI}-1)%${keyLen})+1]+(${pI}-1)*${salt})%256 local ${pByte}=${byteFnName}(${pS},${pI}) if ${pStrat}==0 then ${pOut}[${pI}]=${charFnName}(${bxorName}(${pByte},${pK})) elseif ${pStrat}==1 then ${pOut}[${pI}]=${charFnName}(((${pByte}-${pK})%256*${affineInv})%256) else local ${pT}=${bxorName}(${pByte},${pK}) ${pOut}[${pI}]=${charFnName}(((${pT}%16)*16)+((${pT}-(${pT}%16))/16)) end end ${pRes}=${concatFnName}(${pOut}) ${cacheName}[${pIdx}]=${pRes} return ${pRes} end`
      );
    }

    const preambleStmts: RawStmt[] = preambleParts.map((code) => ({
      kind: 'RawStmt',
      code,
      loc,
    }));
    chunk.body.statements = [...preambleStmts, ...chunk.body.statements];
  }

  return { stringsProtected, skippedStrings, strategiesUsed: [...strategySet] };
}
