// Lending on Home (docs/ARCHITECTURE.md, Sections 7.4 and 8.5; owner
// decision T4.2 D6): the current outstanding totals, the same for every
// selected cycle. Each person is netted first, so "Owed to you" and "You
// owe" are both shown in full. Lending is never income or spending.

import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import type { LendingTotals } from '../lib/lending';
import { formatPaise } from '../lib/money';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

export function LendingSummary({ totals }: { totals: LendingTotals }) {
  const { colors } = useTheme();
  const owedToYou = formatPaise(totals.lentOutPaise);
  const youOwe = formatPaise(totals.borrowedPaise);
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.text }]}
        >
          Lending
        </Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>
          Current outstanding
        </Text>
      </View>
      <View
        accessible
        accessibilityLabel={`Current outstanding lending. Owed to you ${owedToYou}. You owe ${youOwe}. The same for every cycle, and not counted as credits or debits.`}
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.columns}>
          <View style={styles.figure}>
            <Text style={[styles.small, { color: colors.textMuted }]}>
              Owed to you
            </Text>
            <Text
              style={[
                styles.amount,
                {
                  color: totals.lentOutPaise > 0 ? colors.credit : colors.text,
                },
              ]}
            >
              {owedToYou}
            </Text>
          </View>
          <View style={styles.figure}>
            <Text style={[styles.small, { color: colors.textMuted }]}>
              You owe
            </Text>
            <Text
              style={[
                styles.amount,
                {
                  color: totals.borrowedPaise > 0 ? colors.debit : colors.text,
                },
              ]}
            >
              {youOwe}
            </Text>
          </View>
        </View>
        <Text style={[styles.note, { color: colors.textMuted }]}>
          Same for every cycle. Not counted as credits or debits.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: spacing.sm,
  },
  heading: {
    ...typography.button,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  // As in SummaryCards: content-width columns that wrap instead of letting
  // an amount break.
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
    rowGap: spacing.sm,
  },
  figure: {
    flexGrow: 1,
    flexShrink: 0,
    gap: 2,
  },
  small: {
    ...typography.body,
    fontSize: 14,
  },
  amount: {
    ...typography.button,
    fontSize: 18,
  },
  note: {
    ...typography.body,
    fontSize: 13,
  },
});
