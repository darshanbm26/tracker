import { Stack } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CycleButton } from '../src/components/CyclePreview';
import { useImport } from '../src/hooks/useImport';
import { useTheme } from '../src/hooks/useTheme';
import {
  errorLocation,
  MAX_SHOWN_ERRORS,
  rowErrorMessage,
} from '../src/lib/csvImport';
import { formatLocalDate, type LocalDate } from '../src/lib/dates';
import { EXPORT_COLUMNS } from '../src/lib/export';
import { formatPaise } from '../src/lib/money';
import { NOTE_HINT } from '../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

const LIMITS =
  'CSV files don’t keep refund links or times of day. Every credit is imported as ordinary income, and every row is saved at midday on its date. For a complete copy of your data, use Backup now and Restore instead.';

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export default function ImportScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const run = useImport();
  const { phase, preview } = run;
  const plan = preview?.plan ?? null;
  const dateText = (date: LocalDate) =>
    formatLocalDate(date, preview === null ? 0 : preview.now);
  const card = [
    styles.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];
  const optionEnabled = phase === 'idle' || phase === 'preview';

  const option = (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Decode Tracker’s protective apostrophes"
      accessibilityHint={
        phase === 'preview'
          ? 'Changes the option and rebuilds the preview'
          : undefined
      }
      accessibilityState={{
        checked: run.decodeGuard,
        disabled: !optionEnabled,
      }}
      disabled={!optionEnabled}
      onPress={() => run.setDecodeGuard(!run.decodeGuard)}
      style={({ pressed }) => [
        styles.option,
        card,
        { opacity: !optionEnabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      <View style={styles.optionText}>
        <Text style={[styles.title, { color: colors.text }]}>
          Decode Tracker’s protective apostrophes
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          Off: categories and notes are imported exactly as written. On: the
          apostrophe Tracker’s CSV export adds before text such as =, +, - or @
          is removed. Use it only for files exported from Tracker; it also
          removes such an apostrophe typed by hand.
        </Text>
      </View>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Switch
          value={run.decodeGuard}
          disabled={!optionEnabled}
          trackColor={{ false: colors.border, true: colors.accent }}
        />
      </View>
    </Pressable>
  );

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      <Stack.Screen options={{ title: 'Import from template' }} />

      {phase === 'idle' || phase === 'picking' || phase === 'reading' ? (
        <>
          <Text style={[styles.body, { color: colors.text }]}>
            Import transactions from a CSV file in Tracker’s template format.
            Its first line must be exactly:
          </Text>
          <Text
            style={[styles.code, { color: colors.text }]}
            accessibilityLabel={`Columns: ${EXPORT_COLUMNS.join(', ')}`}
          >
            {EXPORT_COLUMNS.join(',')}
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            Dates are YYYY-MM-DD, type is credit or debit, amounts use a dot for
            paise (like 75.36), and payment mode is upi, cash, card, bank or
            other. Categories that don’t exist yet are created. The file must be
            UTF-8 and at most 4 MB, with at most 10,000 rows. You’ll see a
            preview before anything is saved; the file itself is never changed.
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {LIMITS}
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {`Notes are imported as written. ${NOTE_HINT}`}
          </Text>
          {option}
          <CycleButton
            label={phase === 'idle' ? 'Choose CSV file' : 'Reading…'}
            primary
            disabled={phase !== 'idle'}
            onPress={() => {
              void run.choose();
            }}
          />
        </>
      ) : null}

      {(phase === 'preview' || phase === 'importing') && plan !== null ? (
        <>
          <View style={card}>
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: colors.text }]}
            >
              Preview: nothing is saved yet
            </Text>
            <Text style={[styles.body, { color: colors.text }]}>
              {plan.errors.length === 0
                ? plural(plan.totals.count, 'transaction', 'transactions')
                : `${plural(plan.recordCount, 'row', 'rows')} read, ${plan.totals.count} without errors`}
            </Text>
            {plan.blankRecords > 0 ? (
              <Text style={[styles.body, { color: colors.textMuted }]}>
                {`${plural(plan.blankRecords, 'blank row', 'blank rows')} skipped`}
              </Text>
            ) : null}
            <Text style={[styles.body, { color: colors.text }]}>
              {`Credits: ${plan.totals.creditCount} · ${formatPaise(plan.totals.creditsPaise)}`}
            </Text>
            <Text style={[styles.body, { color: colors.text }]}>
              {`Debits: ${plan.totals.debitCount} · ${formatPaise(plan.totals.debitsPaise)}`}
            </Text>
            <Text style={[styles.body, { color: colors.text }]}>
              {`Net: ${formatPaise(plan.totals.netPaise)}`}
            </Text>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {plan.errors.length === 0
                ? 'Totals are for this file only, not your existing data.'
                : 'Totals are for the rows of this file without errors only, not your existing data.'}
            </Text>
            {plan.firstDate !== null && plan.lastDate !== null ? (
              <Text style={[styles.body, { color: colors.text }]}>
                {`Dates: ${dateText(plan.firstDate)} – ${dateText(plan.lastDate)}`}
              </Text>
            ) : null}
          </View>

          {plan.newCategories.length > 0 ? (
            <View style={card}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: colors.text }]}
              >
                {`New categories (${plan.newCategories.length})`}
              </Text>
              {plan.newCategories.map((category, index) => (
                <Text
                  key={`${category.type}:${index}`}
                  style={[styles.body, { color: colors.text }]}
                >
                  {`${category.name} · ${category.type}`}
                </Text>
              ))}
            </View>
          ) : null}

          {plan.archivedCategories.length > 0 ? (
            <View style={card}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: colors.text }]}
              >
                {`Archived categories used (${plan.archivedCategories.length})`}
              </Text>
              <Text style={[styles.body, { color: colors.textMuted }]}>
                These stay archived; the rows are added to them.
              </Text>
              {plan.archivedCategories.map((category) => (
                <Text
                  key={category.id}
                  style={[styles.body, { color: colors.text }]}
                >
                  {`${category.name} · ${category.type}`}
                </Text>
              ))}
            </View>
          ) : null}

          {plan.possibleDuplicates > 0 || plan.repeatedInFile > 0 ? (
            <View style={card}>
              {plan.possibleDuplicates > 0 ? (
                <Text style={[styles.body, { color: colors.text }]}>
                  {`${plural(plan.possibleDuplicates, 'row looks', 'rows look')} like transactions already in Tracker (same date, type, amount, category, payment mode and note). Importing adds them again.`}
                </Text>
              ) : null}
              {plan.repeatedInFile > 0 ? (
                <Text style={[styles.body, { color: colors.text }]}>
                  {`${plural(plan.repeatedInFile, 'row is', 'rows are')} identical to an earlier row in this file. They’re kept: each one is imported.`}
                </Text>
              ) : null}
            </View>
          ) : null}

          {plan.errors.length > 0 ? (
            <View style={card}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: colors.text }]}
              >
                {`Errors (${plan.errors.length})`}
              </Text>
              {plan.errors.slice(0, MAX_SHOWN_ERRORS).map((error, index) => (
                <Text
                  key={`${error.line}:${error.column ?? ''}:${index}`}
                  style={[styles.body, { color: colors.text }]}
                >
                  {`${errorLocation(error)}: ${rowErrorMessage(error.reason)}`}
                </Text>
              ))}
              {plan.errors.length > MAX_SHOWN_ERRORS ? (
                <Text style={[styles.body, { color: colors.textMuted }]}>
                  {`and ${plan.errors.length - MAX_SHOWN_ERRORS} more`}
                </Text>
              ) : null}
            </View>
          ) : null}

          {option}

          <View style={card}>
            {plan.errors.length > 0 ? (
              <>
                <Text style={[styles.body, { color: colors.text }]}>
                  Nothing can be imported until every row is valid. Fix the
                  file, then choose it again.
                </Text>
                <CycleButton label="Choose another file" onPress={run.cancel} />
              </>
            ) : (
              <>
                <Text
                  accessibilityRole="header"
                  style={[styles.title, { color: colors.text }]}
                >
                  {`Import ${plural(plan.totals.count, 'transaction', 'transactions')}?`}
                </Text>
                <Text style={[styles.body, { color: colors.text }]}>
                  {LIMITS}
                </Text>
                {plan.possibleDuplicates > 0 ? (
                  <Text style={[styles.body, { color: colors.text }]}>
                    {`This adds ${plural(plan.possibleDuplicates, 'possible duplicate', 'possible duplicates')} again.`}
                  </Text>
                ) : null}
                <CycleButton
                  label={phase === 'importing' ? 'Importing…' : 'Import'}
                  primary
                  disabled={phase !== 'preview'}
                  accessibilityHint={`Adds ${plural(plan.totals.count, 'transaction', 'transactions')} and ${plural(plan.newCategories.length, 'new category', 'new categories')}`}
                  onPress={run.confirm}
                />
                <CycleButton
                  label="Cancel"
                  disabled={phase !== 'preview'}
                  onPress={run.cancel}
                />
              </>
            )}
          </View>
        </>
      ) : null}

      {phase === 'done' && run.result !== null ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.title, { color: colors.text }]}
          >
            Import complete
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            {`Imported ${plural(run.result.transactions, 'transaction', 'transactions')} and created ${plural(run.result.categories, 'category', 'categories')}.`}
          </Text>
          <CycleButton label="Go to Home" primary onPress={run.goHome} />
        </>
      ) : null}

      {run.message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {run.message}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: spacing.md,
  },
  body: {
    ...typography.body,
  },
  title: {
    ...typography.button,
  },
  code: {
    ...typography.body,
    fontFamily: 'monospace',
  },
  card: {
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
  },
  optionText: {
    flex: 1,
    gap: spacing.xs,
  },
});
