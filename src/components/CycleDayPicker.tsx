// The cycle start day grid, 1–31 (docs/ARCHITECTURE.md, Sections 7.6 and
// 9.1). Shared by onboarding and the Salary cycle screen. The cells wrap to
// the screen width and grow with the font size; each is at least 44 dp.

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

type Props = {
  selected: number;
  // The day saved now, marked in the grid and announced as "current".
  configured: number;
  onSelect: (day: number) => void;
  disabled?: boolean;
};

export function CycleDayPicker({
  selected,
  configured,
  onSelect,
  disabled = false,
}: Props) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Cycle start day"
      style={styles.grid}
    >
      {DAYS.map((day) => {
        const isSelected = day === selected;
        const isConfigured = day === configured;
        return (
          <Pressable
            key={day}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected, disabled }}
            accessibilityLabel={`Day ${day}${isConfigured ? ', current' : ''}`}
            disabled={disabled}
            onPress={() => onSelect(day)}
            style={({ pressed }) => [
              styles.cell,
              {
                backgroundColor: isSelected ? colors.accent : colors.surface,
                borderColor:
                  isSelected || isConfigured ? colors.accent : colors.border,
                borderWidth: isConfigured && !isSelected ? 2 : 1,
                opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                { color: isSelected ? colors.onAccent : colors.text },
              ]}
            >
              {day}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  cell: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: spacing.sm,
  },
  label: {
    ...typography.button,
  },
});
