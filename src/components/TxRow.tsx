import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { formatPaise } from '../lib/money';
import { PAYMENT_MODES } from '../lib/transactionForm';
import { isRefund, type ListTransaction } from '../lib/transactionList';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CategoryIcon } from './CategoryIcon';

type RowCategory = {
  name: string;
  color: string;
  icon: string;
  isArchived: boolean;
};

type TxRowProps = {
  transaction: ListTransaction;
  // Undefined only if the category could not be found.
  category: RowCategory | undefined;
  // The live refunded total of this transaction (0 for none).
  refundedPaise: number;
  onPress: () => void;
  // Omitted where deleting isn't offered (Home): then there is no long-press
  // or TalkBack Delete, and the hint doesn't mention deleting.
  onDelete?: () => void;
  // Home's denser look: no border of its own (the caller groups the rows),
  // a smaller icon, and "Refund" / "Archived" shown as muted metadata in the
  // details line instead of boxed tags. The default is the Transactions list
  // look.
  compact?: boolean;
};

function modeLabel(mode: ListTransaction['paymentMode']): string {
  return PAYMENT_MODES.find((option) => option.value === mode)?.label ?? mode;
}

// One transaction in the list (Section 9): tap to edit, long-press (or the
// TalkBack "Delete" action) to delete when `onDelete` is given.
export function TxRow({
  transaction,
  category,
  refundedPaise,
  onPress,
  onDelete,
  compact = false,
}: TxRowProps) {
  const { colors } = useTheme();
  const credit = transaction.type === 'credit';
  const refund = isRefund(transaction);
  const name = category?.name ?? 'Unknown category';
  const amount = `${credit ? '+' : '−'}${formatPaise(transaction.amountPaise)}`;
  const tags = [
    refund ? 'Refund' : null,
    category?.isArchived ? 'Archived' : null,
  ].filter((tag): tag is string => tag !== null);
  const details = [
    ...(compact ? tags : []),
    modeLabel(transaction.paymentMode),
    transaction.note,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
  const refunded =
    refundedPaise > 0 ? `Refunded ${formatPaise(refundedPaise)}` : undefined;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        ...tags,
        `${credit ? 'credit' : 'debit'} ${formatPaise(transaction.amountPaise)}`,
        refunded,
        details,
      ]
        .filter((part) => part !== undefined && part !== '')
        .join(', ')}
      accessibilityHint={
        onDelete !== undefined
          ? 'Opens the transaction. Long press to delete.'
          : 'Opens the transaction.'
      }
      accessibilityActions={
        onDelete !== undefined
          ? [
              { name: 'activate', label: 'Edit' },
              { name: 'delete', label: 'Delete' },
            ]
          : [{ name: 'activate', label: 'Edit' }]
      }
      onAccessibilityAction={(event) => {
        if (
          event.nativeEvent.actionName === 'delete' &&
          onDelete !== undefined
        ) {
          onDelete();
        } else {
          onPress();
        }
      }}
      onPress={onPress}
      onLongPress={onDelete}
      style={({ pressed }) => [
        compact ? styles.compactRow : styles.row,
        compact
          ? { opacity: pressed ? 0.7 : 1 }
          : {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.7 : 1,
            },
      ]}
    >
      <CategoryIcon
        icon={category?.icon ?? ''}
        color={category?.color ?? colors.textMuted}
        muted={category?.isArchived ?? false}
        size={compact ? 32 : undefined}
      />
      <View style={styles.middle}>
        <View style={styles.titleRow}>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          {(compact ? [] : tags).map((tag) => (
            <Text
              key={tag}
              style={[
                styles.tag,
                { color: colors.textMuted, borderColor: colors.border },
              ]}
            >
              {tag}
            </Text>
          ))}
        </View>
        {details !== '' ? (
          <Text
            numberOfLines={1}
            style={[styles.details, { color: colors.textMuted }]}
          >
            {details}
          </Text>
        ) : null}
      </View>
      <View style={styles.amounts}>
        <Text
          style={[
            styles.amount,
            { color: credit ? colors.credit : colors.debit },
          ]}
        >
          {amount}
        </Text>
        {refunded !== undefined ? (
          <Text style={[styles.details, { color: colors.textMuted }]}>
            {refunded}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget + spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
  },
  middle: {
    flex: 1,
    gap: spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  name: {
    ...typography.button,
  },
  tag: {
    ...typography.body,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  details: {
    ...typography.body,
  },
  amounts: {
    alignItems: 'flex-end',
    gap: spacing.xs,
    flexShrink: 0,
  },
  amount: {
    ...typography.button,
  },
});
