import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../src/hooks/useTheme';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

export default function SettingsScreen() {
  const { colors } = useTheme();
  // Ignores repeated taps once navigation has started; released when this
  // screen is focused again.
  const navigating = useRef(false);

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
    }, []),
  );

  const openCategories = () => {
    if (navigating.current) {
      return;
    }
    navigating.current = true;
    router.push('/categories');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Categories"
          accessibilityHint="Opens category management"
          onPress={openCategories}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="pricetags-outline" size={22} color={colors.text} />
          <Text style={[styles.rowLabel, { color: colors.text }]}>
            Categories
          </Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      <Text style={[styles.message, { color: colors.textMuted }]}>
        More settings will appear here.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.md,
    gap: spacing.lg,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget + spacing.sm,
    paddingHorizontal: spacing.md,
  },
  rowLabel: {
    ...typography.body,
    flex: 1,
  },
  message: {
    ...typography.body,
    textAlign: 'center',
  },
});
