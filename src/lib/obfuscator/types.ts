export type ObfuscationProfile = 'basic' | 'advanced' | 'extreme' | 'custom';

export type IdentifierStyle = 'short' | 'hex' | 'confused';
export type StringEncodingMode = 'none' | 'escape' | 'xor' | 'pool' | 'mixed';
export type OutputFormatMode = 'compact' | 'readable';
export type RuntimeMode = 'ast_direct' | 'envelope';
export type IntegrityMode = 'entangled' | 'standard' | 'off';
export type BannerStyle = 'brutalist' | 'blood_drip' | 'minimal';
export type BannerColorMode = 'ansi24' | 'monochrome';

export interface ObfuscationTransforms {
  stripComments: boolean;
  renameIdentifiers: boolean;
  identifierStyle: IdentifierStyle;
  protectStrings: boolean;
  stringEncoding: StringEncodingMode;
  protectConstants: boolean;
  constantBooleans: boolean;
  opaquePredicates: boolean;
  controlFlowFlattening: boolean;
  antiTamper: boolean;
  cipherEnvelope: boolean;
}

export interface BannerConfig {
  enabled: boolean;
  style: BannerStyle;
  colorMode: BannerColorMode;
  includeMetadata: boolean;
  commentMode: 'block' | 'line';
  watermark?: string;
}

export interface ObfuscatorConfig {
  profile: ObfuscationProfile;
  version: string;
  seed?: string;
  outputFormat: OutputFormatMode;
  runtimeMode: RuntimeMode;
  integrityMode: IntegrityMode;
  compatibilityMode: boolean;
  robloxGuard: boolean;
  shardCount: number;
  maxBytes: number;
  transforms: ObfuscationTransforms;
  banner: BannerConfig;
}

export interface PartialObfuscatorConfig {
  profile?: ObfuscationProfile | 'light' | 'strong';
  version?: string;
  seed?: string;
  outputFormat?: OutputFormatMode;
  runtimeMode?: RuntimeMode;
  integrityMode?: IntegrityMode;
  compatibilityMode?: boolean;
  robloxGuard?: boolean;
  shardCount?: number;
  maxBytes?: number;
  transforms?: Partial<ObfuscationTransforms>;
  banner?: Partial<BannerConfig>;
}

export interface StageReport {
  stage:
    | 'source_validation'
    | 'lexical_analysis'
    | 'parsing'
    | 'syntax_validation'
    | 'scope_analysis'
    | 'identifier_transform'
    | 'constant_transform'
    | 'string_transform'
    | 'control_flow_transform'
    | 'code_generation'
    | 'output_validation'
    | 'integrity_finalize';
  label: string;
  status: 'ok' | 'skipped' | 'warning';
  durationMs: number;
  detail?: string;
}

export interface TransformStats {
  tokensScanned: number;
  statementsParsed: number;
  scopesAnalyzed: number;
  identifiersRenamed: number;
  stringsProtected: number;
  constantsProtected: number;
  predicatesInserted: number;
  blocksFlattened: number;
  typeAnnotationsStripped: number;
  unsupportedConstructsSkipped: number;
}

export interface IntegrityMetadata {
  engine: 'naero-luau-ast';
  engineVersion: string;
  profile: ObfuscationProfile;
  buildVersion: string;
  runtimeMode: RuntimeMode;
  integrityMode: IntegrityMode;
  seedHash: string;
  inputSha256: string;
  outputSha256: string;
  checksum: string;
  totalDurationMs: number;
  expansionRatio: number;
  generatedAt: string;
}

export interface ObfuscationResult {
  code: string;
  preset: 'standard' | 'high' | 'extreme';
  profile: ObfuscationProfile;
  runtimeMode: RuntimeMode;
  integrityMode: IntegrityMode;
  checksum: string;
  originalBytes: number;
  obfuscatedBytes: number;
  expansionRatio: number;
  totalDurationMs: number;
  layersApplied: string[];
  warnings: string[];
  unsupportedFeatures: string[];
  stages: StageReport[];
  stats: TransformStats;
  integrity: IntegrityMetadata;
  validationPassed: boolean;
  bannerPreview: string | null;
}

export interface SourceLocation {
  line: number;
  column: number;
  offset: number;
}

export type ObfuscatorErrorCode =
  | 'EMPTY_INPUT'
  | 'INPUT_TOO_LARGE'
  | 'LEX_ERROR'
  | 'PARSE_ERROR'
  | 'UNSUPPORTED_SYNTAX'
  | 'INVALID_CONFIG'
  | 'TRANSFORM_ERROR'
  | 'VALIDATION_ERROR'
  | 'CORRUPT_PAYLOAD';

export type TokenType =
  | 'identifier'
  | 'keyword'
  | 'number'
  | 'string'
  | 'interp_string'
  | 'symbol'
  | 'comment'
  | 'eof';

export interface Token extends SourceLocation {
  type: TokenType;
  value: string;
  raw: string;
  longBracketEq?: number;
}

export class ObfuscatorError extends Error {
  public readonly code: ObfuscatorErrorCode;
  public readonly location?: SourceLocation;

  constructor(code: ObfuscatorErrorCode, message: string, location?: SourceLocation) {
    super(message);
    this.name = 'ObfuscatorError';
    this.code = code;
    this.location = location;
  }
}

export interface ValidationReceipt {
  valid: boolean;
  reason: string;
  version: string | null;
  tier: string | null;
  status: string;
  serverTime: string;
  expiresAt: string | null;
  nonce: string | null;
  integrityToken: string;
  manifestDigest: string | null;
}

export interface SignedLoaderManifest {
  algorithm: 'HMAC-SHA256';
  version: string;
  contentType: 'text/plain; charset=utf-8';
  bytes: number;
  sha256: string;
  publishedAt: string;
  signature: string;
  signed: boolean;
  keySource: 'env' | 'ephemeral';
}
