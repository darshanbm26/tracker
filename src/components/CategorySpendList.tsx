// Spending by category for one cycle, with thin budget bars
// (docs/ARCHITECTURE.md, Sections 7.5, 8.5, 9 and 9.1). Net spend is debits
// minus refunds, so it can be 0 or negative. Budget states are given in
// words; the bar uses the accent colour and is capped at 100% wide, while
// its label keeps the actual percentage.

import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import {
  budgetBarPercent,
  budgetLabel,
  type CategoryRow,
  type CyclePeriod,
} from '../lib/home';
import { formatPaise } from '../lib/money';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CategoryIcon } from './CategoryIcon';

type RowCategory = {
  name: string;
  color: string;
  icon: string;
  isArchived: boolean;
};

type Props = {
  rows: readonly CategoryRow[];
  categoryById: ReadonlyMap<string, RowCategory>;
  period: CyclePeriod;
};

export function CategorySpendList({ rows, categoryById, period }: Props) {
  const { colors } = useTheme();
  const budgeted = rows.some((row) => row.budget !== null);
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: colors.text }]}
      >
        Spending by category
      </Text>
      {budgeted && period === 'past' ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          Compared with your current budgets: past budget amounts aren’t kept.
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          No spending in this cycle.
        </Text>
      ) : (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {rows.map((row, index) => (
            <SpendRow
              key={row.categoryId}
              row={row}
              category={categoryById.get(row.categoryId)}
              first={index === 0}
            />
          ))}
        </View>
      )}
    </View>
  );
}

type SpendRowProps = {
  row: CategoryRow;
  category: RowCategory | undefined;
  first: boolean;
};

function SpendRow({ row, category, first }: SpendRowProps) {
  const { colors } = useTheme();
  const name = category?.name ?? 'Unknown category';
  const archived = category?.isArchived ?? false;
  const amount = formatPaise(row.netSpendPaise);
  const budget = row.budget === null ? null : budgetLabel(row.budget);
  return (
    <View
      accessible
      accessibilityLabel={[
        name,
        archived ? 'Archived' : null,
        `spent ${amount}`,
        budget,
      ]
        .filter((part): part is string => part !== null)
        .join(', ')}
      style={[
        styles.row,
        first
          ? null
          : {
              borderTopColor: colors.border,
              borderTopWidth: StyleSheet.hairlineWidth,
            },
      ]}
    >
      <View style={styles.line}>
        <CategoryIcon
          icon={category?.icon ?? ''}
          color={category?.color ?? colors.textMuted}
          muted={archived}
          size={28}
        />
        <View style={styles.middle}>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          {archived ? (
            <Text style={[styles.note, { color: colors.textMuted }]}>
              Archived
            </Text>
          ) : null}
        </View>
        <Text style={[styles.amount, { color: colors.text }]}>{amount}</Text>
      </View>
      {row.budget !== null && budget !== null ? (
        <View style={styles.budget}>
          <View style={[styles.track, { backgroundColor: colors.border }]}>
            <View
              style={[
                styles.fill,
                {
                  backgroundColor: colors.accent,
                  width: `${budgetBarPercent(row.budget)}%`,
                },
              ]}
            />
          </View>
          <Text style={[styles.note, { color: colors.textMuted }]}>
            {budget}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  heading: {
    ...typography.button,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  row: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  middle: {
    flex: 1,
  },
  name: {
    ...typography.body,
  },
  // The amount keeps its full width; a long name wraps instead.
  amount: {
    ...typography.button,
    flexShrink: 0,
  },
  note: {
    ...typography.body,
    fontSize: 13,
  },
  budget: {
    gap: spacing.xs,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
  },
});
