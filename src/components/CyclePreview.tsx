// What a cycle start-day change would do (docs/ARCHITECTURE.md, Section 8.2),
// from a preview built by src/lib/cycle.ts. The transition cycle (today's
// cycle under the new rule) is shown apart from the first regular cycle.
// Also exports the buttons shared by onboarding and the Salary cycle screen.

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import {
  formatCycleLabel,
  type Cycle,
  type StartDayPreview,
} from '../lib/cycle';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

function sameCycle(a: Cycle, b: Cycle): boolean {
  return a.start === b.start && a.end === b.end;
}

function lines(preview: StartDayPreview, startDay: number): string[] {
  if (preview.kind === 'clock_behind') {
    return [
      `Current cycle: ${formatCycleLabel(preview.current)}.`,
      'Your phone’s date is earlier than your last cycle change, so the day can’t be changed now. Check the date and time in your phone’s settings.',
    ];
  }
  if (preview.kind === 'unchanged') {
    return [
      `Current cycle: ${formatCycleLabel(preview.current)}.`,
      `Next cycle: ${formatCycleLabel(preview.next)}.`,
    ];
  }
  const { current, splitOff, transition, next } = preview;
  const result: string[] = [];
  if (splitOff !== null) {
    result.push(
      `${formatCycleLabel(splitOff)} becomes a completed cycle.`,
      `A new cycle starts today: ${formatCycleLabel(transition)}.`,
    );
  } else if (sameCycle(transition, current)) {
    result.push(`This cycle stays ${formatCycleLabel(current)}.`);
  } else {
    result.push(
      `This cycle changes from ${formatCycleLabel(current)} to ${formatCycleLabel(transition)}.`,
    );
  }
  result.push(
    `After that, cycles start on day ${startDay}: next ${formatCycleLabel(next)}.`,
    'Past cycles and their totals don’t change.',
  );
  return result;
}

type Props = { preview: StartDayPreview; startDay: number };

export function CyclePreview({ preview, startDay }: Props) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {lines(preview, startDay).map((line) => (
        <Text key={line} style={[styles.text, { color: colors.text }]}>
          {line}
        </Text>
      ))}
      {startDay >= 29 ? (
        <Text style={[styles.text, { color: colors.textMuted }]}>
          {`In months without day ${startDay}, the cycle starts on the month’s last day (for example 28 Feb, or 29 Feb in a leap year).`}
        </Text>
      ) : null}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
};

export function CycleButton({
  label,
  onPress,
  primary = false,
  disabled = false,
  accessibilityHint,
}: ButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary ? colors.accent : colors.surface,
          borderColor: primary ? colors.accent : colors.border,
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonLabel,
          { color: primary ? colors.onAccent : colors.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  text: {
    ...typography.body,
  },
  button: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  buttonLabel: {
    ...typography.button,
  },
});
