// The cycle bar on Home (docs/ARCHITECTURE.md, Section 9): the cycle label
// with ‹ and › to move between cycles, whether it is the current, a past or
// an upcoming cycle, and a way back to the current one.

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import type { CyclePeriod } from '../lib/home';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

const PERIOD_LABELS: Record<CyclePeriod, string> = {
  current: 'Current cycle',
  past: 'Past cycle',
  future: 'Upcoming cycle',
};

type Props = {
  title: string;
  period: CyclePeriod;
  canGoBack: boolean;
  canGoForward: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onCurrent: () => void;
};

export function CycleNavigator({
  title,
  period,
  canGoBack,
  canGoForward,
  onPrevious,
  onNext,
  onCurrent,
}: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Arrow
          icon="chevron-back"
          label="Previous cycle"
          enabled={canGoBack}
          onPress={onPrevious}
        />
        <View style={styles.middle} accessible accessibilityRole="header">
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {PERIOD_LABELS[period]}
          </Text>
        </View>
        <Arrow
          icon="chevron-forward"
          label="Next cycle"
          enabled={canGoForward}
          onPress={onNext}
        />
      </View>
      {period !== 'current' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to current cycle"
          onPress={onCurrent}
          style={({ pressed }) => [styles.link, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[styles.linkLabel, { color: colors.accent }]}>
            Back to current cycle
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type ArrowProps = {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  enabled: boolean;
  onPress: () => void;
};

function Arrow({ icon, label, enabled, onPress }: ArrowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.arrow,
        {
          borderColor: colors.border,
          backgroundColor: colors.surface,
          opacity: !enabled ? 0.3 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Ionicons name={icon} size={22} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  middle: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  title: {
    ...typography.button,
    fontSize: 18,
    textAlign: 'center',
  },
  caption: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
  },
  link: {
    alignSelf: 'center',
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  linkLabel: {
    ...typography.button,
    textAlign: 'center',
  },
  arrow: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
  },
});
