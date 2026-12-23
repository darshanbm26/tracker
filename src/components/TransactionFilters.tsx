import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { orderCategories, type OrderableCategory } from '../lib/categories';
import {
  EARLIEST_DATE,
  formatLocalDate,
  fromPickerDate,
  localDateOf,
  toPickerDate,
  type LocalDate,
} from '../lib/dates';
import { PAYMENT_MODES } from '../lib/transactionForm';
import type { TransactionFilters as Filters } from '../lib/transactionList';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Chip, ErrorText } from './TransactionForm';

type TransactionFiltersProps = {
  filters: Filters;
  onChange: (filters: Filters) => void;
  // All live categories, archived ones included (marked).
  categories: readonly OrderableCategory[];
  // For date labels and the calendar's starting date.
  now: number;
  invalidRange: boolean;
};

// The filter panel of the Transactions list (Section 9): type, category,
// date range and payment mode, one choice each; "All" turns a filter off.
export function TransactionFilters({
  filters,
  onChange,
  categories,
  now,
  invalidRange,
}: TransactionFiltersProps) {
  const { colors } = useTheme();
  const set = (changes: Partial<Filters>) =>
    onChange({ ...filters, ...changes });

  const pick = (which: 'from' | 'to') => {
    const current = filters[which] ?? localDateOf(now);
    DateTimePickerAndroid.open({
      value: toPickerDate(current),
      mode: 'date',
      minimumDate: toPickerDate(EARLIEST_DATE),
      onValueChange: (_event, picked) => {
        const date: LocalDate = fromPickerDate(picked);
        set(which === 'from' ? { from: date } : { to: date });
      },
    });
  };

  return (
    <View style={styles.panel}>
      <Group label="Type">
        <Chip
          label="All"
          selected={filters.type === null}
          onPress={() => set({ type: null })}
        />
        <Chip
          label="Credit"
          selected={filters.type === 'credit'}
          onPress={() => set({ type: 'credit' })}
        />
        <Chip
          label="Debit"
          selected={filters.type === 'debit'}
          onPress={() => set({ type: 'debit' })}
        />
      </Group>

      <Group label="Category">
        <Chip
          label="All"
          selected={filters.categoryId === null}
          onPress={() => set({ categoryId: null })}
        />
        {orderCategories(categories).map((category) => (
          <Chip
            key={category.id}
            label={
              category.isArchived
                ? `${category.name} (archived)`
                : category.name
            }
            selected={filters.categoryId === category.id}
            onPress={() => set({ categoryId: category.id })}
          />
        ))}
      </Group>

      <Group label="Payment mode">
        <Chip
          label="All"
          selected={filters.paymentMode === null}
          onPress={() => set({ paymentMode: null })}
        />
        {PAYMENT_MODES.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            selected={filters.paymentMode === option.value}
            onPress={() => set({ paymentMode: option.value })}
          />
        ))}
      </Group>

      <Group label="Dates (inclusive)">
        <Chip
          label={
            filters.from === null
              ? 'From: any'
              : `From: ${formatLocalDate(filters.from, now)}`
          }
          icon="calendar-outline"
          selected={filters.from !== null}
          accessibilityHint="Opens a calendar"
          onPress={() => pick('from')}
        />
        <Chip
          label={
            filters.to === null
              ? 'To: any'
              : `To: ${formatLocalDate(filters.to, now)}`
          }
          icon="calendar-outline"
          selected={filters.to !== null}
          accessibilityHint="Opens a calendar"
          onPress={() => pick('to')}
        />
        {filters.from !== null || filters.to !== null ? (
          <Chip
            label="Any date"
            selected={false}
            onPress={() => set({ from: null, to: null })}
          />
        ) : null}
      </Group>
      {invalidRange ? (
        <ErrorText message="The From date must be on or before the To date." />
      ) : null}
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        All chosen filters apply together.
      </Text>
    </View>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.md,
  },
  group: {
    gap: spacing.sm,
  },
  label: {
    ...typography.button,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  hint: {
    ...typography.body,
  },
});
