import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  type Theme as NavigationTheme,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { AppLockGate } from '../src/components/AppLock';
import { OnboardingGate } from '../src/components/Onboarding';
import { useDatabaseMigrations } from '../src/db/migrate';
import { useTheme } from '../src/hooks/useTheme';
import { spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

export default function RootLayout() {
  const { isDark, colors } = useTheme();
  const databaseStatus = useDatabaseMigrations();
  const base = isDark ? DarkTheme : DefaultTheme;
  const navigationTheme: NavigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      {databaseStatus === 'ready' ? (
        // Gates in order: database (above), then the app lock (Section 10),
        // then onboarding (Section 9). Nothing below renders while locked.
        <AppLockGate>
          <OnboardingGate>
            <Stack>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="add"
                options={{ title: 'Add', presentation: 'modal' }}
              />
            </Stack>
          </OnboardingGate>
        </AppLockGate>
      ) : (
        // Nothing else renders until the database is ready (Section 6.1).
        <View
          style={[styles.gate, { backgroundColor: colors.background }]}
          accessibilityLiveRegion="polite"
        >
          {databaseStatus === 'loading' ? (
            <ActivityIndicator
              color={colors.accent}
              accessibilityLabel="Loading"
            />
          ) : (
            <>
              <Text style={[styles.title, { color: colors.text }]}>
                Tracker couldn’t open its data.
              </Text>
              <Text style={[styles.message, { color: colors.textMuted }]}>
                No data was deleted. Please close the app and open it again.
              </Text>
            </>
          )}
        </View>
      )}
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  gate: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  title: {
    ...typography.button,
    textAlign: 'center',
  },
  message: {
    ...typography.body,
    textAlign: 'center',
  },
});
