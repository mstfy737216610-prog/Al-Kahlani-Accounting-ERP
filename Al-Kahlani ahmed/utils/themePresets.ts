import type { ThemeColorPreset } from '../types/accounting';

export interface ThemePresetDefinition {
  id: ThemeColorPreset;
  label: string;
  description: string;
  swatch: string;
  accentDark: string;
  colors: {
    50: string;
    100: string;
    200: string;
    500: string;
    600: string;
    700: string;
    800: string;
    900: string;
  };
}

export const THEME_COLOR_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'navy',
    label: 'أزرق ملكي قوي',
    description: 'اللون المحاسبي الرسمي (افتراضي)',
    swatch: '#1554a1',
    accentDark: '#0b2d5c',
    colors: {
      50: '#edf4fc',
      100: '#cfe1f6',
      200: '#9ec3ec',
      500: '#1f6bc7',
      600: '#1554a1',
      700: '#10417f',
      800: '#0b2d5c',
      900: '#071d3c',
    },
  },
  {
    id: 'emerald',
    label: 'أخضر زمردي',
    description: 'مناسب للنشاط الزراعي والمبيعات',
    swatch: '#047857',
    accentDark: '#064e3b',
    colors: {
      50: '#ecfdf5',
      100: '#c7f5df',
      200: '#8ee7bf',
      500: '#059669',
      600: '#047857',
      700: '#065f46',
      800: '#064e3b',
      900: '#022c22',
    },
  },
  {
    id: 'royal',
    label: 'بنفسجي إمبراطوري',
    description: 'هوية فاخرة وعالية التباين',
    swatch: '#5b21b6',
    accentDark: '#3b0764',
    colors: {
      50: '#f5f3ff',
      100: '#e4dafe',
      200: '#c4b5fd',
      500: '#7c3aed',
      600: '#5b21b6',
      700: '#4c1d95',
      800: '#3b0764',
      900: '#260845',
    },
  },
  {
    id: 'teal',
    label: 'تركوازي داكن',
    description: 'هادئ وواضح للجداول الطويلة',
    swatch: '#0f766e',
    accentDark: '#134e4a',
    colors: {
      50: '#f0fdfa',
      100: '#c5f4ee',
      200: '#84e1d7',
      500: '#0d9488',
      600: '#0f766e',
      700: '#115e59',
      800: '#134e4a',
      900: '#042f2e',
    },
  },
  {
    id: 'crimson',
    label: 'عنابي قوي',
    description: 'تباين عالٍ وشخصية بارزة',
    swatch: '#be123c',
    accentDark: '#881337',
    colors: {
      50: '#fff1f2',
      100: '#ffd5db',
      200: '#fda4af',
      500: '#e11d48',
      600: '#be123c',
      700: '#9f1239',
      800: '#881337',
      900: '#4c0519',
    },
  },
  {
    id: 'gold',
    label: 'ذهبي نحاسي',
    description: 'دافئ وقوي للواجهات التجارية',
    swatch: '#b45309',
    accentDark: '#78350f',
    colors: {
      50: '#fffbeb',
      100: '#fde68a',
      200: '#fcd34d',
      500: '#d97706',
      600: '#b45309',
      700: '#92400e',
      800: '#78350f',
      900: '#451a03',
    },
  },
];

export function resolveThemeColorPreset(id?: string | null): ThemePresetDefinition {
  return THEME_COLOR_PRESETS.find((p) => p.id === id) || THEME_COLOR_PRESETS[0];
}
