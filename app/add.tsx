import Ionicons from '@expo/vector-icons/Ionicons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountInput } from '../src/components/AmountInput';
import { CategoryPicker } from '../src/components/CategoryPicker';
import { useQuickAdd } from '../src/hooks/useQuickAdd';
import { useTheme } from '../src/hooks/useTheme';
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
} from '../src/lib/dates';
import {
  amountErrorMessage,
  categoryAfterTypeChange,
  categoryErrorMessage,
  checkAmount,
  compatibleCategories,
  dateErrorMessage,
  DEFAULT_PAYMENT_MODE,
  NOTE_HINT,
  NOTE_MAX_LENGTH,
  noteErrorMessage,
  noteLength,
  PAYMENT_MODES,
  validateTransactionForm,
  type FormErrors,
  type PaymentMode,
  type TransactionType,
} from '../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

const TYPES: { value: TransactionType; label: string }[] = [
  { value: 'credit', label: 'Credit' },
  { value: 'debit', label: 'Debit' },
];

// Section 9: the Add modal. Opened from the Add button on Home and
// Transactions; closes after a successful save.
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
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { categories, busy, saved } = quickAdd;

  const [type, setType] = useState<TransactionType>(quickAdd.initialType);
  const [amountText, setAmountText] = useState('');
  // Set once the amount has been edited or left, so an untouched form shows
  // no errors.
  const [amountTouched, setAmountTouched] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState<LocalDate>(() => localDateOf(Date.now()));
  const [paymentMode, setPaymentMode] =
    useState<PaymentMode>(DEFAULT_PAYMENT_MODE);
  const [note, setNote] = useState('');
  // Errors reported by a save attempt; cleared by any change.
  const [saveErrors, setSaveErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<string | undefined>(undefined);

  // The clock for display and live checks, refreshed by every change; the
  // save checks the form again against the current clock.
  const [now, setNow] = useState(() => Date.now());
  const today = localDateOf(now);
  const yesterday = addDays(today, -1);
  const values = { type, amountText, categoryId, date, paymentMode, note };
  const check = validateTransactionForm(values, categories, now);
  const errors = check.ok ? {} : check.errors;
  const amountValid = checkAmount(amountText).ok;
  const choices = compatibleCategories(categories, type);
  const canSave = check.ok && !busy && !saved;

  const amountError = amountTouched
    ? (errors.amount ?? saveErrors.amount)
    : undefined;
  // "Choose a category" waits until a valid amount has been entered; other
  // category problems (archived, deleted) always show.
  const categoryError =
    errors.category === 'missing' && !(amountTouched && amountValid)
      ? undefined
      : (errors.category ?? saveErrors.category);
  const dateError = errors.date ?? saveErrors.date;
  const noteError = errors.note ?? saveErrors.note;

  // Called by every change: refreshes the clock and clears save messages.
  const changed = useCallback((): number => {
    const time = Date.now();
    setNow(time);
    setSaveErrors({});
    setNotice(undefined);
    return time;
  }, []);

  const chooseType = (next: TransactionType) => {
    changed();
    setType(next);
    setCategoryId(categoryAfterTypeChange(categoryId, next, categories));
  };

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
    } else if (result.error === 'invalid') {
      setAmountTouched(true);
      setSaveErrors(result.errors);
    } else if (result.error === 'unexpected') {
      setNotice('The transaction couldn’t be saved. Nothing was saved.');
    }
  };

  const length = noteLength(note);
  const isCustomDate =
    compareLocalDates(date, today) !== 0 &&
    compareLocalDates(date, yesterday) !== 0;

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: !canSave, busy }}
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
        {quickAdd.refreshFailed ? (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Categories couldn’t be refreshed. They’ll be checked again when you
            save.
          </Text>
        ) : null}

        <View accessibilityRole="radiogroup" style={styles.segments}>
          {TYPES.map((option) => {
            const selected = option.value === type;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={option.label}
                onPress={() => chooseType(option.value)}
                style={[
                  styles.segment,
                  {
                    borderColor: selected ? colors.accent : colors.border,
                    backgroundColor: selected ? colors.accent : colors.surface,
                  },
                ]}
              >
                {selected ? (
                  <Ionicons
                    name="checkmark"
                    size={18}
                    color={colors.onAccent}
                  />
                ) : null}
                <Text
                  style={[
                    styles.buttonLabel,
                    { color: selected ? colors.onAccent : colors.text },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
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
            <ErrorText message={amountErrorMessage(amountError)} />
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Category</Text>
          <CategoryPicker
            categories={choices}
            selectedId={categoryId}
            onSelect={(id) => {
              changed();
              setCategoryId(id);
            }}
            emptyMessage={`There are no ${type} categories to choose from.`}
            onManage={() => router.push('/categories')}
          />
          {categoryError !== undefined ? (
            <ErrorText message={categoryErrorMessage(categoryError, type)} />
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
          <Text style={[styles.label, { color: colors.text }]}>
            Payment mode
          </Text>
          <View accessibilityRole="radiogroup" style={styles.chips}>
            {PAYMENT_MODES.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={option.value === paymentMode}
                onPress={() => {
                  changed();
                  setPaymentMode(option.value);
                }}
              />
            ))}
          </View>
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
      </ScrollView>
    </>
  );
}

type ChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: 'calendar-outline';
  accessibilityHint?: string;
};

function Chip({
  label,
  selected,
  onPress,
  icon,
  accessibilityHint,
}: ChipProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={icon === undefined ? 'radio' : 'button'}
      accessibilityState={
        icon === undefined ? { checked: selected } : { selected }
      }
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: selected ? colors.accent : colors.border,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          backgroundColor: colors.surface,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon !== undefined ? (
        <Ionicons name={icon} size={18} color={colors.text} />
      ) : null}
      <Text style={[styles.chipLabel, { color: colors.text }]}>{label}</Text>
      {selected ? (
        <Ionicons name="checkmark" size={18} color={colors.accent} />
      ) : null}
    </Pressable>
  );
}

function ErrorText({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle-outline" size={18} color={colors.text} />
      <Text style={[styles.errorText, { color: colors.text }]}>{message}</Text>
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
  centerText: {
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
  segments: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    borderRadius: minTouchTarget / 2,
    paddingHorizontal: spacing.md,
  },
  chipLabel: {
    ...typography.body,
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
  error: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  errorText: {
    ...typography.body,
    flex: 1,
  },
  headerSave: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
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
