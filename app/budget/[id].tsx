// Create or edit a budget (docs/ARCHITECTURE.md, Sections 7.5 and 9; owner
// decisions T6.1 D1–D4, D8). `new` creates: an eligible category and an
// amount. Otherwise the budget's category is fixed; its amount can change,
// and it can be turned off or back on. There is no delete. Save is in the
// header, so it stays visible above the keyboard; the back arrow cancels.

import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '../../src/components/AmountInput';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { CategoryPicker } from '../../src/components/CategoryPicker';
import { CycleButton } from '../../src/components/CyclePreview';
import { ErrorText } from '../../src/components/TransactionForm';
import {
  useBudgetEditor,
  type BudgetSaveResult,
} from '../../src/hooks/useBudgets';
import { useTheme } from '../../src/hooks/useTheme';
import {
  budgetAmountErrorMessage,
  budgetCategoryErrorMessage,
  validateBudgetAmount,
  validateNewBudget,
  type BudgetFormErrors,
} from '../../src/lib/budgetList';
import { formatPaise } from '../../src/lib/money';
import { routeId } from '../../src/lib/people';
import { paiseToAmountText } from '../../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

type Editor = ReturnType<typeof useBudgetEditor>;

export default function BudgetScreen() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const editor = useBudgetEditor(routeId(id));
  const title = editor.isNew ? 'New budget' : 'Edit budget';

  if (editor.status !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title }} />
        {editor.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : editor.status === 'missing' ? (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              This budget no longer exists.
            </Text>
            <CycleButton label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              The budget couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={editor.reload} />
          </>
        )}
      </View>
    );
  }

  return <BudgetForm editor={editor} title={title} />;
}

// A message for a failed write; undefined when the form shows it inline or
// the attempt was ignored.
function failureNotice(result: BudgetSaveResult): string | undefined {
  if (result.ok) {
    return undefined;
  }
  switch (result.error) {
    case 'missing':
      return 'This budget no longer exists. Nothing was changed.';
    case 'conflict':
      return 'This category already has an active budget. Nothing was changed.';
    case 'unexpected':
      return 'The budget couldn’t be saved. Nothing was changed. Try again.';
    default:
      return undefined;
  }
}

function BudgetForm({ editor, title }: { editor: Editor; title: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { budget, category, isNew } = editor;
  const initialAmount =
    budget === undefined ? '' : paiseToAmountText(budget.amountPaise);

  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState(initialAmount);
  // Set once the amount has been edited or left, so an untouched form shows
  // no errors.
  const [amountTouched, setAmountTouched] = useState(false);
  // Errors reported by a save attempt; cleared by any change.
  const [saveErrors, setSaveErrors] = useState<BudgetFormErrors>({});
  const [notice, setNotice] = useState<string | undefined>(undefined);

  const check =
    budget === undefined
      ? validateNewBudget(
          { categoryId, amountText },
          editor.categories,
          editor.budgets,
          editor.transactions,
        )
      : validateBudgetAmount(
          budget.categoryId,
          amountText,
          editor.transactions,
        );
  const errors = check.ok ? {} : check.errors;
  const unchanged = budget !== undefined && amountText === initialAmount;
  const canSave = check.ok && !unchanged && !editor.busy && !editor.done;

  const amountError = amountTouched
    ? (errors.amount ?? saveErrors.amount)
    : undefined;
  // "Choose a category" waits until the amount has been touched; other
  // category problems always show.
  const categoryError =
    errors.category === 'missing' && !amountTouched
      ? saveErrors.category
      : (errors.category ?? saveErrors.category);

  const changed = () => {
    setSaveErrors({});
    setNotice(undefined);
  };

  const finish = (result: BudgetSaveResult) => {
    if (result.ok) {
      router.back();
      return;
    }
    if (result.error === 'invalid') {
      setAmountTouched(true);
      setSaveErrors(result.errors);
    }
    setNotice(failureNotice(result));
  };

  const save = () => {
    if (!canSave) {
      return;
    }
    changed();
    finish(
      budget === undefined
        ? editor.create({ categoryId, amountText })
        : editor.changeAmount(amountText),
    );
  };

  const toggle = () => {
    if (budget === undefined || editor.busy || editor.done) {
      return;
    }
    changed();
    finish(editor.setActive(!budget.isActive));
  };

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: !canSave, busy: editor.busy }}
              disabled={!canSave}
              onPress={save}
              hitSlop={spacing.sm}
              style={({ pressed }) => [
                styles.headerSave,
                {
                  backgroundColor: colors.accent,
                  opacity: !canSave ? 0.4 : pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonLabel, { color: colors.onAccent }]}>
                Save
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[
          styles.form,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {notice !== undefined ? <ErrorText message={notice} /> : null}
        {editor.refreshFailed ? (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            The latest data couldn’t be loaded. It’ll be checked again when you
            save.
          </Text>
        ) : null}

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Category</Text>
          {isNew ? (
            <>
              <CategoryPicker
                categories={editor.choices}
                selectedId={categoryId}
                onSelect={(next) => {
                  changed();
                  setCategoryId(next);
                }}
                emptyMessage="Every spending category already has a budget."
                onManage={() => router.push('/categories')}
              />
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                Spending categories without a budget. Categories that already
                have one, even one that’s off, aren’t listed.
              </Text>
            </>
          ) : (
            <View style={styles.fixedCategory}>
              <CategoryIcon
                icon={category?.icon ?? ''}
                color={category?.color ?? colors.textMuted}
                muted={category?.isArchived ?? false}
                size={28}
              />
              <Text style={[styles.hint, styles.grow, { color: colors.text }]}>
                {category?.name ?? 'Unknown category'}
                {category?.isArchived ? ' (archived)' : ''}
              </Text>
            </View>
          )}
          {categoryError !== undefined ? (
            <ErrorText message={budgetCategoryErrorMessage(categoryError)} />
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>
            Budget per cycle
          </Text>
          <AmountInput
            value={amountText}
            onChangeText={(text) => {
              changed();
              setAmountText(text);
              setAmountTouched(true);
            }}
            onBlur={() => setAmountTouched(true)}
            invalid={amountError !== undefined}
          />
          {amountError !== undefined ? (
            <ErrorText message={budgetAmountErrorMessage(amountError)} />
          ) : (
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              The same amount applies to every salary cycle.
            </Text>
          )}
        </View>

        {budget !== undefined ? (
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>Status</Text>
            <Text style={[styles.hint, { color: colors.text }]}>
              {budget.isActive
                ? `On: ${formatPaise(budget.amountPaise)} per cycle, shown here and on Home.`
                : `Off: ${formatPaise(budget.amountPaise)} per cycle, not shown on Home.`}
            </Text>
            <CycleButton
              label={budget.isActive ? 'Turn off budget' : 'Turn on budget'}
              disabled={editor.busy || editor.done}
              accessibilityHint={
                budget.isActive
                  ? 'Stops tracking this budget. You can turn it back on.'
                  : 'Starts tracking this budget again.'
              }
              onPress={toggle}
            />
          </View>
        ) : null}
      </ScrollView>
    </>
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
  form: {
    padding: spacing.md,
    gap: spacing.lg,
  },
  field: {
    gap: spacing.sm,
  },
  label: {
    ...typography.button,
  },
  hint: {
    ...typography.body,
  },
  grow: {
    flex: 1,
  },
  fixedCategory: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
  },
  headerSave: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  buttonLabel: {
    ...typography.button,
  },
});
