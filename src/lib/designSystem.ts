import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const NAERO_TOKENS = {
  color: {
    canvas: '#08090B',
    deep: '#0D0E10',
    charcoal: '#141518',
    graphite: '#1B1D21',
    concrete: '#24262B',
    steel: '#383B42',
    ghostWhite: '#F2F1ED',
    softWhite: '#D8D8D5',
    mutedGray: '#92949A',
    secondaryGray: '#666A73',
    crimson: '#B51F32',
    crimsonDeep: '#801C2B',
    silver: '#A8ABB2',
    // Legacy aliases mapped cleanly to Japanese Dark Editorial
    ash: '#141518',
    card: '#141518',
    elevated: '#1B1D21',
    border: '#24262B',
    muted: '#666A73',
    secondary: '#92949A',
    crystal: '#F2F1ED',
    urban: '#F2F1ED',
    accent: '#B51F32',
    accentHover: '#C92A3E',
    accentActive: '#801C2B',
    success: '#A8ABB2',
    error: '#B51F32',
    warning: '#92949A',
    info: '#D8D8D5',
  },
  radius: {
    none: '0px',
    xs: '2px',
    sm: '2px',
    md: '4px',
    lg: '4px',
    xl: '6px',
    pill: '9999px',
  },
  shadow: {
    sm: '0 8px 24px -18px rgba(0, 0, 0, 0.85)',
    md: '0 18px 46px -22px rgba(0, 0, 0, 0.92)',
    lg: '0 28px 72px -24px rgba(0, 0, 0, 0.95)',
    inset: 'inset 0 1px 0 rgba(242, 241, 237, 0.05)',
  },
  ease: [0.22, 1, 0.36, 1] as const,
  easing: {
    enter: [0.22, 1, 0.36, 1] as const,
    exit: [0.4, 0, 1, 1] as const,
    standard: [0.22, 1, 0.36, 1] as const,
  },
  timing: {
    micro: 0.14,
    fast: 0.18,
    tooltip: 0.15,
    toast: 0.24,
    base: 0.28,
    modal: 0.24,
    page: 0.36,
    nav: 0.24,
  },
  spring: {
    ui: { type: 'spring' as const, stiffness: 360, damping: 34, mass: 0.85 },
    snappy: { type: 'spring' as const, stiffness: 420, damping: 36, mass: 0.72 },
    tactile: { type: 'spring' as const, stiffness: 440, damping: 32, mass: 0.65 },
    levitate: { type: 'spring' as const, stiffness: 280, damping: 28, mass: 0.9 },
  },
};
