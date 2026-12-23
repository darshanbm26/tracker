// The cycle's financial summary (docs/ARCHITECTURE.md, Sections 8.5 and 9):
// one full-width card with Net on top (the largest figure, with the whole
// width), then Credits and Debits in two columns. Credits exclude refunds;
// debits are net of refunds and can be negative; net is credits − debits
// for the cycle, not a bank balance.
//
// Amounts are always shown in full (formatPaise, never shortened). Each
// column is as wide as its content and the row wraps, so when Credits and
// Debits don't both fit (a narrow screen, a large font or a very large
// amount), Debits moves below Credits instead of an amount breaking.

import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import type { SpendingSummary } from '../lib/budget';
import { formatPaise } from '../lib/money';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Tone = 'credit' | 'debit' | 'neutral';

export function SummaryCards({ totals }: { totals: SpendingSummary }) {
  const { colors } = useTheme();
  const toneColor = (tone: Tone) =>
    tone === 'credit'
      ? colors.credit
      : tone === 'debit'
        ? colors.debit
        : colors.text;
  const net = formatPaise(totals.netPaise);
  const netTone: Tone =
    totals.netPaise > 0 ? 'credit' : totals.netPaise < 0 ? 'debit' : 'neutral';

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View
        accessible
        accessibilityLabel={`Net this cycle, ${net}. Credits minus debits.`}
        style={styles.net}
      >
        <Text style={[styles.label, { color: colors.textMuted }]}>
          Net this cycle
        </Text>
        <Text style={[styles.netAmount, { color: toneColor(netTone) }]}>
          {net}
        </Text>
      </View>
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <View style={styles.columns}>
        <Figure
          label="Credits"
          hint="Excluding refunds"
          paise={totals.creditsPaise}
          color={toneColor(totals.creditsPaise > 0 ? 'credit' : 'neutral')}
        />
        <Figure
          label="Debits"
          hint="After refunds"
          paise={totals.debitsPaise}
          color={toneColor(totals.debitsPaise > 0 ? 'debit' : 'neutral')}
        />
      </View>
    </View>
  );
}

type FigureProps = {
  label: string;
  hint: string;
  paise: number;
  color: string;
};

function Figure({ label, hint, paise, color }: FigureProps) {
  const { colors } = useTheme();
  const amount = formatPaise(paise);
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${amount}, ${hint}`}
      style={styles.figure}
    >
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.amount, { color }]}>{amount}</Text>
      <Text style={[styles.hint, { color: colors.textMuted }]}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  net: {
    gap: spacing.xs,
  },
  netAmount: {
    ...typography.button,
    fontSize: 28,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
    rowGap: spacing.sm,
  },
  // Content width (flexBasis auto), growing to share the row; it never
  // shrinks below its content, so a column that doesn't fit wraps below.
  figure: {
    flexGrow: 1,
    flexShrink: 0,
    gap: 2,
  },
  label: {
    ...typography.body,
    fontSize: 14,
  },
  amount: {
    ...typography.button,
    fontSize: 18,
  },
  hint: {
    ...typography.body,
    fontSize: 13,
  },
});
