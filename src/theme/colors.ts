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
