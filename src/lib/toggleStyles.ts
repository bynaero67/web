export type GlobalToggleStyle =
  | 'minimal'
  | 'glass'
  | 'neon_crimson'
  | 'mechanical'
  | 'magnetic';

export const DEFAULT_TOGGLE_STYLE: GlobalToggleStyle = 'mechanical';

export interface ToggleStyleMeta {
  id: GlobalToggleStyle;
  name: string;
  tagline: string;
  description: string;
}

export const TOGGLE_STYLE_OPTIONS: ReadonlyArray<ToggleStyleMeta> = [
  {
    id: 'minimal',
    name: 'Minimal',
    tagline: 'Monochrome Precision',
    description: 'Thin clean track with a small circular thumb and subtle monochrome shift.',
  },
  {
    id: 'glass',
    name: 'Glass',
    tagline: 'Layered Translucent',
    description: 'Translucent obsidian surface with soft specular reflection and smooth glide.',
  },
  {
    id: 'neon_crimson',
    name: 'Neon Crimson',
    tagline: 'Restrained Accent',
    description: 'Dark graphite rail with #B51F32 crimson activation and controlled edge glow.',
  },
  {
    id: 'mechanical',
    name: 'Mechanical',
    tagline: 'Industrial Hardware',
    description: 'Sharp recessed track, machined thumb grip, and precise ON/OFF micro-ticks.',
  },
  {
    id: 'magnetic',
    name: 'Magnetic',
    tagline: 'Fluid Spring Physics',
    description: 'Tactile spring attraction with animated thumb scaling and responsive hover.',
  },
];

export function normalizeToggleStyle(raw: unknown): GlobalToggleStyle {
  if (typeof raw !== 'string') return DEFAULT_TOGGLE_STYLE;
  const val = raw.trim().toLowerCase();
  if (
    val === 'minimal' ||
    val === 'glass' ||
    val === 'neon_crimson' ||
    val === 'mechanical' ||
    val === 'magnetic'
  ) {
    return val;
  }
  return DEFAULT_TOGGLE_STYLE;
}
