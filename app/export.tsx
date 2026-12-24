// Export (docs/ARCHITECTURE.md, Sections 9, 10 and 11; task T8.1): CSV or
// Excel (.xlsx) for the current salary cycle, a chosen cycle, a date range
// or everything, shared through the Android share sheet after a privacy
// warning. Opened from Settings. Behind the app lock like every screen.

import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { CycleNavigator } from '../src/components/CycleNavigator';
import { CycleButton } from '../src/components/CyclePreview';
import { Chip, ErrorText } from '../src/components/TransactionForm';
import {
  EXPORT_WARNING,
  useExport,
  type PeriodKind,
} from '../src/hooks/useExport';
import { useTheme } from '../src/hooks/useTheme';
import {
  EARLIEST_DATE,
  formatLocalDate,
  fromPickerDate,
  toPickerDate,
  type LocalDate,
} from '../src/lib/dates';
import type { ExportFormat } from '../src/lib/export';
import { cycleTitle } from '../src/lib/home';
import { spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: 'csv', label: 'CSV' },
  { value: 'xlsx', label: 'Excel (.xlsx)' },
];

const PERIODS: { value: PeriodKind; label: string }[] = [
  { value: 'current', label: 'Current cycle' },
  { value: 'cycle', label: 'A cycle' },
  { value: 'range', label: 'Date range' },
  { value: 'everything', label: 'Everything' },
];

export default function ExportScreen() {
  const { colors } = useTheme();
  const exp = useExport();
  const busy = exp.phase === 'preparing' || exp.phase === 'sharing';
  const locked = exp.phase !== 'idle';

  const header = <Stack.Screen options={{ title: 'Export' }} />;

  if (exp.status === 'error') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        <Text style={[styles.body, { color: colors.text }]}>
          Couldn’t load your transactions.
        </Text>
        <CycleButton label="Try again" primary onPress={exp.retry} />
      </View>
    );
  }

  const pick = (which: 'from' | 'to') => {
    const range = exp.range;
    if (range === null || locked) {
      return;
    }
    DateTimePickerAndroid.open({
      value: toPickerDate(range[which]),
      mode: 'date',
      minimumDate: toPickerDate(EARLIEST_DATE),
      onValueChange: (_event, picked) => {
        const date: LocalDate = fromPickerDate(picked);
        exp.setRange(
          which === 'from' ? { ...range, from: date } : { ...range, to: date },
        );
      },
    });
  };

  const formatLabel =
    FORMATS.find((item) => item.value === exp.format)?.label ?? '';
  const { selected } = exp;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      {header}
      <Section title="Format">
        <View style={styles.chips}>
          {FORMATS.map((item) => (
            <Chip
              key={item.value}
              label={item.label}
              selected={exp.format === item.value}
              onPress={() => exp.setFormat(item.value)}
            />
          ))}
        </View>
      </Section>

      <Section title="Period">
        <View style={styles.chips}>
          {PERIODS.map((item) => (
            <Chip
              key={item.value}
              label={item.label}
              selected={exp.kind === item.value}
              onPress={() => exp.setKind(item.value)}
            />
          ))}
        </View>
        {exp.kind === 'cycle' && selected !== null ? (
          <CycleNavigator
            title={cycleTitle(selected.cycle, exp.now)}
            period={selected.period}
            canGoBack={selected.previous !== null && !locked}
            canGoForward={selected.next !== null && !locked}
            onPrevious={() => {
              if (selected.previous !== null) {
                exp.setSelection(selected.previous);
              }
            }}
            onNext={() => {
              if (selected.next !== null) {
                exp.setSelection(selected.next);
              }
            }}
            onCurrent={() => exp.setSelection('current')}
          />
        ) : null}
        {exp.kind === 'range' && exp.range !== null ? (
          <View style={styles.chips}>
            <Chip
              icon="calendar-outline"
              label={`From: ${formatLocalDate(exp.range.from, exp.now)}`}
              selected
              accessibilityHint="Opens a calendar to choose the first day"
              onPress={() => pick('from')}
            />
            <Chip
              icon="calendar-outline"
              label={`To: ${formatLocalDate(exp.range.to, exp.now)}`}
              selected
              accessibilityHint="Opens a calendar to choose the last day"
              onPress={() => pick('to')}
            />
          </View>
        ) : null}
        {exp.invalidRange ? (
          <ErrorText message="The first day is after the last day. Choose the dates again." />
        ) : null}
      </Section>

      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
        accessibilityLiveRegion="polite"
      >
        <Detail label="Period" value={exp.periodLabel ?? '—'} />
        <Detail label="Format" value={formatLabel} />
        <Detail label="Transactions" value={String(exp.count)} />
        {exp.periodLabel !== null && exp.count === 0 ? (
          <Text style={[styles.body, { color: colors.textMuted }]}>
            No transactions in this period. Choose another period to export.
          </Text>
        ) : null}
      </View>

      <Text style={[styles.body, { color: colors.textMuted }]}>
        Exports are reports, not full backups: refund links and the time of day
        aren’t included, so they can’t restore your data exactly. Lending isn’t
        included.
      </Text>

      {exp.message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {exp.message}
        </Text>
      ) : null}

      {exp.phase === 'confirm' && exp.confirmed !== null ? (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: colors.text }]}
          >
            Before you share
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            {EXPORT_WARNING}
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {`${exp.confirmed.label} · ${exp.confirmed.count} ${exp.confirmed.count === 1 ? 'transaction' : 'transactions'}`}
          </Text>
          <CycleButton
            label="Share file"
            primary
            onPress={() => {
              void exp.share();
            }}
          />
          <CycleButton label="Cancel" onPress={exp.cancel} />
        </View>
      ) : (
        <CycleButton
          label={
            exp.phase === 'preparing'
              ? 'Preparing file…'
              : exp.phase === 'sharing'
                ? 'Share sheet open'
                : 'Export'
          }
          primary
          disabled={!exp.canExport || busy}
          accessibilityHint="Shows a privacy warning before anything is shared"
          onPress={exp.requestExport}
        />
      )}
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: colors.text }]}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.detail}>
      <Text style={[styles.body, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.body, styles.detailValue, { color: colors.text }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: spacing.lg,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  section: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: {
    ...typography.button,
  },
  body: {
    ...typography.body,
  },
  detail: {
    gap: spacing.xs,
  },
  detailValue: {
    flexShrink: 1,
  },
});
