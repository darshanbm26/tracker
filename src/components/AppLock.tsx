// Root app lock gate (task T7.1; docs/ARCHITECTURE.md, Sections 9.1 and 10).
// Rendered by the root layout once the database is ready, above onboarding,
// so every tab, modal, editor, Settings screen and deep-linked route is
// behind it.
//
// - Locked, or the setting couldn't be read: only this screen renders, and
//   the app's navigator isn't mounted. Android back leaves Tracker.
// - In the background (lock on): the app stays mounted, so an under-60-second
//   return keeps the screen and unsaved input, but an opaque cover is on top
//   and the app is hidden from touch and accessibility. The cover is extra
//   protection only; the recent-apps preview relies on the native screen
//   protection (FLAG_SECURE).
// - No financial data and no PIN keypad here: the phone's own prompt asks.

import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppLockGate } from '../hooks/useAppLock';
import { useTheme } from '../hooks/useTheme';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CycleButton } from './CyclePreview';

export function AppLockGate({ children }: { children: ReactNode }) {
  const gate = useAppLockGate();
  const { colors } = useTheme();

  if (gate.access === 'error') {
    return (
      <LockScreen
        title="Tracker couldn’t check its lock setting."
        body="Your data wasn’t changed. Try again, or close Tracker and open it again."
      >
        <CycleButton label="Try again" primary onPress={gate.retryRead} />
      </LockScreen>
    );
  }

  if (gate.access === 'locked') {
    return (
      <LockScreen
        title="Tracker is locked"
        body="Unlock with your fingerprint, face or your phone’s screen lock."
        message={gate.message}
      >
        <CycleButton
          label={gate.message === null ? 'Unlock' : 'Try again'}
          primary
          disabled={gate.busy}
          onPress={gate.unlock}
        />
        {gate.pending ? (
          <CycleButton
            label="Cancel and try again"
            accessibilityHint="Closes the waiting unlock request and asks again"
            onPress={() => {
              void gate.cancelAndUnlock();
            }}
          />
        ) : null}
      </LockScreen>
    );
  }

  const covered = gate.access === 'cover';
  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        pointerEvents={covered ? 'none' : 'auto'}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
      >
        {children}
      </View>
      {covered ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.cover,
            { backgroundColor: colors.background },
          ]}
        >
          <Ionicons
            name="lock-closed-outline"
            size={40}
            color={colors.textMuted}
          />
          <Text style={[styles.name, { color: colors.text }]}>Tracker</Text>
        </View>
      ) : null}
    </View>
  );
}

function LockScreen({
  title,
  body,
  message = null,
  children,
}: {
  title: string;
  body: string;
  message?: string | null;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
        },
      ]}
    >
      <View style={styles.brand}>
        <Ionicons name="lock-closed-outline" size={48} color={colors.accent} />
        <Text style={[styles.name, { color: colors.text }]}>Tracker</Text>
      </View>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: colors.text }]}
      >
        {title}
      </Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>{body}</Text>
      <View accessibilityLiveRegion="polite">
        {message !== null ? (
          <Text
            accessibilityRole="alert"
            style={[styles.body, { color: colors.text }]}
          >
            {message}
          </Text>
        ) : null}
      </View>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  cover: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
  },
  brand: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  name: {
    ...typography.button,
    fontSize: 22,
  },
  title: {
    ...typography.button,
    textAlign: 'center',
  },
  body: {
    ...typography.body,
    textAlign: 'center',
  },
});
