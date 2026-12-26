export { obfuscateLuau } from './engine.ts';
export { buildNaeroBanner } from './banner.ts';
export {
  DEFAULT_MAX_SOURCE_BYTES,
  HARD_MAX_SOURCE_BYTES,
  OBFUSCATOR_ENGINE_VERSION,
  PROFILE_DESCRIPTIONS,
  PROFILE_TRANSFORMS,
  mapLegacyPresetToProfile,
  resolveObfuscatorConfig,
} from './config.ts';
export { lexLuau, decodeLuaStringBytes, parseLuauNumberLiteral } from './lexer.ts';
export { parseLuau } from './parser.ts';
export { analyzeScopes, RESERVED_GLOBALS } from './scope.ts';
export { generateLuauCode } from './codegen.ts';
export { SeededRng } from './prng.ts';
export { buildNumberExpr } from './transforms/constants.ts';
export { encodeAffine, encodeNibbleXor, encodeRollingXor } from './transforms/strings.ts';
export { ObfuscatorError } from './types.ts';
export type {
  BannerColorMode,
  BannerConfig,
  BannerStyle,
  IdentifierStyle,
  IntegrityMetadata,
  IntegrityMode,
  ObfuscationProfile,
  ObfuscationResult,
  ObfuscationTransforms,
  ObfuscatorConfig,
  OutputFormatMode,
  PartialObfuscatorConfig,
  RuntimeMode,
  SourceLocation,
  StageReport,
  StringEncodingMode,
  TransformStats,
} from './types.ts';
