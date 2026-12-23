import { useColorScheme } from 'react-native';

import { darkColors, lightColors, type ColorTokens } from '../theme/colors';

export type Theme = {
  isDark: boolean;
  colors: ColorTokens;
};

// Follows the system appearance setting; falls back to light when unknown.
export function useTheme(): Theme {
  const isDark = useColorScheme() === 'dark';
  return { isDark, colors: isDark ? darkColors : lightColors };
}
