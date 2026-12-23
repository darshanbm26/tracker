// Home (docs/ARCHITECTURE.md, Sections 8.5 and 9): the selected cycle with
// ‹ ›, Credits / Debits / Net, spending by category with budget bars, the
// current outstanding lending, and the cycle's five newest transactions.
// Home is read-only. A delete made on the Edit screen opened from here can
// be undone here, through the shared undo store (as on Transactions).

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AddButton } from '../../src/components/AddButton';
import { CategorySpendList } from '../../src/components/CategorySpendList';
import { CycleNavigator } from '../../src/components/CycleNavigator';
import { CycleButton } from '../../src/components/CyclePreview';
import { LendingSummary } from '../../src/components/LendingSummary';
import { SummaryCards } from '../../src/components/SummaryCards';
import { TxRow } from '../../src/components/TxRow';
import { UndoSnackbar } from '../../src/components/UndoSnackbar';
import { endUndo, useDeleteUndo } from '../../src/hooks/useDeleteUndo';
import {
  useHomeSummary,
  type Transaction,
} from '../../src/hooks/useHomeSummary';
import { useTheme } from '../../src/hooks/useTheme';
import { cycleTitle } from '../../src/lib/home';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

// The Add button floats over the full-height scroll view, 16 dp from its
// bottom-right corner (AddButton: 56 dp, bottom spacing.md). The scroll
// content ends with this much padding, so at full scroll the last row sits
// a further 16 dp above the button. Like Transactions, no safe-area inset is
// added: the tab bar already accounts for it and the screen ends above it.
const ADD_BUTTON_SPACE = 56 + spacing.md * 2;
// While an undo is pending, the snackbar (at least 52 dp tall) sits above
// the button, and the padding grows by its height plus a 16 dp gap.
const SNACKBAR_SPACE = minTouchTarget + spacing.sm + spacing.md;

export default function HomeScreen() {
  const { colors } = useTheme();
  const home = useHomeSummary();
  const pending = useDeleteUndo();
  // Set when Home opens a transaction, so an undo offered on the Edit screen
  // survives the trip back; leaving Home otherwise ends it.
  const keepUndo = useRef(false);

  useFocusEffect(
    useCallback(() => {
      keepUndo.current = false;
      return () => {
        if (!keepUndo.current) {
          endUndo();
        }
      };
    }, []),
  );

  const open = (row: Transaction) => {
    keepUndo.current = true;
    router.push(`/transaction/${row.id}`);
  };

  const undo = () => {
    const result = home.undo();
    if (!result.ok && result.error !== 'none') {
      Alert.alert(
        'Couldn’t undo',
        result.error === 'expired'
          ? 'The time to undo has passed. The transaction stays deleted.'
          : 'The transaction couldn’t be restored. It stays deleted.',
      );
    }
  };

  const { view } = home;
  if (home.status !== 'ready' || view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {home.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text style={[styles.text, { color: colors.text }]}>
              Your summary couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={home.reload} />
          </>
        )}
        <AddButton />
      </View>
    );
  }

  const { selected, summary } = view;
  const showUndo = pending !== null && home.focused;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: ADD_BUTTON_SPACE + (showUndo ? SNACKBAR_SPACE : 0),
          },
        ]}
      >
        {home.refreshFailed ? (
          <Text style={[styles.note, { color: colors.textMuted }]}>
            The summary couldn’t be refreshed. Showing the last loaded data.
          </Text>
        ) : null}
        <CycleNavigator
          title={cycleTitle(selected.cycle, view.now)}
          period={selected.period}
          canGoBack={selected.previous !== null}
          canGoForward={selected.next !== null}
          onPrevious={home.showPrevious}
          onNext={home.showNext}
          onCurrent={home.showCurrent}
        />
        <SummaryCards totals={summary.totals} />
        <CategorySpendList
          rows={summary.categories}
          categoryById={view.categoryById}
          period={selected.period}
        />
        <LendingSummary totals={view.lending} />
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text
              accessibilityRole="header"
              style={[styles.heading, { color: colors.text }]}
            >
              Recent in this cycle
            </Text>
            {summary.recent.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="See all transactions"
                accessibilityHint="Opens the Transactions tab with all transactions"
                onPress={() => router.navigate('/transactions')}
                style={({ pressed }) => [
                  styles.link,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.linkLabel, { color: colors.accent }]}>
                  See all
                </Text>
              </Pressable>
            ) : null}
          </View>
          {summary.recent.length === 0 ? (
            <View style={styles.empty}>
              <Text style={[styles.text, { color: colors.textMuted }]}>
                No transactions in this cycle.
              </Text>
              {selected.period === 'current' ? (
                <CycleButton
                  label="Add transaction"
                  primary
                  onPress={() => router.push('/add')}
                />
              ) : null}
            </View>
          ) : (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {summary.recent.map((row, index) => (
                <View
                  key={row.id}
                  style={
                    index === 0
                      ? null
                      : {
                          borderTopColor: colors.border,
                          borderTopWidth: StyleSheet.hairlineWidth,
                        }
                  }
                >
                  <TxRow
                    transaction={row}
                    category={view.categoryById.get(row.categoryId)}
                    refundedPaise={view.refunded.get(row.id) ?? 0}
                    onPress={() => open(row)}
                    compact
                  />
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      {showUndo ? (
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
  scroll: {
    flex: 1,
  },
  content: {
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  // The heading and "See all" share a line when they fit; "See all" wraps
  // below the heading on a narrow screen or at a large font.
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
  },
  link: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  linkLabel: {
    ...typography.button,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  heading: {
    ...typography.button,
  },
  empty: {
    gap: spacing.md,
  },
  text: {
    ...typography.body,
    textAlign: 'center',
  },
  note: {
    ...typography.body,
  },
});
