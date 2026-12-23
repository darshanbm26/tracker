// Colour tokens (docs/ARCHITECTURE.md, Section 9.1).
// One accent colour; `credit` and `debit` are for amounts only.

export type ColorTokens = {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  accent: string;
  onAccent: string;
  credit: string;
  debit: string;
};

export const lightColors: ColorTokens = {
  background: '#FAFAF7',
  surface: '#FFFFFF',
  text: '#1A1A1A',
  textMuted: '#6B6B6B',
  border: '#E6E6E1',
  accent: '#4F46E5',
  onAccent: '#FFFFFF',
  credit: '#15803D',
  debit: '#B54747',
};

export const darkColors: ColorTokens = {
  background: '#0F0F10',
  surface: '#1A1A1C',
  text: '#F2F2F2',
  textMuted: '#A1A1A6',
  border: '#2A2A2D',
  accent: '#8B8CF8',
  onAccent: '#0F0F10',
  credit: '#4ADE80',
  debit: '#E07A7A',
};

// Fixed palette for identifying categories (docs/ARCHITECTURE.md, Section 7.1:
// "hex from a fixed palette"). One palette for both themes: every colour has
// at least 3:1 contrast on the light and dark backgrounds and surfaces.
// Green and red are left out so categories are not confused with the credit
// and debit amount colours. This does not replace the single accent colour.
export const categoryColors = [
  '#0F9488', // teal
  '#0891B2', // cyan
  '#2563EB', // blue
  '#7C3AED', // violet
  '#9333EA', // purple
  '#DB2777', // pink
  '#EA580C', // orange
  '#D97706', // amber
  '#A16207', // brown
  '#64748B', // slate
] as const;

export type CategoryColor = (typeof categoryColors)[number];
