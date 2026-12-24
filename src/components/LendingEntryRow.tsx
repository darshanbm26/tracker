import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { formatLocalDate, localDateOf } from '../lib/dates';
import { formatPaise } from '../lib/money';
import {
  directionLabel,
  isUpcoming,
  type LedgerEntry,
  type LendingDirection,
} from '../lib/people';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

// Money leaving the user (lent, paid back) or coming in (borrowed,
// received back). Only an icon: the amount stays neutral, because an entry
// is neither a credit nor a debit (Section 7.4).
const ICONS: Record<LendingDirection, 'arrow-up' | 'arrow-down'> = {
  lent: 'arrow-up',
  paid_back: 'arrow-up',
  received_back: 'arrow-down',
  borrowed: 'arrow-down',
};

// One entry in a person's ledger (Section 9). Read-only: entries can't be
// edited or deleted in v1 (T5.1 D6).
export function LendingEntryRow({
  entry,
  now,
}: {
  entry: LedgerEntry;
  now: number;
}) {
  const { colors } = useTheme();
  const label = directionLabel(entry.direction);
  const date = formatLocalDate(localDateOf(entry.occurredAt), now);
  const upcoming = isUpcoming(entry, now);
  const amount = formatPaise(entry.amountPaise);
  const details = [upcoming ? 'Upcoming' : null, date, entry.note]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');

  return (
    <View
      accessible
      accessibilityLabel={`${label} ${amount}, ${details}${upcoming ? ', not counted until then' : ''}`}
      style={styles.row}
    >
      <Ionicons
        name={ICONS[entry.direction]}
        size={20}
        color={colors.textMuted}
      />
      <View style={styles.middle}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.details, { color: colors.textMuted }]}>
          {details}
        </Text>
      </View>
      <Text style={[styles.amount, { color: colors.text }]}>{amount}</Text>
    </View>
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
  label: {
    ...typography.body,
  },
  details: {
    ...typography.body,
    fontSize: 13,
  },
  amount: {
    ...typography.button,
    flexShrink: 0,
  },
});
