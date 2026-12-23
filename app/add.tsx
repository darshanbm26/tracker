import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  TransactionForm,
  type FormSubmitResult,
} from '../src/components/TransactionForm';
import { useQuickAdd } from '../src/hooks/useQuickAdd';
import { useTheme } from '../src/hooks/useTheme';
import { localDateOf } from '../src/lib/dates';
import {
  DEFAULT_PAYMENT_MODE,
  type TransactionFormValues,
} from '../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

// Section 9: the Add modal. Opened from the Add button on Home and
// Transactions; closes after a successful save. The form itself is shared
// with Edit transaction (src/components/TransactionForm.tsx).
export default function AddScreen() {
  const { colors } = useTheme();
  const quickAdd = useQuickAdd();

  if (quickAdd.status !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {quickAdd.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text style={[styles.centerText, { color: colors.text }]}>
              The form couldn’t be loaded.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={quickAdd.reload}
              style={({ pressed }) => [
                styles.button,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonLabel, { color: colors.text }]}>
                Try again
              </Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  return <QuickAddForm quickAdd={quickAdd} />;
}

function QuickAddForm({
  quickAdd,
}: {
  quickAdd: ReturnType<typeof useQuickAdd>;
}) {
  const [initial] = useState<TransactionFormValues>(() => ({
    type: quickAdd.initialType,
    amountText: '',
    categoryId: null,
    date: localDateOf(Date.now()),
    paymentMode: DEFAULT_PAYMENT_MODE,
    note: '',
  }));

  const save = (values: TransactionFormValues): FormSubmitResult => {
    const result = quickAdd.save(values);
    if (result.ok) {
      if (result.typeRemembered) {
        router.back();
      } else {
        Alert.alert(
          'Transaction saved',
          'Credit or Debit couldn’t be remembered for next time.',
          [{ text: 'OK', onPress: () => router.back() }],
          { cancelable: false },
        );
      }
      return { ok: true };
    }
    if (result.error === 'invalid') {
      return { ok: false, errors: result.errors };
    }
    if (result.error === 'unexpected') {
      return {
        ok: false,
        notice: 'The transaction couldn’t be saved. Nothing was saved.',
      };
    }
    return { ok: false };
  };

  return (
    <TransactionForm
      categories={quickAdd.categories}
      initial={initial}
      busy={quickAdd.busy}
      done={quickAdd.saved}
      refreshFailed={quickAdd.refreshFailed}
      onSave={save}
    />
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
  centerText: {
    ...typography.body,
    textAlign: 'center',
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
