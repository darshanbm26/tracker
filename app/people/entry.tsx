// Add a lending entry (docs/ARCHITECTURE.md, Sections 7.4, 8.4, 9 and 10;
// owner decisions T5.1 D1, D4, D5, D7, D9): for the person in `personId`,
// a direction (no default), an amount with no business maximum, a date
// (today by default, up to tomorrow), an optional note, and a preview of
// the resulting balance (projected when the date is after now). Save is in
// the header, so it stays visible above the keyboard; the header's back
// arrow cancels. No ordinary transaction is created.

import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '../../src/components/AmountInput';
import { CycleButton } from '../../src/components/CyclePreview';
import { DirectionPicker } from '../../src/components/DirectionPicker';
import { Chip, ErrorText } from '../../src/components/TransactionForm';
import { usePersonLedger } from '../../src/hooks/usePersonLedger';
import { useTheme } from '../../src/hooks/useTheme';
import {
  addDays,
  compareLocalDates,
  EARLIEST_DATE,
  formatLocalDate,
  fromPickerDate,
  latestAllowedDate,
  localDateOf,
  toPickerDate,
  type LocalDate,
} from '../../src/lib/dates';
import {
  balanceAmount,
  balanceHeadline,
  entryAmountErrorMessage,
  previewBalance,
  previewText,
  routeId,
  validateEntryForm,
  type EntryFormErrors,
  type LendingDirection,
} from '../../src/lib/people';
import {
  dateErrorMessage,
  NOTE_HINT,
  NOTE_MAX_LENGTH,
  noteErrorMessage,
  noteLength,
} from '../../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

export default function AddEntryScreen() {
  const { colors } = useTheme();
  const { personId } = useLocalSearchParams<{ personId: string }>();
  const ledger = usePersonLedger(routeId(personId));
  const { view } = ledger;

  if (ledger.status !== 'ready' || view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: 'Add entry' }} />
        {ledger.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : ledger.status === 'missing' ? (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              This person no longer exists.
            </Text>
            <CycleButton label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              This person couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={ledger.reload} />
          </>
        )}
      </View>
    );
  }

  return <EntryForm ledger={ledger} view={view} />;
}

type Ledger = ReturnType<typeof usePersonLedger>;

function EntryForm({
  ledger,
  view,
}: {
  ledger: Ledger;
  view: NonNullable<Ledger['view']>;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { person, balancePaise } = view.summary;

  const [direction, setDirection] = useState<LendingDirection | null>(null);
  const [amountText, setAmountText] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [date, setDate] = useState<LocalDate>(() => localDateOf(Date.now()));
  const [note, setNote] = useState('');
  // Errors reported by a save attempt; cleared by any change.
  const [saveErrors, setSaveErrors] = useState<EntryFormErrors>({});
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // The clock for live checks, refreshed by every change; the save checks
  // again against fresh data and the current clock.
  const [now, setNow] = useState(() => Date.now());

  const values = { direction, amountText, date, note };
  const check = validateEntryForm(values, ledger.allEntries, now);
  const errors = check.ok ? {} : check.errors;
  const canSave = check.ok && !ledger.busy && !ledger.saved;

  const amountError = amountTouched
    ? (errors.amount ?? saveErrors.amount)
    : undefined;
  // "Choose what happened" waits until a valid amount has been entered.
  const directionError =
    (amountTouched && errors.amount === undefined
      ? errors.direction
      : undefined) ?? saveErrors.direction;
  const dateError = errors.date ?? saveErrors.date;
  const noteError = errors.note ?? saveErrors.note;

  const today = localDateOf(now);
  const yesterday = addDays(today, -1);
  const isCustomDate =
    compareLocalDates(date, today) !== 0 &&
    compareLocalDates(date, yesterday) !== 0;

  let preview: string | null = null;
  if (check.ok) {
    try {
      preview = previewText(
        person.name,
        previewBalance(view.entries, check.input, now),
        formatLocalDate(date, now),
      );
    } catch {
      preview = null;
    }
  }

  const changed = useCallback((): number => {
    const time = Date.now();
    setNow(time);
    setSaveErrors({});
    setNotice(undefined);
    return time;
  }, []);

  const openCalendar = () => {
    const time = changed();
    DateTimePickerAndroid.open({
      value: toPickerDate(date),
      mode: 'date',
      minimumDate: toPickerDate(EARLIEST_DATE),
      maximumDate: toPickerDate(latestAllowedDate(time)),
      onValueChange: (_event, picked) => setDate(fromPickerDate(picked)),
      onError: () => setNotice('The calendar couldn’t be opened.'),
    });
  };

  const save = () => {
    if (!canSave) {
      return;
    }
    changed();
    const result = ledger.save(values);
    if (result.ok) {
      router.back();
    } else if (result.error === 'invalid') {
      setAmountTouched(true);
      setSaveErrors(result.errors);
    } else if (result.error === 'missing') {
      setNotice('This person no longer exists. Nothing was saved.');
    } else if (result.error === 'unexpected') {
      setNotice('The entry couldn’t be saved. Nothing was changed. Try again.');
    }
  };

  const length = noteLength(note);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Add entry',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: !canSave, busy: ledger.busy }}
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
        {ledger.refreshFailed ? (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            The latest data couldn’t be loaded. It’ll be checked again when you
            save.
          </Text>
        ) : null}

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>
            With {person.name}
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Now:{' '}
            {balancePaise === 0
              ? balanceHeadline(person.name, 0)
              : `${balanceHeadline(person.name, balancePaise)} ${balanceAmount(balancePaise)}`}
          </Text>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>
            What happened?
          </Text>
          <DirectionPicker
            value={direction}
            name={person.name}
            onChange={(next) => {
              changed();
              setDirection(next);
            }}
          />
          {directionError !== undefined ? (
            <ErrorText message="Choose what happened." />
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Amount</Text>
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
            <ErrorText message={entryAmountErrorMessage(amountError)} />
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Date</Text>
          <View accessibilityRole="radiogroup" style={styles.chips}>
            <Chip
              label="Yesterday"
              selected={compareLocalDates(date, yesterday) === 0}
              onPress={() => {
                changed();
                setDate(yesterday);
              }}
            />
            <Chip
              label="Today"
              selected={compareLocalDates(date, today) === 0}
              onPress={() => {
                changed();
                setDate(today);
              }}
            />
            <Chip
              label={isCustomDate ? formatLocalDate(date, now) : 'Pick a date'}
              icon="calendar-outline"
              selected={isCustomDate}
              accessibilityHint="Opens a calendar"
              onPress={openCalendar}
            />
          </View>
          {dateError !== undefined ? (
            <ErrorText message={dateErrorMessage(dateError)} />
          ) : null}
        </View>

        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: colors.text }]}>
              Note (optional)
            </Text>
            <Text
              style={[styles.hint, { color: colors.textMuted }]}
              accessibilityLabel={`${length} of ${NOTE_MAX_LENGTH} characters`}
            >
              {length}/{NOTE_MAX_LENGTH}
            </Text>
          </View>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {NOTE_HINT}
          </Text>
          <TextInput
            accessibilityLabel="Note"
            accessibilityHint={NOTE_HINT}
            value={note}
            onChangeText={(text) => {
              changed();
              setNote(text);
            }}
            multiline
            autoCapitalize="sentences"
            placeholder="Add a note"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          />
          {noteError !== undefined ? (
            <ErrorText message={noteErrorMessage(noteError)} />
          ) : null}
        </View>

        {preview !== null ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.preview,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.hint, { color: colors.text }]}>{preview}</Text>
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
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    ...typography.button,
  },
  hint: {
    ...typography.body,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  input: {
    ...typography.body,
    minHeight: minTouchTarget * 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    textAlignVertical: 'top',
  },
  preview: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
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
