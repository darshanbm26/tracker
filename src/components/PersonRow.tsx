import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { balanceAmount, type PersonSummary } from '../lib/people';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

const STATE_LABELS = {
  owes_you: 'Owes you',
  you_owe: 'You owe',
  settled: 'Settled',
  none: 'No entries yet',
} as const;

// One person on the Lending tab (Section 9): their current outstanding
// balance, green when they owe the user and red when the user owes them.
// The amount keeps its full width; a long name wraps instead.
export function PersonRow({
  summary,
  onPress,
}: {
  summary: PersonSummary;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { person, balancePaise, state, upcomingCount } = summary;
  const hasAmount = balancePaise !== 0;
  const amount = balanceAmount(balancePaise);
  const label =
    state === 'none' && upcomingCount > 0
      ? 'Upcoming only'
      : STATE_LABELS[state];
  const upcoming =
    upcomingCount > 0 && state !== 'none'
      ? `${upcomingCount} upcoming ${upcomingCount === 1 ? 'entry' : 'entries'}`
      : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        person.name,
        hasAmount ? `${label} ${amount}` : label,
        upcoming,
      ]
        .filter((part) => part !== null)
        .join(', ')}
      accessibilityHint="Opens their ledger"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Ionicons
        name="person-circle-outline"
        size={28}
        color={colors.textMuted}
      />
      <View style={styles.middle}>
        <Text style={[styles.name, { color: colors.text }]}>{person.name}</Text>
        {upcoming !== null ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {upcoming}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>
        {hasAmount ? (
          <Text
            style={[
              styles.amount,
              { color: balancePaise > 0 ? colors.credit : colors.debit },
            ]}
          >
            {amount}
          </Text>
        ) : null}
        <Text style={[styles.small, { color: colors.textMuted }]}>{label}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  middle: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.body,
  },
  right: {
    flexShrink: 0,
    alignItems: 'flex-end',
    gap: 2,
  },
  amount: {
    ...typography.button,
  },
  small: {
    ...typography.body,
    fontSize: 13,
  },
});
