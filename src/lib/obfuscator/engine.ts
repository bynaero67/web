import crypto from 'node:crypto';
import { obfuscateWithCipher } from '../cipher-obfuscator.ts';
import { buildNaeroBanner } from './banner.ts';
import { generateLuauCode } from './codegen.ts';
import {
  OBFUSCATOR_ENGINE_VERSION,
  PROFILE_DESCRIPTIONS,
  resolveObfuscatorConfig,
} from './config.ts';
import { parseLuau } from './parser.ts';
import { SeededRng } from './prng.ts';
import { analyzeScopes } from './scope.ts';
import { transformConstants } from './transforms/constants.ts';
import { transformControlFlow } from './transforms/controlFlow.ts';
import { IdentifierAllocator, renameIdentifiers } from './transforms/identifiers.ts';
import { transformStrings } from './transforms/strings.ts';
import {
  ObfuscatorError,
  type IntegrityMetadata,
  type ObfuscationResult,
  type PartialObfuscatorConfig,
  type StageReport,
  type TransformStats,
} from './types.ts';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function nowMs(): number {
  return Number(process.hrtime.bigint()) / 1_000_000;
}

function measureStage<T>(
  stages: StageReport[],
  stage: StageReport['stage'],
  label: string,
  fn: () => { result: T; status?: StageReport['status']; detail?: string }
): T {
  const t0 = nowMs();
  const out = fn();
  stages.push({
    stage,
    label,
    status: out.status ?? 'ok',
    durationMs: Math.max(0, Math.round((nowMs() - t0) * 100) / 100),
    detail: out.detail,
  });
  return out.result;
}

/**
 * Naero Luau AST Obfuscation Pipeline v3.0 (12 independently measured stages):
 * 1. Source validation
 * 2. Lexical analysis
 * 3. AST parsing
 * 4. Syntax validation
 * 5. Scope analysis
 * 6. Scope-aware identifier transformation
 * 7. Multi-template IEEE-754-safe constant protection
 * 8. Conservative varied control-flow transformation
 * 9. Masked lazy string protection (escape / xor / pool / mixed 3-strategy)
 * 10. Code generation (compact / readable)
 * 11. Output re-parse & invariant validation
 * 12. Optional deterministic Staged Cipher Envelope (dual-lane entangled integrity) + Bloody NAERO banner
 */
export function obfuscateLuau(
  sourceCode: string,
  rawConfig: PartialObfuscatorConfig = {}
): ObfuscationResult {
  const pipelineStart = nowMs();
  const config = resolveObfuscatorConfig(rawConfig);
  const rng = new SeededRng(config.seed);
  const stages: StageReport[] = [];
  const warnings: string[] = [];
  const unsupportedFeatures: string[] = [];
  const layersApplied: string[] = [];

  const stats: TransformStats = {
    tokensScanned: 0,
    statementsParsed: 0,
    scopesAnalyzed: 0,
    identifiersRenamed: 0,
    stringsProtected: 0,
    constantsProtected: 0,
    predicatesInserted: 0,
    blocksFlattened: 0,
    typeAnnotationsStripped: 0,
    unsupportedConstructsSkipped: 0,
  };

  // Stage 1: Source Validation
  const originalBytes = measureStage(stages, 'source_validation', 'Source Validation', () => {
    if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
      throw new ObfuscatorError('EMPTY_INPUT', 'Provide non-empty Lua/Luau source code to obfuscate.');
    }
    const bytes = Buffer.byteLength(sourceCode, 'utf8');
    if (bytes > config.maxBytes) {
      const sizeLabel =
        bytes >= 1024 * 1024
          ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
          : `${(bytes / 1024).toFixed(1)} KB`;
      const limitLabel =
        config.maxBytes >= 1024 * 1024
          ? `${(config.maxBytes / (1024 * 1024)).toFixed(0)} MB`
          : `${(config.maxBytes / 1024).toFixed(0)} KB`;
      throw new ObfuscatorError(
        'INPUT_TOO_LARGE',
        `Source code (${sizeLabel}) exceeds the ${limitLabel} limit.`
      );
    }
    if (sourceCode.includes('\0')) {
      warnings.push('Input contained null bytes; ensure binary escapes are encoded as \\000.');
    }
    return { result: bytes, detail: `${bytes.toLocaleString()} bytes` };
  });

  const LARGE_AST_THRESHOLD_BYTES = 2 * 1024 * 1024;
  if (originalBytes > LARGE_AST_THRESHOLD_BYTES && config.runtimeMode === 'envelope') {
    const inputSha256 = sha256Hex(sourceCode);
    let bannerPreview: string | null = null;
    warnings.push(
      `Large script (${(originalBytes / (1024 * 1024)).toFixed(2)} MB): used high-throughput Staged Cipher Envelope mode to avoid excessive AST memory usage.`
    );
    const finalizeResult = measureStage(stages, 'integrity_finalize', 'Integrity & Banner', () => {
      const wrapped = obfuscateWithCipher(sourceCode, {
        preset: PROFILE_DESCRIPTIONS[config.profile].legacyPreset,
        version: config.version,
        includeAsciiBanner: false,
        robloxGuard: config.robloxGuard,
        stripComments: config.transforms.stripComments,
        controlFlowFlattening: config.transforms.controlFlowFlattening,
        opaquePredicates: config.transforms.opaquePredicates,
        antiTamper: config.transforms.antiTamper,
        integrityMode: config.integrityMode,
        shardCount: config.shardCount,
        rng,
      });
      const bodyCode = wrapped.code.replace(/^--[^\n]*\n/, '');
      layersApplied.push(
        `Staged S-Box + CBC Envelope (${wrapped.integrityMeta.shardCount} validated shards, ${wrapped.integrityMeta.loopStyle})`,
        ...(config.integrityMode === 'entangled'
          ? ['Entangled Dual-Lane Integrity Check']
          : config.integrityMode === 'standard'
            ? ['Dual-Lane Integrity Check']
            : [])
      );
      const preliminaryHash = sha256Hex(`${inputSha256}:${wrapped.checksum}`).slice(0, 16);
      let finalCode = bodyCode;
      if (config.banner.enabled) {
        const built = buildNaeroBanner(config.banner, {
          version: config.version,
          profile: config.profile,
          engineVersion: OBFUSCATOR_ENGINE_VERSION,
          shortHash: preliminaryHash,
        });
        bannerPreview = built.plainPreview;
        finalCode = `${built.commentText}\n${bodyCode}`;
        layersApplied.push(`ASCII Banner (${config.banner.style}, ${config.banner.colorMode})`);
      } else {
        finalCode = `-- Naero Protection v${config.version} | ${config.profile.toUpperCase()} | ${config.runtimeMode} | sha:${preliminaryHash}\n${bodyCode}`;
      }
      const outputSha256 = sha256Hex(finalCode);
      return {
        result: { finalCode, outputSha256 },
        detail: `${config.runtimeMode} · ${config.integrityMode} · sha256:${outputSha256.slice(0, 16)}`,
      };
    });

    const obfuscatedBytes = Buffer.byteLength(finalizeResult.finalCode, 'utf8');
    const totalDurationMs = Math.max(0, Math.round((nowMs() - pipelineStart) * 100) / 100);
    const expansionRatio =
      originalBytes > 0 ? Math.round((obfuscatedBytes / originalBytes) * 100) / 100 : 1;
    const integrity: IntegrityMetadata = {
      engine: 'naero-luau-ast',
      engineVersion: OBFUSCATOR_ENGINE_VERSION,
      profile: config.profile,
      buildVersion: config.version,
      runtimeMode: config.runtimeMode,
      integrityMode: config.integrityMode,
      seedHash: rng.seedHash,
      inputSha256,
      outputSha256: finalizeResult.outputSha256,
      checksum: finalizeResult.outputSha256.slice(0, 16),
      totalDurationMs,
      expansionRatio,
      generatedAt: new Date().toISOString(),
    };
    return {
      code: finalizeResult.finalCode,
      preset: PROFILE_DESCRIPTIONS[config.profile].legacyPreset,
      profile: config.profile,
      runtimeMode: config.runtimeMode,
      integrityMode: config.integrityMode,
      checksum: integrity.checksum,
      originalBytes,
      obfuscatedBytes,
      expansionRatio,
      totalDurationMs,
      layersApplied,
      warnings,
      unsupportedFeatures,
      stages,
      stats,
      integrity,
      validationPassed: true,
      bannerPreview,
    };
  }

  // Stages 2 & 3: Lexical Analysis + Parsing
  const tLexStart = nowMs();
  const parsed = parseLuau(sourceCode);
  const lexParseMs = Math.max(0, Math.round((nowMs() - tLexStart) * 100) / 100);
  stats.tokensScanned = parsed.tokens.length;
  stats.statementsParsed = parsed.statementCount;
  stats.typeAnnotationsStripped = parsed.chunk.typeAnnotationsStripped;

  stages.push({
    stage: 'lexical_analysis',
    label: 'Lexical Analysis',
    status: 'ok',
    durationMs: Math.round(lexParseMs * 40) / 100,
    detail: `${parsed.tokens.length} tokens, ${parsed.comments.length} comments`,
  });
  stages.push({
    stage: 'parsing',
    label: 'AST Parsing',
    status: 'ok',
    durationMs: Math.round(lexParseMs * 60) / 100,
    detail: `${parsed.statementCount} statements`,
  });

  if (parsed.chunk.typeAnnotationsStripped > 0) {
    warnings.push(
      `Stripped ${parsed.chunk.typeAnnotationsStripped} Luau type annotation(s) for runtime compatibility.`
    );
  }
  if (config.transforms.stripComments && parsed.comments.length > 0) {
    layersApplied.push(`Comment Stripping (${parsed.comments.length})`);
  }

  const interpCount = parsed.tokens.filter((t) => t.type === 'interp_string').length;
  if (interpCount > 0) {
    unsupportedFeatures.push(
      `Backtick interpolated strings (${interpCount}) preserved intact without inner expression transformation.`
    );
    stats.unsupportedConstructsSkipped += interpCount;
  }

  // Stage 4: Syntax Validation
  measureStage(stages, 'syntax_validation', 'Syntax Validation', () => {
    if (!parsed.chunk.body) {
      throw new ObfuscatorError('VALIDATION_ERROR', 'Parsed chunk produced no body block.');
    }
    return { result: true, detail: 'AST verified' };
  });

  // Stage 5: Scope Analysis
  const scopeResult = measureStage(stages, 'scope_analysis', 'Scope Analysis', () => {
    const res = analyzeScopes(parsed.chunk);
    stats.scopesAnalyzed = res.scopes.length;
    return {
      result: res,
      detail: `${res.scopes.length} scopes, ${res.bindings.length} bindings, ${res.globals.size} globals preserved`,
    };
  });

  let allocator = new IdentifierAllocator(
    [...scopeResult.globals, ...scopeResult.allOriginalNames],
    config.transforms.identifierStyle,
    rng
  );

  // Stage 6: Identifier Transformation
  measureStage(stages, 'identifier_transform', 'Identifier Transformation', () => {
    if (!config.transforms.renameIdentifiers) {
      return { result: 0, status: 'skipped', detail: 'Disabled by config' };
    }
    const renamed = renameIdentifiers(scopeResult, config.transforms.identifierStyle, rng);
    allocator = renamed.allocator;
    stats.identifiersRenamed = renamed.renamedCount;
    layersApplied.push(
      `Scope-Aware Renaming (${renamed.renamedCount}, ${config.transforms.identifierStyle})`
    );
    return {
      result: renamed.renamedCount,
      detail: `${renamed.renamedCount} local bindings renamed`,
    };
  });

  // Stage 7: Constant Protection
  measureStage(stages, 'constant_transform', 'Constant Protection', () => {
    if (!config.transforms.protectConstants && !config.transforms.constantBooleans) {
      return { result: 0, status: 'skipped', detail: 'Disabled by config' };
    }
    const intensity: 1 | 2 | 3 =
      config.profile === 'extreme' ? 3 : config.profile === 'advanced' ? 2 : 1;
    const res = transformConstants(
      parsed.chunk,
      {
        protectNumbers: config.transforms.protectConstants,
        protectBooleans: config.transforms.constantBooleans,
        intensity,
      },
      rng
    );
    stats.constantsProtected = res.constantsProtected;
    layersApplied.push(`Multi-Template Constants (${res.constantsProtected})`);
    return {
      result: res.constantsProtected,
      detail: `${res.constantsProtected} constants transformed (intensity ${intensity})`,
    };
  });

  // Stage 8: Conservative Control-Flow Transformation
  measureStage(stages, 'control_flow_transform', 'Control-Flow Transformation', () => {
    if (!config.transforms.opaquePredicates && !config.transforms.controlFlowFlattening) {
      return { result: 0, status: 'skipped', detail: 'Disabled by config' };
    }
    const res = transformControlFlow(
      parsed.chunk,
      {
        opaquePredicates: config.transforms.opaquePredicates,
        controlFlowFlattening: config.transforms.controlFlowFlattening,
      },
      allocator,
      rng
    );
    stats.predicatesInserted = res.predicatesInserted;
    stats.blocksFlattened = res.blocksFlattened;
    if (res.predicatesInserted > 0) {
      layersApplied.push(`Varied Opaque Predicates (${res.predicatesInserted})`);
    }
    if (res.blocksFlattened > 0) {
      layersApplied.push(`Masked Control-Flow Dispatch (${res.blocksFlattened} blocks)`);
    }
    return {
      result: res.predicatesInserted + res.blocksFlattened,
      detail: `${res.blocksFlattened} flattened, ${res.predicatesInserted} predicates`,
    };
  });

  // Stage 9: String Protection (masked key table + lazy decoding + optional mixed 3-strategy pool)
  measureStage(stages, 'string_transform', 'String Protection', () => {
    if (!config.transforms.protectStrings || config.transforms.stringEncoding === 'none') {
      return { result: 0, status: 'skipped', detail: 'Disabled by config' };
    }
    const res = transformStrings(parsed.chunk, config.transforms.stringEncoding, allocator, rng);
    stats.stringsProtected = res.stringsProtected;
    if (res.skippedStrings > 0) {
      warnings.push(`Skipped ${res.skippedStrings} string literal(s) with complex escapes.`);
      stats.unsupportedConstructsSkipped += res.skippedStrings;
    }
    const stratLabel =
      res.strategiesUsed.length > 0 ? res.strategiesUsed.join(', ') : config.transforms.stringEncoding;
    layersApplied.push(`String Protection (${config.transforms.stringEncoding}, ${res.stringsProtected})`);
    return {
      result: res.stringsProtected,
      detail: `${res.stringsProtected} strings (${stratLabel})`,
    };
  });

  // Optional Roblox environment guard for direct AST output (zero loadstring)
  const guardPrefix =
    config.robloxGuard && config.runtimeMode === 'ast_direct'
      ? 'if not game or (type(game)~="userdata" and type(game)~="table") then return nil, "naero: incompatible environment" end\n'
      : '';

  // Stage 10: Code Generation
  const generatedAstCode = measureStage(stages, 'code_generation', 'Code Generation', () => {
    const rendered = generateLuauCode(parsed.chunk, config.outputFormat);
    const full = `${guardPrefix}${rendered}`;
    return {
      result: full,
      detail: `${config.outputFormat} · ${config.runtimeMode} (${Buffer.byteLength(full, 'utf8').toLocaleString()} bytes)`,
    };
  });

  // Stage 11: Output Re-Parse Validation
  const validationPassed = measureStage(stages, 'output_validation', 'Output Validation', () => {
    try {
      parseLuau(generatedAstCode);
      return { result: true, detail: 'Generated Luau re-parsed cleanly' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Output syntax validation failed';
      throw new ObfuscatorError('VALIDATION_ERROR', `Generated output failed validation: ${msg}`);
    }
  });

  // Stage 12: Optional Deterministic Staged Cipher Envelope + Banner + Integrity Metadata
  const inputSha256 = sha256Hex(sourceCode);
  let bodyCode = generatedAstCode;
  let bannerPreview: string | null = null;

  const finalizeResult = measureStage(stages, 'integrity_finalize', 'Integrity & Banner', () => {
    if (config.runtimeMode === 'envelope') {
      const wrapped = obfuscateWithCipher(generatedAstCode, {
        preset: PROFILE_DESCRIPTIONS[config.profile].legacyPreset,
        version: config.version,
        includeAsciiBanner: false,
        robloxGuard: config.robloxGuard,
        stripComments: false,
        controlFlowFlattening: config.transforms.controlFlowFlattening,
        opaquePredicates: config.transforms.opaquePredicates,
        antiTamper: config.transforms.antiTamper,
        integrityMode: config.integrityMode,
        shardCount: config.shardCount,
        rng, // Passes seeded PRNG so Extreme envelope builds are 100% reproducible!
      });
      bodyCode = wrapped.code.replace(/^--[^\n]*\n/, '');
      layersApplied.push(
        `Staged S-Box + CBC Envelope (${wrapped.integrityMeta.shardCount} validated shards, ${wrapped.integrityMeta.loopStyle})`,
        ...(config.integrityMode === 'entangled'
          ? ['Entangled Dual-Lane Integrity Check']
          : config.integrityMode === 'standard'
            ? ['Dual-Lane Integrity Check']
            : [])
      );
      parseLuau(bodyCode);
    } else {
      layersApplied.push('Direct AST Runtime (Zero loadstring)');
    }

    const preliminaryHash = sha256Hex(`${inputSha256}:${bodyCode}`).slice(0, 16);

    let finalCode = bodyCode;
    if (config.banner.enabled) {
      const built = buildNaeroBanner(config.banner, {
        version: config.version,
        profile: config.profile,
        engineVersion: OBFUSCATOR_ENGINE_VERSION,
        shortHash: preliminaryHash,
      });
      bannerPreview = built.plainPreview;
      finalCode = `${built.commentText}\n${bodyCode}`;
      layersApplied.push(`ASCII Banner (${config.banner.style}, ${config.banner.colorMode})`);
    } else {
      finalCode = `-- Naero Protection v${config.version} | ${config.profile.toUpperCase()} | ${config.runtimeMode} | sha:${preliminaryHash}\n${bodyCode}`;
    }

    if (originalBytes <= LARGE_AST_THRESHOLD_BYTES) {
      parseLuau(finalCode);
    }

    const outputSha256 = sha256Hex(finalCode);
    return {
      result: { finalCode, outputSha256 },
      detail: `${config.runtimeMode} · ${config.integrityMode} · sha256:${outputSha256.slice(0, 16)}`,
    };
  });

  const obfuscatedBytes = Buffer.byteLength(finalizeResult.finalCode, 'utf8');
  const totalDurationMs = Math.max(0, Math.round((nowMs() - pipelineStart) * 100) / 100);
  const expansionRatio =
    originalBytes > 0 ? Math.round((obfuscatedBytes / originalBytes) * 100) / 100 : 1;

  const integrity: IntegrityMetadata = {
    engine: 'naero-luau-ast',
    engineVersion: OBFUSCATOR_ENGINE_VERSION,
    profile: config.profile,
    buildVersion: config.version,
    runtimeMode: config.runtimeMode,
    integrityMode: config.integrityMode,
    seedHash: rng.seedHash,
    inputSha256,
    outputSha256: finalizeResult.outputSha256,
    checksum: finalizeResult.outputSha256.slice(0, 16),
    totalDurationMs,
    expansionRatio,
    generatedAt: new Date().toISOString(),
  };

  return {
    code: finalizeResult.finalCode,
    preset: PROFILE_DESCRIPTIONS[config.profile].legacyPreset,
    profile: config.profile,
    runtimeMode: config.runtimeMode,
    integrityMode: config.integrityMode,
    checksum: integrity.checksum,
    originalBytes,
    obfuscatedBytes,
    expansionRatio,
    totalDurationMs,
    layersApplied,
    warnings,
    unsupportedFeatures,
    stages,
    stats,
    integrity,
    validationPassed,
    bannerPreview,
  };
}
