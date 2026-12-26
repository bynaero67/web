import type { BannerConfig, BannerStyle, ObfuscationProfile } from './types.ts';

const ESC = '\x1b';
const RESET = `${ESC}[0m`;

type RGB = readonly [number, number, number];

// NAERO Phantom Black design palette (matches src/lib/designSystem.ts & src/index.css)
const NAERO_RGB = {
  crystal: [245, 245, 247] as RGB, // #F5F5F7
  silverBright: [185, 192, 204] as RGB, // #B9C0CC
  silver: [163, 171, 184] as RGB, // #A3ABB8
  iceSteel: [140, 171, 201] as RGB, // #8CABC9
  steel: [141, 151, 166] as RGB, // #8D97A6
  mutedSlate: [116, 122, 135] as RGB, // #747A87
  iron: [95, 102, 117] as RGB, // #5F6675
  gunmetal: [72, 74, 81] as RGB, // #484A51
  charcoal: [54, 56, 63] as RGB, // #36383F
  elevated: [44, 47, 53] as RGB, // #2C2F35
  obsidian: [33, 34, 36] as RGB, // #212224
};

// Vertical gradient stops: Crystal White crown -> Silver -> Ice Steel sheen -> Iron -> Charcoal drips
const VERTICAL_GRADIENT: readonly { pos: number; rgb: RGB }[] = [
  { pos: 0.0, rgb: NAERO_RGB.crystal },
  { pos: 0.24, rgb: NAERO_RGB.silverBright },
  { pos: 0.48, rgb: NAERO_RGB.iceSteel },
  { pos: 0.72, rgb: NAERO_RGB.iron },
  { pos: 1.0, rgb: NAERO_RGB.charcoal },
];

// Subtle horizontal metallic sheen stops for depth across letters
const HORIZONTAL_SHEEN: readonly { pos: number; rgb: RGB }[] = [
  { pos: 0.0, rgb: NAERO_RGB.silverBright },
  { pos: 0.45, rgb: NAERO_RGB.crystal },
  { pos: 0.65, rgb: NAERO_RGB.iceSteel },
  { pos: 1.0, rgb: NAERO_RGB.steel },
];

// Exact "Bloody" FIGlet font (patorjk.com / Bloody.flf by patorjk, April 17, 2008)
const BLOODY_ART: readonly string[] = [
  ' ███▄    █  ▄▄▄      ▓█████  ██▀███   ▒█████  ',
  ' ██ ▀█   █ ▒████▄    ▓█   ▀ ▓██ ▒ ██▒▒██▒  ██▒',
  '▓██  ▀█ ██▒▒██  ▀█▄  ▒███   ▓██ ░▄█ ▒▒██░  ██▒',
  '▓██▒  ▐▌██▒░██▄▄▄▄██ ▒▓█  ▄ ▒██▀▀█▄  ▒██   ██░',
  '▒██░   ▓██░ ▓█   ▓██▒░▒████▒░██▓ ▒██▒░ ████▓▒░',
  '░ ▒░   ▒ ▒  ▒▒   ▓▒█░░░ ▒░ ░░ ▒▓ ░▒▓░░ ▒░▒░▒░ ',
  '░ ░░   ░ ▒░  ▒   ▒▒ ░ ░ ░  ░  ░▒ ░ ▒░  ░ ▒ ▒░ ',
  '   ░   ░ ░   ░   ▒      ░     ░░   ░ ░ ░ ░ ▒  ',
  '         ░       ░  ░   ░  ░   ░         ░ ░  ',
];

const BRUTALIST_ART: readonly string[] = [
  '███╗   ██╗   █████╗   ███████╗  ██████╗    ██████╗',
  '████╗  ██║  ██╔══██╗  ██╔════╝  ██╔══██╗  ██╔═══██╗',
  '██╔██╗ ██║  ███████║  █████╗    ██████╔╝  ██║   ██║',
  '██║╚██╗██║  ██╔══██║  ██╔══╝    ██╔══██╗  ██║   ██║',
  '██║ ╚████║  ██║  ██║  ███████╗  ██║  ██║  ╚██████╔╝',
  '╚═╝  ╚═══╝  ╚═╝  ╚═╝  ╚══════╝  ╚═╝  ╚═╝   ╚═════╝',
];

const MINIMAL_ART: readonly string[] = [
  '╔╗╔ ╔═╗ ╔═╗ ╦═╗ ╔═╗',
  '║║║ ╠═╣ ║╣  ╠╦╝ ║ ║',
  '╝╚╝ ╩ ╩ ╚═╝ ╩╚═ ╚═╝',
];

function ansiFg([r, g, b]: RGB): string {
  return `${ESC}[38;2;${r};${g};${b}m`;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [
    clampByte(a[0] + (b[0] - a[0]) * k),
    clampByte(a[1] + (b[1] - a[1]) * k),
    clampByte(a[2] + (b[2] - a[2]) * k),
  ];
}

function sampleStops(stops: readonly { pos: number; rgb: RGB }[], t: number): RGB {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const start = stops[i];
    const end = stops[i + 1];
    if (clamped >= start.pos && clamped <= end.pos) {
      const localT = (clamped - start.pos) / Math.max(0.0001, end.pos - start.pos);
      return lerpRgb(start.rgb, end.rgb, localT);
    }
  }
  return stops[stops.length - 1].rgb;
}

function sanitizeCommentText(input: string): string {
  // Strip control characters and ANSI escapes from user-supplied tags
  return input
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();
}

function pickSafeLongBracketEq(content: string): number {
  let eq = 1;
  while (content.includes(`]${'='.repeat(eq)}]`)) {
    eq++;
  }
  return eq;
}

function colorizeRule(rule: string): string {
  let out = '';
  let lastCode = '';
  const len = Math.max(1, rule.length - 1);
  for (let i = 0; i < rule.length; i++) {
    const t = i / len;
    // Soft metallic edge fade: gunmetal -> ice steel center -> gunmetal
    const edgeFactor = 1 - Math.abs(t * 2 - 1);
    const rgb = lerpRgb(NAERO_RGB.elevated, NAERO_RGB.iron, edgeFactor * 0.9);
    const code = ansiFg(rgb);
    if (code !== lastCode) {
      out += code;
      lastCode = code;
    }
    out += rule[i];
  }
  return `${out}${RESET}`;
}

function colorizeArtLine(
  line: string,
  rowIdx: number,
  totalRows: number,
  style: BannerStyle
): string {
  const ty = rowIdx / Math.max(1, totalRows - 1);
  const vBase = sampleStops(VERTICAL_GRADIENT, ty);
  const len = Math.max(1, line.length - 1);

  let out = '';
  let lastCode = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === ' ') {
      out += ' ';
      continue;
    }

    const tx = i / len;
    const hSheen = sampleStops(HORIZONTAL_SHEEN, tx);
    // Diagonal 2D blend combining top-to-bottom gradient with subtle left-to-right sheen
    let rgb = lerpRgb(vBase, hSheen, 0.24);

    if (style === 'brutalist') {
      if (ch === '╗' || ch === '╝' || ch === '╚' || ch === '╔' || ch === '═' || ch === '║') {
        rgb = lerpRgb(NAERO_RGB.gunmetal, NAERO_RGB.charcoal, ty);
      } else if (rowIdx === 0 && ch === '█') {
        rgb = lerpRgb(NAERO_RGB.crystal, NAERO_RGB.iceSteel, tx * 0.35);
      }
    } else if (style === 'blood_drip') {
      // Match the dithered depth of patorjk's Bloody font using the NAERO palette
      if (ch === '█' || ch === '▀' || ch === '▄' || ch === '▐' || ch === '▌') {
        rgb = lerpRgb(vBase, hSheen, 0.32);
      } else if (ch === '▓') {
        rgb = lerpRgb(rgb, NAERO_RGB.elevated, 0.18);
      } else if (ch === '▒') {
        rgb = lerpRgb(rgb, NAERO_RGB.elevated, 0.36);
      } else if (ch === '░') {
        // Keep faint trailing drips clearly legible against #0F1016
        const faded = lerpRgb(rgb, NAERO_RGB.obsidian, 0.45);
        rgb = lerpRgb(faded, NAERO_RGB.iron, 0.22);
      }
    } else if (rowIdx === 0) {
      rgb = lerpRgb(NAERO_RGB.crystal, NAERO_RGB.iceSteel, tx * 0.4);
    }

    const code = ansiFg(rgb);
    if (code !== lastCode) {
      out += code;
      lastCode = code;
    }
    out += ch;
  }
  return `${out}${RESET}`;
}

export interface BannerMeta {
  version: string;
  profile: ObfuscationProfile;
  engineVersion: string;
  shortHash?: string;
}

export interface BuiltBanner {
  commentText: string;
  plainPreview: string;
  rawLines: string[];
}

/**
 * Generates the Naero ASCII banner strictly wrapped inside valid Luau comments.
 * Default style uses patorjk.com's Bloody FIGlet font colored with a 24-bit ANSI
 * gradient mapped to the NAERO Phantom Black palette.
 * Bracket delimiter level is computed dynamically so banner content can never terminate the comment.
 */
export function buildNaeroBanner(config: BannerConfig, meta: BannerMeta): BuiltBanner {
  const art =
    config.style === 'blood_drip'
      ? BLOODY_ART
      : config.style === 'minimal'
        ? MINIMAL_ART
        : BRUTALIST_ART;

  const cleanVer = sanitizeCommentText(meta.version).replace(/^v/i, '') || '1.0.0';
  const cleanEngine = sanitizeCommentText(meta.engineVersion) || '2.0.0';
  const cleanProfile = meta.profile.toUpperCase();
  const cleanHash = meta.shortHash ? sanitizeCommentText(meta.shortHash).slice(0, 16) : '';
  const cleanWatermark = config.watermark ? sanitizeCommentText(config.watermark).slice(0, 80) : '';

  const width = art.reduce((max, line) => Math.max(max, line.length), 46);
  const hr = '━'.repeat(Math.max(24, width));
  const metaParts = [
    'NAERO PROTECTION',
    `v${cleanVer}`,
    `PROFILE:${cleanProfile}`,
    `ENGINE:${cleanEngine}`,
  ];
  if (cleanHash) metaParts.push(`SHA:${cleanHash}`);
  const metaLine = metaParts.join(' // ');

  const plainLines: string[] = [
    hr,
    ...art,
    ...(config.includeMetadata ? [hr, metaLine] : []),
    ...(config.includeMetadata ? ['SOURCE PROTECTION // naero.cyou'] : []),
    ...(cleanWatermark ? [cleanWatermark] : []),
    hr,
  ];

  const cCrystal = ansiFg(NAERO_RGB.crystal);
  const cIce = ansiFg(NAERO_RGB.iceSteel);
  const cSilver = ansiFg(NAERO_RGB.silver);
  const cSlate = ansiFg(NAERO_RGB.mutedSlate);
  const cSep = ansiFg(NAERO_RGB.gunmetal);

  const renderLines =
    config.colorMode === 'ansi24'
      ? [
          colorizeRule(hr),
          ...art.map((line, idx) => colorizeArtLine(line, idx, art.length, config.style)),
          ...(config.includeMetadata
            ? [
                colorizeRule(hr),
                `${cCrystal}NAERO PROTECTION${RESET} ${cSep}//${RESET} ${cIce}v${cleanVer}${RESET} ${cSep}//${RESET} ${cSilver}PROFILE:${cleanProfile}${RESET} ${cSep}//${RESET} ${cSlate}ENGINE:${cleanEngine}${cleanHash ? ` // SHA:${cleanHash}` : ''}${RESET}`,
                `${cSilver}SOURCE PROTECTION${RESET} ${cSep}//${RESET} ${cIce}naero.cyou${RESET}`,
              ]
            : []),
          ...(cleanWatermark ? [`${cSlate}${cleanWatermark}${RESET}`] : []),
          colorizeRule(hr),
        ]
      : plainLines;

  let commentText = '';
  if (config.commentMode === 'line') {
    commentText = renderLines.map((l) => `-- ${l}`).join('\n');
  } else {
    const body = renderLines.join('\n');
    const eq = pickSafeLongBracketEq(body);
    const open = `--[${'='.repeat(eq)}[`;
    const close = `]${'='.repeat(eq)}]`;
    commentText = `${open}\n${body}\n${close}`;
  }

  return {
    commentText,
    plainPreview: plainLines.join('\n'),
    rawLines: renderLines,
  };
}
