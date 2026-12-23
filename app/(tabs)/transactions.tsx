import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AddButton } from '../../src/components/AddButton';
import { TransactionFilters } from '../../src/components/TransactionFilters';
import { TxRow } from '../../src/components/TxRow';
import { UndoSnackbar } from '../../src/components/UndoSnackbar';
import { endUndo, useDeleteUndo } from '../../src/hooks/useDeleteUndo';
import { useTheme } from '../../src/hooks/useTheme';
import {
  useTransactions,
  type Transaction,
} from '../../src/hooks/useTransactions';
import { formatLocalDate } from '../../src/lib/dates';
import { formatPaise } from '../../src/lib/money';
import {
  activeFilterCount,
  filterTransactions,
  groupByDay,
  isInvalidRange,
  NO_FILTERS,
  refundedTotals,
  type TransactionFilters as Filters,
} from '../../src/lib/transactionList';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

// Room for the floating Add button (56 dp plus its margin).
const ADD_BUTTON_SPACE = 56 + spacing.md * 2;
// Room for the snackbar above it.
const SNACKBAR_SPACE = minTouchTarget + spacing.sm + spacing.md;

function dayNet(paise: number): string {
  return `Day net ${paise > 0 ? '+' : ''}${formatPaise(paise)}`;
}

// Section 9: the transaction list, grouped by date with each day's net,
// search by note and filters; tap to edit, long-press to delete with an
// undo snackbar.
export default function TransactionsScreen() {
  const { colors } = useTheme();
  const list = useTransactions();
  const pending = useDeleteUndo();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Set when this screen opens a transaction, so the pending undo survives
  // the trip to the Edit screen and back; leaving otherwise ends it.
  const keepUndo = useRef(false);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      keepUndo.current = false;
      return () => {
        if (!keepUndo.current) {
          endUndo();
        }
      };
    }, []),
  );

  const { transactions, categories } = list;
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const refunded = useMemo(() => refundedTotals(transactions), [transactions]);
  const sections = useMemo(
    () => groupByDay(filterTransactions(transactions, filters)),
    [transactions, filters],
  );
  const invalidRange = isInvalidRange(filters);
  const active = activeFilterCount(filters);

  const runDelete = (row: Transaction, includeRefunds: boolean) => {
    const result = list.remove(row.id, includeRefunds);
    if (result.ok || result.error === 'busy' || result.error === 'not_found') {
      return;
    }
    if (result.error === 'needs_confirmation') {
      // The list was out of date: refunds were added elsewhere.
      list.reload();
      confirmDelete(row, 0);
      return;
    }
    Alert.alert(
      'Couldn’t delete',
      'The transaction couldn’t be deleted. Nothing was changed.',
    );
  };

  const confirmDelete = (row: Transaction, refunds: number) => {
    Alert.alert(
      'Delete expense and its refunds?',
      `This expense and its ${refunds === 1 ? 'refund' : refunds > 1 ? `${refunds} refunds` : 'refunds'} will be deleted together. You can undo this for 10 seconds.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => runDelete(row, true),
        },
      ],
    );
  };

  const remove = (row: Transaction) => {
    const refunds =
      row.linkedTransactionId === null
        ? transactions.filter((t) => t.linkedTransactionId === row.id).length
        : 0;
    if (refunds > 0) {
      confirmDelete(row, refunds);
    } else {
      runDelete(row, false);
    }
  };

  const undo = () => {
    const result = list.undo();
    if (!result.ok && result.error !== 'none') {
      Alert.alert(
        'Couldn’t undo',
        result.error === 'expired'
          ? 'The time to undo has passed. The transaction stays deleted.'
          : 'The transaction couldn’t be restored. It stays deleted.',
      );
    }
  };

  const open = (row: Transaction) => {
    keepUndo.current = true;
    router.push(`/transaction/${row.id}`);
  };

  if (list.status !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {list.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text style={[styles.centerText, { color: colors.text }]}>
              Your transactions couldn’t be loaded.
            </Text>
            <Button label="Try again" onPress={list.reload} />
          </>
        )}
        <AddButton />
      </View>
    );
  }

  const header = (
    <View style={styles.header}>
      {list.refreshFailed ? (
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          The list couldn’t be refreshed. Showing the last loaded transactions.
        </Text>
      ) : null}
      {showFilters ? (
        <TransactionFilters
          filters={filters}
          onChange={setFilters}
          categories={categories}
          now={now}
          invalidRange={invalidRange}
        />
      ) : null}
      {active > 0 ? (
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          {active} {active === 1 ? 'filter' : 'filters'} on. Day totals count
          only the transactions shown.
        </Text>
      ) : null}
    </View>
  );

  const empty =
    transactions.length === 0 ? (
      <View style={styles.empty}>
        <Text style={[styles.centerText, { color: colors.text }]}>
          No transactions yet. Add your first one.
        </Text>
        <Button label="Add transaction" onPress={() => router.push('/add')} />
      </View>
    ) : (
      <View style={styles.empty}>
        <Text style={[styles.centerText, { color: colors.text }]}>
          {invalidRange
            ? 'Fix the date range to see transactions.'
            : 'No transactions match.'}
        </Text>
        <Button label="Clear filters" onPress={() => setFilters(NO_FILTERS)} />
      </View>
    );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {transactions.length > 0 ? (
        <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
          <TextInput
            accessibilityLabel="Search notes"
            value={filters.query}
            onChangeText={(query) => setFilters({ ...filters, query })}
            placeholder="Search notes"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            returnKeyType="search"
            style={[
              styles.search,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              active > 0 ? `Filters, ${active} on` : 'Filters'
            }
            accessibilityState={{ expanded: showFilters }}
            onPress={() => setShowFilters(!showFilters)}
            style={({ pressed }) => [
              styles.iconButton,
              {
                borderColor: active > 0 ? colors.accent : colors.border,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Ionicons name="options-outline" size={22} color={colors.text} />
            {active > 0 ? (
              <Text style={[styles.badge, { color: colors.text }]}>
                {active}
              </Text>
            ) : null}
          </Pressable>
          {active > 0 ? (
            <Button label="Clear" onPress={() => setFilters(NO_FILTERS)} />
          ) : null}
        </View>
      ) : null}
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.id}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={[
          styles.list,
          {
            paddingBottom:
              ADD_BUTTON_SPACE + (pending !== null ? SNACKBAR_SPACE : 0),
          },
        ]}
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader} accessibilityRole="header">
            <Text style={[styles.dayLabel, { color: colors.text }]}>
              {formatLocalDate(section.date, now)}
            </Text>
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              {dayNet(section.netPaise)}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <TxRow
            transaction={item}
            category={categoryById.get(item.categoryId)}
            refundedPaise={refunded.get(item.id) ?? 0}
            onPress={() => open(item)}
            onDelete={() => remove(item)}
          />
        )}
        ItemSeparatorComponent={Separator}
      />
      {pending !== null ? (
        <UndoSnackbar
          message={pending.message}
          onUndo={undo}
          bottom={ADD_BUTTON_SPACE}
        />
      ) : null}
      <AddButton />
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: colors.border,
          backgroundColor: colors.surface,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text style={[styles.buttonLabel, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  centerText: {
    ...typography.body,
    textAlign: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  search: {
    ...typography.body,
    flex: 1,
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  iconButton: {
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  badge: {
    ...typography.button,
  },
  header: {
    gap: spacing.md,
  },
  list: {
    padding: spacing.md,
    gap: spacing.sm,
    flexGrow: 1,
  },
  dayHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  dayLabel: {
    ...typography.button,
  },
  hint: {
    ...typography.body,
  },
  separator: {
    height: spacing.sm,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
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
