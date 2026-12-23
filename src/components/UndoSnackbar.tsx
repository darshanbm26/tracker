import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type UndoSnackbarProps = {
  message: string;
  onUndo: () => void;
  // Distance from the bottom of the screen, to stay clear of the Add button.
  bottom: number;
};

// The undo snackbar (Section 9). Announced politely to screen readers.
export function UndoSnackbar({ message, onUndo, bottom }: UndoSnackbarProps) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.bar,
        {
          bottom,
          backgroundColor: colors.text,
        },
      ]}
    >
      <Text style={[styles.message, { color: colors.background }]}>
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Undo"
        onPress={onUndo}
        hitSlop={spacing.xs}
        style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={[styles.actionLabel, { color: colors.background }]}>
          Undo
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget + spacing.sm,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    borderRadius: spacing.sm,
  },
  message: {
    ...typography.body,
    flex: 1,
  },
  action: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  actionLabel: {
    ...typography.button,
  },
});
