import {
  ObfuscatorError,
  type BannerColorMode,
  type BannerStyle,
  type IdentifierStyle,
  type IntegrityMode,
  type ObfuscationProfile,
  type ObfuscationTransforms,
  type ObfuscatorConfig,
  type OutputFormatMode,
  type PartialObfuscatorConfig,
  type RuntimeMode,
  type StringEncodingMode,
} from './types.ts';

export const OBFUSCATOR_ENGINE_VERSION = '3.0.0';
export const DEFAULT_MAX_SOURCE_BYTES = 20 * 1024 * 1024; // 20 MB
export const HARD_MAX_SOURCE_BYTES = 20 * 1024 * 1024; // 20 MB

const VALID_PROFILES = new Set<ObfuscationProfile>(['basic', 'advanced', 'extreme', 'custom']);
const VALID_IDENT_STYLES = new Set<IdentifierStyle>(['short', 'hex', 'confused']);
const VALID_STRING_MODES = new Set<StringEncodingMode>(['none', 'escape', 'xor', 'pool', 'mixed']);
const VALID_OUTPUT_FORMATS = new Set<OutputFormatMode>(['compact', 'readable']);
const VALID_RUNTIME_MODES = new Set<RuntimeMode>(['ast_direct', 'envelope']);
const VALID_INTEGRITY_MODES = new Set<IntegrityMode>(['entangled', 'standard', 'off']);
const VALID_BANNER_STYLES = new Set<BannerStyle>(['brutalist', 'blood_drip', 'minimal']);
const VALID_BANNER_COLORS = new Set<BannerColorMode>(['ansi24', 'monochrome']);

export const PROFILE_TRANSFORMS: Record<Exclude<ObfuscationProfile, 'custom'>, ObfuscationTransforms> = {
  // Light: minimal runtime overhead, direct AST output (no loadstring)
  basic: {
    stripComments: true,
    renameIdentifiers: true,
    identifierStyle: 'short',
    protectStrings: true,
    stringEncoding: 'escape',
    protectConstants: false,
    constantBooleans: false,
    opaquePredicates: false,
    controlFlowFlattening: false,
    antiTamper: false,
    cipherEnvelope: false,
  },
  // Strong: masked rolling XOR strings, multi-template constant protection, varied opaque predicates, direct AST
  advanced: {
    stripComments: true,
    renameIdentifiers: true,
    identifierStyle: 'hex',
    protectStrings: true,
    stringEncoding: 'pool',
    protectConstants: true,
    constantBooleans: true,
    opaquePredicates: true,
    controlFlowFlattening: false,
    antiTamper: true,
    cipherEnvelope: false,
  },
  // Extreme: mixed multi-strategy string pool, varied state-machine dispatch, entangled dual-lane staged envelope
  extreme: {
    stripComments: true,
    renameIdentifiers: true,
    identifierStyle: 'confused',
    protectStrings: true,
    stringEncoding: 'mixed',
    protectConstants: true,
    constantBooleans: true,
    opaquePredicates: true,
    controlFlowFlattening: true,
    antiTamper: true,
    cipherEnvelope: true,
  },
};

export const PROFILE_DESCRIPTIONS: Record<
  ObfuscationProfile,
  {
    label: string;
    tierName: 'Light' | 'Strong' | 'Extreme' | 'Custom';
    summary: string;
    legacyPreset: 'standard' | 'high' | 'extreme';
    defaultRuntime: RuntimeMode;
    defaultIntegrity: IntegrityMode;
  }
> = {
  basic: {
    label: 'Light',
    tierName: 'Light',
    summary: 'Comment stripping, scope-safe identifier renaming, and lossless string escaping. Zero runtime decoder or loadstring overhead.',
    legacyPreset: 'standard',
    defaultRuntime: 'ast_direct',
    defaultIntegrity: 'off',
  },
  advanced: {
    label: 'Strong',
    tierName: 'Strong',
    summary: 'Hex renaming, masked lazy string pool, multi-template constant encoding, and varied opaque predicates. Runs directly without loadstring.',
    legacyPreset: 'high',
    defaultRuntime: 'ast_direct',
    defaultIntegrity: 'standard',
  },
  extreme: {
    label: 'Extreme',
    tierName: 'Extreme',
    summary: 'Full pipeline with mixed multi-strategy string pool, masked control-flow dispatch, staged S-Box envelope, and entangled dual-lane integrity verification.',
    legacyPreset: 'extreme',
    defaultRuntime: 'envelope',
    defaultIntegrity: 'entangled',
  },
  custom: {
    label: 'Custom',
    tierName: 'Custom',
    summary: 'Configure every transform stage, runtime execution mode, integrity validation strategy, and banner style independently.',
    legacyPreset: 'high',
    defaultRuntime: 'ast_direct',
    defaultIntegrity: 'standard',
  },
};

export function mapLegacyPresetToProfile(preset?: string): ObfuscationProfile {
  const normalized = typeof preset === 'string' ? preset.trim().toLowerCase() : '';
  if (normalized === 'basic' || normalized === 'standard' || normalized === 'light') return 'basic';
  if (normalized === 'advanced' || normalized === 'high' || normalized === 'strong') return 'advanced';
  if (normalized === 'custom') return 'custom';
  return 'extreme';
}

export function resolveObfuscatorConfig(input: PartialObfuscatorConfig = {}): ObfuscatorConfig {
  const rawProfile = input.profile;
  const profile: ObfuscationProfile =
    rawProfile === undefined
      ? 'extreme'
      : rawProfile === 'light'
        ? 'basic'
        : rawProfile === 'strong'
          ? 'advanced'
          : rawProfile;

  if (!VALID_PROFILES.has(profile)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid profile "${String(rawProfile)}". Expected one of: light, strong, extreme, custom (or basic/advanced).`
    );
  }

  const baseTransforms: ObfuscationTransforms =
    profile === 'custom'
      ? { ...PROFILE_TRANSFORMS.advanced }
      : { ...PROFILE_TRANSFORMS[profile] };

  const mergedTransforms: ObfuscationTransforms = {
    ...baseTransforms,
    ...(input.transforms ?? {}),
  };

  // Reconcile runtimeMode with transforms.cipherEnvelope cleanly
  let runtimeMode: RuntimeMode;
  if (input.runtimeMode !== undefined) {
    if (!VALID_RUNTIME_MODES.has(input.runtimeMode)) {
      throw new ObfuscatorError(
        'INVALID_CONFIG',
        `Invalid runtimeMode "${String(input.runtimeMode)}". Expected: ast_direct, envelope.`
      );
    }
    runtimeMode = input.runtimeMode;
    mergedTransforms.cipherEnvelope = runtimeMode === 'envelope';
  } else {
    runtimeMode = mergedTransforms.cipherEnvelope ? 'envelope' : 'ast_direct';
  }

  let integrityMode: IntegrityMode;
  if (input.integrityMode !== undefined) {
    if (!VALID_INTEGRITY_MODES.has(input.integrityMode)) {
      throw new ObfuscatorError(
        'INVALID_CONFIG',
        `Invalid integrityMode "${String(input.integrityMode)}". Expected: entangled, standard, off.`
      );
    }
    integrityMode = input.integrityMode;
    mergedTransforms.antiTamper = integrityMode !== 'off';
  } else if (mergedTransforms.antiTamper) {
    integrityMode = profile === 'extreme' ? 'entangled' : 'standard';
  } else {
    integrityMode = 'off';
  }

  if (!VALID_IDENT_STYLES.has(mergedTransforms.identifierStyle)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid identifierStyle "${String(mergedTransforms.identifierStyle)}". Expected: short, hex, confused.`
    );
  }
  if (!VALID_STRING_MODES.has(mergedTransforms.stringEncoding)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid stringEncoding "${String(mergedTransforms.stringEncoding)}". Expected: none, escape, xor, pool, mixed.`
    );
  }
  if (!mergedTransforms.protectStrings) {
    mergedTransforms.stringEncoding = 'none';
  } else if (mergedTransforms.stringEncoding === 'none') {
    mergedTransforms.stringEncoding = 'escape';
  }

  const outputFormat: OutputFormatMode = input.outputFormat ?? 'compact';
  if (!VALID_OUTPUT_FORMATS.has(outputFormat)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid outputFormat "${String(outputFormat)}". Expected: compact, readable.`
    );
  }

  const bannerStyle: BannerStyle = input.banner?.style ?? 'blood_drip';
  if (!VALID_BANNER_STYLES.has(bannerStyle)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid banner.style "${String(bannerStyle)}". Expected: brutalist, blood_drip, minimal.`
    );
  }

  const bannerColorMode: BannerColorMode = input.banner?.colorMode ?? 'ansi24';
  if (!VALID_BANNER_COLORS.has(bannerColorMode)) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid banner.colorMode "${String(bannerColorMode)}". Expected: ansi24, monochrome.`
    );
  }

  const bannerCommentMode = input.banner?.commentMode ?? 'block';
  if (bannerCommentMode !== 'block' && bannerCommentMode !== 'line') {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `Invalid banner.commentMode "${String(bannerCommentMode)}". Expected: block, line.`
    );
  }

  const rawVersion = typeof input.version === 'string' ? input.version.trim() : '1.0.0';
  const version = (rawVersion || '1.0.0').replace(/[\r\n\x00-\x1f\x7f]/g, '').slice(0, 32);
  if (!version) {
    throw new ObfuscatorError('INVALID_CONFIG', 'Version tag must contain visible characters.');
  }

  const shardCount =
    input.shardCount === undefined
      ? profile === 'extreme'
        ? 6
        : profile === 'advanced'
          ? 4
          : 2
      : Math.round(input.shardCount);
  if (!Number.isFinite(shardCount) || shardCount < 1 || shardCount > 12) {
    throw new ObfuscatorError('INVALID_CONFIG', 'shardCount must be an integer between 1 and 12.');
  }

  const maxBytes = input.maxBytes ?? DEFAULT_MAX_SOURCE_BYTES;
  if (!Number.isFinite(maxBytes) || maxBytes < 64 || maxBytes > HARD_MAX_SOURCE_BYTES) {
    throw new ObfuscatorError(
      'INVALID_CONFIG',
      `maxBytes must be between 64 and ${HARD_MAX_SOURCE_BYTES}.`
    );
  }

  const rawWatermark =
    typeof input.banner?.watermark === 'string'
      ? input.banner.watermark.replace(/[\r\n\x00-\x1f\x7f]/g, '').trim().slice(0, 80)
      : undefined;

  const seed =
    typeof input.seed === 'string' && input.seed.trim().length > 0
      ? input.seed.trim().slice(0, 128)
      : undefined;

  return {
    profile,
    version,
    seed,
    outputFormat,
    runtimeMode,
    integrityMode,
    compatibilityMode: Boolean(input.compatibilityMode ?? true),
    robloxGuard: Boolean(input.robloxGuard ?? false),
    shardCount,
    maxBytes,
    transforms: mergedTransforms,
    banner: {
      enabled: input.banner?.enabled ?? true,
      style: bannerStyle,
      colorMode: bannerColorMode,
      includeMetadata: input.banner?.includeMetadata ?? true,
      commentMode: bannerCommentMode,
      watermark: rawWatermark || undefined,
    },
  };
}
