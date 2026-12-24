// One budget on the Budgets screen (docs/ARCHITECTURE.md, Sections 7.5, 9 and
// 9.1; owner decisions T6.1 D7, D8). An active budget shows this cycle's net
// spend, its limit, percentage and state in words, and a thin accent bar
// capped at 100% wide (the label keeps the actual percentage). A budget
// that is off shows its amount and "Off". The amount keeps its full width; a
// long name wraps instead.

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { budgetDetail, type BudgetRowData } from '../lib/budgetList';
import { budgetBarPercent } from '../lib/home';
import { formatPaise } from '../lib/money';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CategoryIcon } from './CategoryIcon';

export function BudgetRow({
  row,
  onPress,
}: {
  row: BudgetRowData;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { budget, category, status } = row;
  const name = category?.name ?? 'Unknown category';
  const archived = category?.isArchived ?? false;
  const detail =
    status === null
      ? `${formatPaise(budget.amountPaise)} budget · Off`
      : budgetDetail(status);
  const spent = status === null ? null : formatPaise(status.netSpendPaise);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        archived ? 'Archived' : null,
        spent === null ? null : `spent ${spent} this cycle`,
        detail,
      ]
        .filter((part): part is string => part !== null)
        .join(', ')}
      accessibilityHint="Opens the budget"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.line}>
        <CategoryIcon
          icon={category?.icon ?? ''}
          color={category?.color ?? colors.textMuted}
          muted={archived || status === null}
          size={28}
        />
        <View style={styles.middle}>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          {archived ? (
            <Text style={[styles.small, { color: colors.textMuted }]}>
              Archived
            </Text>
          ) : null}
        </View>
        {spent !== null ? (
          <Text style={[styles.amount, { color: colors.text }]}>{spent}</Text>
        ) : null}
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </View>
      {status !== null ? (
        <View style={[styles.track, { backgroundColor: colors.border }]}>
          <View
            style={[
              styles.fill,
              {
                backgroundColor: colors.accent,
                width: `${budgetBarPercent(status)}%`,
              },
            ]}
          />
        </View>
      ) : null}
      <Text style={[styles.small, { color: colors.textMuted }]}>{detail}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  middle: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.body,
  },
  amount: {
    ...typography.button,
    flexShrink: 0,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
  },
  small: {
    ...typography.body,
    fontSize: 13,
  },
});
