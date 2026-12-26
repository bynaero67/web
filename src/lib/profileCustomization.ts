import type { CSSProperties } from 'react';

export type FontCategory = 'Pixel' | 'Modern' | 'Futuristic' | 'Elegant' | 'Monospace';
export type CustomSliderStyle = 'phantom' | 'minimal' | 'neon' | 'glass' | 'pixel' | 'gradient' | 'compact';
export type CustomToggleStyle = 'phantom' | 'minimal' | 'glass' | 'neon' | 'compact' | 'pixel' | 'futuristic' | 'pill' | 'circle' | 'segmented';

export type NameEffectStyle = 'solid' | 'gradient' | 'pop' | 'toon' | 'glow';

export type BannerPresetId =
  | 'phantom-black'
  | 'abstract-waves'
  | 'cyber-grid'
  | '8bit-world'
  | 'aurora'
  | 'galaxy'
  | 'liquid-chrome'
  | 'monochrome'
  | 'dark-geometry'
  | 'neon-city'
  | 'winter-wonderland'
  | 'christmas-night'
  | 'custom';

export interface ProfileFontDef {
  id: string;
  name: string;
  category: FontCategory;
  family: string;
  googleSpec: string;
  weights: number[];
  recommendedWeight: number;
  fallback: 'monospace' | 'sans-serif' | 'serif';
}

export interface ProfileCustomization {
  // Banner
  bannerPreset: BannerPresetId;
  customBannerUrl: string | null;
  bannerZoom: number;
  bannerOffsetX: number;
  bannerOffsetY: number;
  bannerHeight: number;
  bannerRounded: boolean;
  bannerOverlayOpacity: number;
  bannerBlur: number;

  // Font (Display Name)
  usernameFont: string;
  usernameWeight: number;
  usernameLetterSpacing: number;
  usernameSize: number;

  // Discord Nitro-style Display Name Color & Effect
  nameEffect: NameEffectStyle;
  usernameColor: string;
  nameSecondaryColor: string;
  nameGradientAngle: number;
  nameGradientAnimated: boolean;
}

/* -------------------------------------------------------------------------- */
/*  FONTS (19 curated fonts across 5 categories)                              */
/* -------------------------------------------------------------------------- */
export const PROFILE_FONT_CATEGORIES: FontCategory[] = [
  'Pixel',
  'Modern',
  'Futuristic',
  'Elegant',
  'Monospace',
];

export const PROFILE_FONTS: ProfileFontDef[] = [
  // Pixel
  { id: 'Press Start 2P', name: 'Press Start 2P', category: 'Pixel', family: "'Press Start 2P', monospace", googleSpec: 'Press+Start+2P', weights: [400], recommendedWeight: 400, fallback: 'monospace' },
  { id: 'VT323', name: 'VT323', category: 'Pixel', family: "'VT323', monospace", googleSpec: 'VT323', weights: [400], recommendedWeight: 400, fallback: 'monospace' },
  { id: 'Pixelify Sans', name: 'Pixelify Sans', category: 'Pixel', family: "'Pixelify Sans', monospace", googleSpec: 'Pixelify+Sans:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 600, fallback: 'monospace' },
  { id: 'Silkscreen', name: 'Silkscreen', category: 'Pixel', family: "'Silkscreen', monospace", googleSpec: 'Silkscreen:wght@400;700', weights: [400, 700], recommendedWeight: 400, fallback: 'monospace' },
  // Modern
  { id: 'Inter', name: 'Inter', category: 'Modern', family: "'Inter', sans-serif", googleSpec: 'Inter:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'sans-serif' },
  { id: 'Manrope', name: 'Manrope', category: 'Modern', family: "'Manrope', sans-serif", googleSpec: 'Manrope:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'sans-serif' },
  { id: 'Outfit', name: 'Outfit', category: 'Modern', family: "'Outfit', sans-serif", googleSpec: 'Outfit:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'sans-serif' },
  { id: 'Plus Jakarta Sans', name: 'Plus Jakarta Sans', category: 'Modern', family: "'Plus Jakarta Sans', sans-serif", googleSpec: 'Plus+Jakarta+Sans:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 700, fallback: 'sans-serif' },
  { id: 'Space Grotesk', name: 'Space Grotesk', category: 'Modern', family: "'Space Grotesk', sans-serif", googleSpec: 'Space+Grotesk:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 600, fallback: 'sans-serif' },
  // Futuristic
  { id: 'Orbitron', name: 'Orbitron', category: 'Futuristic', family: "'Orbitron', sans-serif", googleSpec: 'Orbitron:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'sans-serif' },
  { id: 'Audiowide', name: 'Audiowide', category: 'Futuristic', family: "'Audiowide', sans-serif", googleSpec: 'Audiowide', weights: [400], recommendedWeight: 400, fallback: 'sans-serif' },
  { id: 'Exo 2', name: 'Exo 2', category: 'Futuristic', family: "'Exo 2', sans-serif", googleSpec: 'Exo+2:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'sans-serif' },
  { id: 'Rajdhani', name: 'Rajdhani', category: 'Futuristic', family: "'Rajdhani', sans-serif", googleSpec: 'Rajdhani:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 600, fallback: 'sans-serif' },
  // Elegant
  { id: 'Cinzel', name: 'Cinzel', category: 'Elegant', family: "'Cinzel', serif", googleSpec: 'Cinzel:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'serif' },
  { id: 'Playfair Display', name: 'Playfair Display', category: 'Elegant', family: "'Playfair Display', serif", googleSpec: 'Playfair+Display:wght@400;500;600;700;800', weights: [400, 500, 600, 700, 800], recommendedWeight: 600, fallback: 'serif' },
  { id: 'Cormorant Garamond', name: 'Cormorant Garamond', category: 'Elegant', family: "'Cormorant Garamond', serif", googleSpec: 'Cormorant+Garamond:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 600, fallback: 'serif' },
  // Monospace
  { id: 'JetBrains Mono', name: 'JetBrains Mono', category: 'Monospace', family: "'JetBrains Mono', monospace", googleSpec: 'JetBrains+Mono:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 500, fallback: 'monospace' },
  { id: 'Fira Code', name: 'Fira Code', category: 'Monospace', family: "'Fira Code', monospace", googleSpec: 'Fira+Code:wght@400;500;600;700', weights: [400, 500, 600, 700], recommendedWeight: 500, fallback: 'monospace' },
  { id: 'Space Mono', name: 'Space Mono', category: 'Monospace', family: "'Space Mono', monospace", googleSpec: 'Space+Mono:wght@400;700', weights: [400, 700], recommendedWeight: 400, fallback: 'monospace' },
];

const FONT_MAP = new Map<string, ProfileFontDef>(PROFILE_FONTS.map((f) => [f.id, f]));
export function getFontDef(id: string): ProfileFontDef {
  return FONT_MAP.get(id) ?? FONT_MAP.get('Plus Jakarta Sans')!;
}
export function getFontFamilyCss(id: string): string {
  return getFontDef(id).family;
}

const FONT_LINK_ID = 'naero-profile-custom-fonts-v3';
export function ensureProfileFontsLoaded(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(FONT_LINK_ID)) return;
  const old = document.getElementById('naero-profile-custom-fonts');
  if (old) old.remove();
  const alreadyLoaded = new Set(['DM Sans', 'Inter', 'JetBrains Mono', 'Plus Jakarta Sans']);
  const specs = PROFILE_FONTS.filter((f) => !alreadyLoaded.has(f.id))
    .map((f) => `family=${f.googleSpec}`)
    .join('&');
  if (!specs) return;
  const link = document.createElement('link');
  link.id = FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${specs}&display=swap`;
  document.head.appendChild(link);
}

/* -------------------------------------------------------------------------- */
/*  DISCORD NITRO-STYLE DISPLAY NAME EFFECTS & PRESETS                        */
/* -------------------------------------------------------------------------- */
export const NAME_EFFECT_OPTIONS: Array<{
  id: NameEffectStyle;
  label: string;
  description: string;
}> = [
  { id: 'solid', label: 'Solid', description: 'Clean single color' },
  { id: 'gradient', label: 'Gradient', description: 'Smooth animated color blend' },
  { id: 'pop', label: 'Pop', description: '3D layered pop shadow' },
  { id: 'toon', label: 'Toon', description: 'Comic outline & hard shadow' },
  { id: 'glow', label: 'Glow', description: 'Neon aura glow' },
];

export interface NameColorPreset {
  id: string;
  label: string;
  primary: string;
  secondary: string;
}

export const NITRO_COLOR_PRESETS: NameColorPreset[] = [
  { id: 'phantom', label: 'Phantom', primary: '#F5F5F7', secondary: '#A3ABB8' },
  { id: 'nitro-pink', label: 'Nitro Pink', primary: '#FF73FA', secondary: '#5865F2' },
  { id: 'blurple', label: 'Blurple', primary: '#99AAB5', secondary: '#5865F2' },
  { id: 'aurora', label: 'Aurora', primary: '#34D399', secondary: '#38BDF8' },
  { id: 'sunset', label: 'Sunset', primary: '#FB7185', secondary: '#FBBF24' },
  { id: 'cyber-ice', label: 'Cyber Ice', primary: '#22D3EE', secondary: '#818CF8' },
  { id: 'cotton-candy', label: 'Cotton Candy', primary: '#F9A8D4', secondary: '#67E8F9' },
  { id: 'crimson', label: 'Crimson', primary: '#F87171', secondary: '#991B1B' },
  { id: 'emerald', label: 'Emerald', primary: '#6EE7B7', secondary: '#059669' },
  { id: 'gold', label: 'Gold', primary: '#FDE68A', secondary: '#D97706' },
];

export const NAERO_SWATCHES = [
  '#F5F5F7', '#A3ABB8', '#5865F2', '#FF73FA', '#38BDF8', '#22D3EE',
  '#34D399', '#FBBF24', '#FB7185', '#F87171', '#A855F7', '#0F1016',
];
export const SEASONAL_SWATCHES = NAERO_SWATCHES;

export function getDisplayNameEffectStyle(c: ProfileCustomization): {
  style: CSSProperties;
  className: string;
} {
  const baseSize = c.usernameFont === 'Press Start 2P' ? Math.min(c.usernameSize, 18) : c.usernameSize;
  const base: CSSProperties = {
    fontFamily: getFontFamilyCss(c.usernameFont),
    fontWeight: c.usernameWeight,
    letterSpacing: `${c.usernameLetterSpacing}px`,
    fontSize: `${baseSize}px`,
    lineHeight: 1.2,
  };

  if (c.nameEffect === 'gradient') {
    return {
      style: {
        ...base,
        backgroundImage: `linear-gradient(${c.nameGradientAngle}deg, ${c.usernameColor}, ${c.nameSecondaryColor}, ${c.usernameColor})`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
        WebkitTextFillColor: 'transparent',
        backgroundSize: c.nameGradientAnimated ? '220% 220%' : '100% 100%',
      },
      className: c.nameGradientAnimated ? 'naero-nitro-gradient-text' : '',
    };
  }

  if (c.nameEffect === 'pop') {
    return {
      style: {
        ...base,
        color: c.usernameColor,
        WebkitTextStroke: '0px transparent',
        textShadow: [
          `1px 1px 0 ${c.nameSecondaryColor}`,
          `2px 2px 0 ${c.nameSecondaryColor}`,
          `3px 3px 0 ${c.nameSecondaryColor}`,
          `4px 5px 10px rgba(0, 0, 0, 0.55)`,
        ].join(', '),
      },
      className: '',
    };
  }

  if (c.nameEffect === 'toon') {
    return {
      style: {
        ...base,
        color: c.usernameColor,
        WebkitTextStroke: `1.5px ${c.nameSecondaryColor}`,
        paintOrder: 'stroke fill',
        textShadow: `2.5px 3px 0 ${c.nameSecondaryColor}`,
      },
      className: '',
    };
  }

  if (c.nameEffect === 'glow') {
    return {
      style: {
        ...base,
        color: c.usernameColor,
        textShadow: [
          `0 0 8px ${hexToRgba(c.nameSecondaryColor, 0.9)}`,
          `0 0 20px ${hexToRgba(c.nameSecondaryColor, 0.65)}`,
          `0 0 36px ${hexToRgba(c.nameSecondaryColor, 0.35)}`,
        ].join(', '),
      },
      className: '',
    };
  }

  // Solid
  return {
    style: {
      ...base,
      color: c.usernameColor,
    },
    className: '',
  };
}

/* -------------------------------------------------------------------------- */
/*  BANNERS                                                                   */
/* -------------------------------------------------------------------------- */
export interface BannerPresetMeta {
  id: Exclude<BannerPresetId, 'custom'>;
  label: string;
  background: string;
  backgroundSize?: string;
}

export const BANNER_PRESETS: BannerPresetMeta[] = [
  { id: 'phantom-black', label: 'Phantom Black', background: 'radial-gradient(ellipse at 70% 20%, rgba(163,171,184,0.16) 0%, transparent 55%), linear-gradient(160deg, #0F1016 0%, #17181E 60%, #212224 100%)' },
  { id: 'abstract-waves', label: 'Abstract Waves', background: 'repeating-radial-gradient(circle at 15% 120%, rgba(163,171,184,0.09) 0, rgba(163,171,184,0.09) 18px, transparent 18px, transparent 42px), repeating-radial-gradient(circle at 88% -20%, rgba(95,102,117,0.14) 0, rgba(95,102,117,0.14) 22px, transparent 22px, transparent 50px), linear-gradient(135deg, #101218 0%, #24272F 100%)' },
  { id: 'cyber-grid', label: 'Cyber Grid', background: 'linear-gradient(rgba(163,171,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(163,171,184,0.14) 1px, transparent 1px), radial-gradient(circle at 50% 0%, rgba(163,171,184,0.22) 0%, transparent 65%), linear-gradient(180deg, #12141B 0%, #0F1016 100%)', backgroundSize: '26px 26px, 26px 26px, 100% 100%, 100% 100%' },
  { id: '8bit-world', label: '8-Bit World', background: 'linear-gradient(90deg, rgba(163,171,184,0.12) 1px, transparent 1px), linear-gradient(rgba(163,171,184,0.12) 1px, transparent 1px), repeating-linear-gradient(0deg, #16181F 0px, #16181F 12px, #21242E 12px, #21242E 24px)', backgroundSize: '24px 24px, 24px 24px, 100% 24px' },
  { id: 'aurora', label: 'Aurora', background: 'radial-gradient(ellipse at 20% 45%, rgba(56,189,248,0.28) 0%, transparent 55%), radial-gradient(ellipse at 58% 20%, rgba(52,211,153,0.26) 0%, transparent 52%), radial-gradient(ellipse at 86% 65%, rgba(129,140,248,0.24) 0%, transparent 50%), linear-gradient(160deg, #090E14 0%, #111820 55%, #0F1016 100%)' },
  { id: 'galaxy', label: 'Galaxy', background: 'radial-gradient(circle at 25% 30%, rgba(168,85,247,0.42) 0%, transparent 52%), radial-gradient(circle at 75% 75%, rgba(99,102,241,0.34) 0%, transparent 50%), radial-gradient(circle at 52% 48%, rgba(255,255,255,0.22) 1px, transparent 2px), linear-gradient(135deg, #0D0A18 0%, #1D1230 55%, #0F1016 100%)' },
  { id: 'liquid-chrome', label: 'Liquid Chrome', background: 'linear-gradient(125deg, #0F1016 0%, #3F444F 22%, #1C1F26 42%, #9CA3AF 58%, #212224 76%, #525866 100%)' },
  { id: 'monochrome', label: 'Monochrome', background: 'repeating-linear-gradient(135deg, #18191D 0px, #18191D 18px, #23252B 18px, #23252B 36px)' },
  { id: 'dark-geometry', label: 'Dark Geometry', background: 'linear-gradient(135deg, rgba(163,171,184,0.08) 25%, transparent 25%), linear-gradient(225deg, rgba(163,171,184,0.08) 25%, transparent 25%), linear-gradient(315deg, rgba(163,171,184,0.08) 25%, transparent 25%), linear-gradient(45deg, rgba(163,171,184,0.08) 25%, #121318 25%)', backgroundSize: '36px 36px' },
  { id: 'neon-city', label: 'Neon City', background: 'radial-gradient(circle at 18% 82%, rgba(0,229,255,0.34) 0%, transparent 45%), radial-gradient(circle at 82% 18%, rgba(255,46,147,0.32) 0%, transparent 48%), linear-gradient(125deg, #090A12 0%, #18142C 52%, #0C1620 100%)' },
  { id: 'winter-wonderland', label: 'Winter Wonderland', background: 'radial-gradient(circle at 20% 25%, rgba(224,242,254,0.28) 0%, transparent 45%), radial-gradient(circle at 75% 70%, rgba(56,189,248,0.24) 0%, transparent 50%), linear-gradient(180deg, #0E1B2A 0%, #1C3147 65%, #0F1722 100%)' },
  { id: 'christmas-night', label: 'Christmas Night', background: 'radial-gradient(circle at 22% 28%, rgba(220,38,38,0.32) 0%, transparent 48%), radial-gradient(circle at 78% 72%, rgba(22,163,74,0.30) 0%, transparent 50%), radial-gradient(circle at 50% 15%, rgba(250,204,21,0.18) 0%, transparent 42%), linear-gradient(160deg, #0B1214 0%, #1A1215 55%, #0F1016 100%)' },
];

export const DEFAULT_PROFILE_CUSTOMIZATION: ProfileCustomization = {
  bannerPreset: 'phantom-black',
  customBannerUrl: null,
  bannerZoom: 1,
  bannerOffsetX: 50,
  bannerOffsetY: 50,
  bannerHeight: 148,
  bannerRounded: false,
  bannerOverlayOpacity: 0.25,
  bannerBlur: 0,

  usernameFont: 'Plus Jakarta Sans',
  usernameWeight: 600,
  usernameLetterSpacing: -0.3,
  usernameSize: 24,

  nameEffect: 'solid',
  usernameColor: '#F5F5F7',
  nameSecondaryColor: '#5865F2',
  nameGradientAngle: 90,
  nameGradientAnimated: true,
};

const VALID_NAME_EFFECTS = new Set<NameEffectStyle>(['solid', 'gradient', 'pop', 'toon', 'glow']);
const VALID_BANNER_PRESETS = new Set<string>([
  ...BANNER_PRESETS.map((b) => b.id),
  'dark-minimal',
  'cyberpunk',
  'retro-8bit',
  'purple-nebula',
  'glassmorphism',
  'futuristic-grid',
  'custom',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PROFILE_MEDIA_URL_RE = /^\/api\/profile-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/i;

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
function cleanHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}
function cleanEnum<T extends string>(value: unknown, valid: Set<string>, fallback: T): T {
  return typeof value === 'string' && valid.has(value) ? (value as T) : fallback;
}
function cleanFont(value: unknown, fallback: string): string {
  return typeof value === 'string' && FONT_MAP.has(value) ? value : fallback;
}
function cleanFontWeight(value: unknown, fontId: string, fallback: number): number {
  const def = getFontDef(fontId);
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  if (def.weights.includes(num)) return num;
  return def.weights.reduce((closest, w) => (Math.abs(w - num) < Math.abs(closest - num) ? w : closest));
}
function cleanMediaUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return PROFILE_MEDIA_URL_RE.test(trimmed) ? trimmed : null;
}
function cleanBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeProfileCustomization(input: unknown): ProfileCustomization {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const d = DEFAULT_PROFILE_CUSTOMIZATION;

  const usernameFont = cleanFont(src.usernameFont, d.usernameFont);
  const customBannerUrl = cleanMediaUrl(src.customBannerUrl);
  let bannerPreset = cleanEnum<BannerPresetId>(src.bannerPreset, VALID_BANNER_PRESETS, d.bannerPreset);
  if (bannerPreset === 'custom' && !customBannerUrl) bannerPreset = d.bannerPreset;

  return {
    bannerPreset,
    customBannerUrl,
    bannerZoom: Number(clampNum(src.bannerZoom, 1, 2.5, d.bannerZoom).toFixed(2)),
    bannerOffsetX: Number(clampNum(src.bannerOffsetX, 0, 100, d.bannerOffsetX).toFixed(1)),
    bannerOffsetY: Number(clampNum(src.bannerOffsetY, 0, 100, d.bannerOffsetY).toFixed(1)),
    bannerHeight: Math.round(clampNum(src.bannerHeight, 100, 260, d.bannerHeight)),
    bannerRounded: cleanBool(src.bannerRounded, d.bannerRounded),
    bannerOverlayOpacity: Number(clampNum(src.bannerOverlayOpacity, 0, 0.9, d.bannerOverlayOpacity).toFixed(2)),
    bannerBlur: Math.round(clampNum(src.bannerBlur, 0, 20, d.bannerBlur)),

    usernameFont,
    usernameWeight: cleanFontWeight(src.usernameWeight, usernameFont, d.usernameWeight),
    usernameLetterSpacing: Number(clampNum(src.usernameLetterSpacing, -2, 6, d.usernameLetterSpacing).toFixed(1)),
    usernameSize: Math.round(clampNum(src.usernameSize, 16, 36, d.usernameSize)),

    nameEffect: cleanEnum<NameEffectStyle>(src.nameEffect, VALID_NAME_EFFECTS, d.nameEffect),
    usernameColor: cleanHex(src.usernameColor, d.usernameColor),
    nameSecondaryColor: cleanHex(src.nameSecondaryColor, d.nameSecondaryColor),
    nameGradientAngle: Math.round(clampNum(src.nameGradientAngle, 0, 360, d.nameGradientAngle)),
    nameGradientAnimated: cleanBool(src.nameGradientAnimated, d.nameGradientAnimated),
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const safeHex = HEX_COLOR_RE.test(hex) ? hex.slice(1) : '212224';
  const r = parseInt(safeHex.slice(0, 2), 16);
  const g = parseInt(safeHex.slice(2, 4), 16);
  const b = parseInt(safeHex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safe = HEX_COLOR_RE.test(hex) ? hex.slice(1) : 'A3ABB8';
  return { r: parseInt(safe.slice(0, 2), 16), g: parseInt(safe.slice(2, 4), 16), b: parseInt(safe.slice(4, 6), 16) };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r: ri, g: gi, b: bi } = hexToRgb(hex);
  const r = ri / 255, g = gi / 255, b = bi / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(100, Math.max(0, s)) / 100;
  const ln = Math.min(100, Math.max(0, l)) / 100;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => {
    const k = (n + hn / 30) % 12;
    return Math.round(255 * (ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)));
  };
  return rgbToHex(f(0), f(8), f(4));
}

const BANNER_ALIAS: Record<string, BannerPresetId> = {
  'dark-minimal': 'phantom-black',
  cyberpunk: 'neon-city',
  'retro-8bit': '8bit-world',
  'purple-nebula': 'galaxy',
  glassmorphism: 'liquid-chrome',
  'futuristic-grid': 'cyber-grid',
};

export function getBannerPresetStyle(presetId: BannerPresetId): { background: string; backgroundSize?: string } {
  const canonical = BANNER_ALIAS[presetId] ?? presetId;
  const found = BANNER_PRESETS.find((p) => p.id === canonical);
  if (found) return { background: found.background, backgroundSize: found.backgroundSize };
  return { background: BANNER_PRESETS[0].background };
}

export function customizationsEqual(a: ProfileCustomization, b: ProfileCustomization): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
