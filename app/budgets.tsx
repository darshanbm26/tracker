// Budgets (docs/ARCHITECTURE.md, Sections 7.5 and 9; owner decisions T6.1
// D1, D5–D9): this salary cycle's progress for every active budget, then
// the budgets turned off. Tap one to edit it; Add is in the header (and in
// the empty state). Opened from Settings.

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BudgetRow } from '../src/components/BudgetRow';
import { CycleButton } from '../src/components/CyclePreview';
import { useBudgets } from '../src/hooks/useBudgets';
import { useTheme } from '../src/hooks/useTheme';
import type { BudgetRowData } from '../src/lib/budgetList';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

const addBudget = () => router.push('/budget/new');

export default function BudgetsScreen() {
  const { colors } = useTheme();
  const budgets = useBudgets();

  const header = (
    <Stack.Screen
      options={{
        title: 'Budgets',
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add budget"
            onPress={addBudget}
            style={({ pressed }) => [
              styles.headerButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Ionicons name="add" size={26} color={colors.accent} />
          </Pressable>
        ),
      }}
    />
  );

  const { view } = budgets;
  if (budgets.status !== 'ready' || view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        {budgets.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              Budgets couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={budgets.reload} />
          </>
        )}
      </View>
    );
  }

  if (view.active.length === 0 && view.off.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        <Text style={[styles.message, { color: colors.textMuted }]}>
          No budgets yet. Set a limit for a spending category.
        </Text>
        <CycleButton label="Add budget" primary onPress={addBudget} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      {header}
      {budgets.refreshFailed ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          Budgets couldn’t be refreshed. Showing the last loaded data.
        </Text>
      ) : null}
      <Text style={[styles.note, { color: colors.textMuted }]}>
        This cycle: {view.cycleLabel}. Progress is net spending: refunds reduce
        it.
      </Text>
      {view.active.length === 0 ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          No active budgets.
        </Text>
      ) : (
        <Section rows={view.active} />
      )}
      {view.off.length > 0 ? (
        <View style={styles.section}>
          <Text
            accessibilityRole="header"
            style={[styles.heading, { color: colors.text }]}
          >
            Off
          </Text>
          <Text style={[styles.note, { color: colors.textMuted }]}>
            Not shown on Home. Open one to turn it back on.
          </Text>
          <Section rows={view.off} />
        </View>
      ) : null}
    </ScrollView>
  );
}

function Section({ rows }: { rows: readonly BudgetRowData[] }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {rows.map((row, index) => (
        <View
          key={row.budget.id}
          style={
            index === 0
              ? null
              : {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                }
          }
        >
          <BudgetRow
            row={row}
            onPress={() => router.push(`/budget/${row.budget.id}`)}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  message: {
    ...typography.body,
    textAlign: 'center',
  },
  content: {
    gap: spacing.md,
    padding: spacing.md,
  },
  note: {
    ...typography.body,
    fontSize: 14,
  },
  headerButton: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  section: {
    gap: spacing.sm,
  },
  heading: {
    ...typography.button,
  },
});
