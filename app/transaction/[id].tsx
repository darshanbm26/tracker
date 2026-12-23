import { router, Stack, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { TransactionForm } from '../../src/components/TransactionForm';
import {
  useTransactionEditor,
  type EditorTarget,
} from '../../src/hooks/useTransactionEditor';
import { useTheme } from '../../src/hooks/useTheme';
import { formatPaise } from '../../src/lib/money';
import type { TransactionFormValues } from '../../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

// Reserved route id for creating a refund (`/transaction/new?refundOf=<id>`);
// UUIDs never equal it.
const NEW_ID = 'new';

// Section 9: Edit transaction (the Add form plus Delete and "Add refund"),
// and Add refund.
export default function TransactionScreen() {
  const params = useLocalSearchParams<{ id: string; refundOf?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const refundOf = typeof params.refundOf === 'string' ? params.refundOf : '';
  const target: EditorTarget | undefined =
    id === NEW_ID
      ? refundOf === ''
        ? undefined
        : { kind: 'refund', originalId: refundOf }
      : id === ''
        ? undefined
        : { kind: 'edit', id };

  if (target === undefined) {
    return <Missing title="Transaction" />;
  }
  return (
    <Editor
      key={target.kind === 'edit' ? target.id : `refund:${target.originalId}`}
      target={target}
    />
  );
}

function Editor({ target }: { target: EditorTarget }) {
  const { colors } = useTheme();
  const editor = useTransactionEditor(target);
  const { row, original, initial, context } = editor;
  const isRefund = target.kind === 'refund' || original !== undefined;
  const title =
    target.kind === 'refund'
      ? 'Add refund'
      : isRefund
        ? 'Edit refund'
        : 'Edit transaction';

  if (editor.status === 'missing') {
    return <Missing title={title} />;
  }
  if (editor.status !== 'ready' || initial === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title }} />
        {editor.status === 'error' ? (
          <>
            <Text style={[styles.centerText, { color: colors.text }]}>
              The transaction couldn’t be loaded.
            </Text>
            <Button label="Try again" onPress={editor.reload} />
          </>
        ) : (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        )}
      </View>
    );
  }

  const save = (values: TransactionFormValues) => {
    const result = editor.save(values);
    if (result.ok) {
      router.back();
      return { ok: true } as const;
    }
    if (result.error === 'invalid') {
      return { ok: false, errors: result.errors } as const;
    }
    if (result.error === 'missing') {
      return {
        ok: false,
        notice: 'This transaction no longer exists. Nothing was saved.',
      } as const;
    }
    if (result.error === 'unexpected') {
      return {
        ok: false,
        notice:
          target.kind === 'refund'
            ? 'The refund couldn’t be saved. Nothing was saved.'
            : 'The changes couldn’t be saved. Nothing was changed.',
      } as const;
    }
    return { ok: false } as const;
  };

  const runDelete = (includeRefunds: boolean) => {
    const result = editor.remove(includeRefunds);
    if (result.ok) {
      router.back();
    } else if (result.error === 'needs_confirmation') {
      editor.reload();
      confirmDelete(0);
    } else if (result.error !== 'busy') {
      Alert.alert(
        'Couldn’t delete',
        'The transaction couldn’t be deleted. Nothing was changed.',
      );
    }
  };

  const confirmDelete = (refunds: number) => {
    Alert.alert(
      'Delete expense and its refunds?',
      `This expense and its ${refunds === 1 ? 'refund' : refunds > 1 ? `${refunds} refunds` : 'refunds'} will be deleted together. You can undo this from the list for 10 seconds.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => runDelete(true),
        },
      ],
    );
  };

  const remove = () => {
    if (editor.refundCount > 0) {
      confirmDelete(editor.refundCount);
    } else {
      runDelete(false);
    }
  };

  const canRefund =
    row !== undefined &&
    row.type === 'debit' &&
    row.linkedTransactionId === null;
  const remaining =
    row === undefined ? 0 : row.amountPaise - editor.refundedPaise;

  return (
    <TransactionForm
      title={title}
      categories={editor.categories}
      initial={initial}
      context={context}
      typeLockedHint={
        editor.typeLocked && !isRefund
          ? 'This expense has refunds, so it stays a debit.'
          : undefined
      }
      categoryHint={
        editor.typeLocked && !isRefund
          ? 'Changing the category also changes the category of its refunds.'
          : undefined
      }
      requireChange={target.kind === 'edit'}
      busy={editor.busy}
      done={editor.saved}
      refreshFailed={editor.refreshFailed}
      onSave={save}
    >
      {target.kind === 'edit' ? (
        <View style={[styles.actions, { borderTopColor: colors.border }]}>
          {canRefund ? (
            <>
              {editor.refundedPaise > 0 ? (
                <Text style={[styles.hint, { color: colors.textMuted }]}>
                  Refunded {formatPaise(editor.refundedPaise)} of{' '}
                  {formatPaise(row.amountPaise)}.
                </Text>
              ) : null}
              {remaining > 0 ? (
                <Button
                  label="Add refund"
                  onPress={() =>
                    router.push(`/transaction/${NEW_ID}?refundOf=${row.id}`)
                  }
                  disabled={editor.busy || editor.saved}
                />
              ) : (
                <Text style={[styles.hint, { color: colors.textMuted }]}>
                  This expense is fully refunded.
                </Text>
              )}
            </>
          ) : null}
          <Button
            label="Delete"
            onPress={remove}
            disabled={editor.busy || editor.saved}
          />
        </View>
      ) : null}
    </TransactionForm>
  );
}

function Missing({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title }} />
      <Text style={[styles.centerText, { color: colors.text }]}>
        This transaction no longer exists.
      </Text>
      <Button label="Back" onPress={() => router.back()} />
    </View>
  );
}

function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: colors.border,
          backgroundColor: colors.surface,
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text style={[styles.buttonLabel, { color: colors.text }]}>{label}</Text>
    </Pressable>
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
  actions: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  hint: {
    ...typography.body,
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
