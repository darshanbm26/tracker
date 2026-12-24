import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import {
  DIRECTIONS,
  directionHelp,
  type LendingDirection,
} from '../lib/people';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type DirectionPickerProps = {
  value: LendingDirection | null;
  // The person's name, for the helper text.
  name: string;
  onChange: (direction: LendingDirection) => void;
};

// The four lending directions (Section 7.4), with no default (T5.1 D5).
// Two per row when they fit; one per row at large font sizes. The chosen
// direction is explained below from the user's side.
export function DirectionPicker({
  value,
  name,
  onChange,
}: DirectionPickerProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <View accessibilityRole="radiogroup" style={styles.grid}>
        {DIRECTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={option.label}
              accessibilityHint={directionHelp(option.value, name)}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: selected ? colors.accent : colors.border,
                  borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                  backgroundColor: colors.surface,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.label, { color: colors.text }]}>
                {option.label}
              </Text>
              {selected ? (
                <Ionicons name="checkmark" size={18} color={colors.accent} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {value !== null ? (
        <Text style={[styles.help, { color: colors.textMuted }]}>
          {directionHelp(value, name)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  // About half the width each; a label too long for that wraps the option
  // onto its own row instead of being cut.
  option: {
    flexGrow: 1,
    flexBasis: '40%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.button,
    flexShrink: 1,
    textAlign: 'center',
  },
  help: {
    ...typography.body,
  },
});
