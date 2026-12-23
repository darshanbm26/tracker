import Ionicons from '@expo/vector-icons/Ionicons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, Stack } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../hooks/useTheme';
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
} from '../lib/dates';
import {
  amountErrorMessage,
  categoryAfterTypeChange,
  categoryErrorMessage,
  checkAmount,
  compatibleCategories,
  dateErrorMessage,
  NOTE_HINT,
  NOTE_MAX_LENGTH,
  noteErrorMessage,
  noteLength,
  PAYMENT_MODES,
  validateTransactionForm,
  type FormCategory,
  type FormContext,
  type FormErrors,
  type PaymentMode,
  type TransactionFormValues,
  type TransactionType,
} from '../lib/transactionForm';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { AmountInput } from './AmountInput';
import { CategoryIcon } from './CategoryIcon';
import { CategoryPicker } from './CategoryPicker';

export type FormCategoryOption = FormCategory & { color: string; icon: string };

export type FormSubmitResult =
  | { ok: true }
  // Errors to show inline, or a message for the whole form; neither when
  // the save was ignored (for example, already running).
  | { ok: false; errors?: FormErrors; notice?: string };

type TransactionFormProps = {
  // Header title; the route's own title when omitted.
  title?: string;
  // All live categories, archived ones included.
  categories: readonly FormCategoryOption[];
  initial: TransactionFormValues;
  // Edit and refund rules (see src/lib/transactionForm.ts).
  context?: FormContext;
  // The type can't be changed; `typeLockedHint` explains why.
  typeLockedHint?: string;
  // Shown under the category picker.
  categoryHint?: string;
  // Save stays disabled until a value differs from `initial`.
  requireChange?: boolean;
  busy: boolean;
  // A save or delete succeeded and the screen is closing.
  done: boolean;
  refreshFailed: boolean;
  onSave: (values: TransactionFormValues) => FormSubmitResult;
  // Extra actions under the form (Delete, Add refund).
  children?: ReactNode;
};

const TYPES: { value: TransactionType; label: string }[] = [
  { value: 'credit', label: 'Credit' },
  { value: 'debit', label: 'Debit' },
];

function sameValues(a: TransactionFormValues, b: TransactionFormValues) {
  return (
    a.type === b.type &&
    a.amountText === b.amountText &&
    a.categoryId === b.categoryId &&
    compareLocalDates(a.date, b.date) === 0 &&
    a.paymentMode === b.paymentMode &&
    a.note === b.note
  );
}

// The Add form (Section 9), shared by Add, Edit transaction and Add
// refund. Save is in the header so it stays visible above the keyboard.
export function TransactionForm({
  title,
  categories,
  initial,
  context = {},
  typeLockedHint,
  categoryHint,
  requireChange = false,
  busy,
  done,
  refreshFailed,
  onSave,
  children,
}: TransactionFormProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const refund = context.refund;
  const keepId = context.existing?.categoryId;

  const [type, setType] = useState<TransactionType>(initial.type);
  const [amountText, setAmountText] = useState(initial.amountText);
  // Set once the amount has been edited or left, so an untouched form shows
  // no errors.
  const [amountTouched, setAmountTouched] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(
    initial.categoryId,
  );
  const [date, setDate] = useState<LocalDate>(initial.date);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(
    initial.paymentMode,
  );
  const [note, setNote] = useState(initial.note);
  // Errors reported by a save attempt; cleared by any change.
  const [saveErrors, setSaveErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<string | undefined>(undefined);

  // The clock for display and live checks, refreshed by every change; the
  // save checks the form again against the current clock.
  const [now, setNow] = useState(() => Date.now());
  const today = localDateOf(now);
  const yesterday = addDays(today, -1);
  const values = { type, amountText, categoryId, date, paymentMode, note };
  const check = validateTransactionForm(values, categories, now, context);
  const errors = check.ok ? {} : check.errors;
  const amountValid = checkAmount(amountText).ok;
  const choices = compatibleCategories(categories, type, keepId).map((c) =>
    c.isArchived ? { ...c, name: `${c.name} (archived)` } : c,
  );
  const unchanged = requireChange && sameValues(values, initial);
  const canSave = check.ok && !busy && !done && !unchanged;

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
    setCategoryId(
      categoryAfterTypeChange(categoryId, next, categories, keepId),
    );
  };

  const openCalendar = () => {
    const time = changed();
    DateTimePickerAndroid.open({
      value: toPickerDate(date),
      mode: 'date',
      minimumDate: toPickerDate(refund?.originalDate ?? EARLIEST_DATE),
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
    const result = onSave(values);
    if (!result.ok) {
      if (result.errors !== undefined) {
        setAmountTouched(true);
        setSaveErrors(result.errors);
      }
      if (result.notice !== undefined) {
        setNotice(result.notice);
      }
    }
  };

  const length = noteLength(note);
  const isCustomDate =
    compareLocalDates(date, today) !== 0 &&
    compareLocalDates(date, yesterday) !== 0;
  const lockedCategory =
    refund === undefined
      ? undefined
      : categories.find((c) => c.id === refund.categoryId);

  return (
    <>
      <Stack.Screen
        options={{
          ...(title === undefined ? {} : { title }),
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
        {refreshFailed ? (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {refund === undefined && context.existing === undefined
              ? 'Categories couldn’t be refreshed. They’ll be checked again when you save.'
              : 'The latest data couldn’t be loaded. It’ll be checked again when you save.'}
          </Text>
        ) : null}

        {refund === undefined ? (
          <View style={styles.field}>
            <View
              accessibilityRole="radiogroup"
              style={[styles.segments, { opacity: typeLockedHint ? 0.6 : 1 }]}
            >
              {TYPES.map((option) => {
                const selected = option.value === type;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{
                      checked: selected,
                      disabled: typeLockedHint !== undefined,
                    }}
                    accessibilityLabel={option.label}
                    disabled={typeLockedHint !== undefined}
                    onPress={() => chooseType(option.value)}
                    style={[
                      styles.segment,
                      {
                        borderColor: selected ? colors.accent : colors.border,
                        backgroundColor: selected
                          ? colors.accent
                          : colors.surface,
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
            {typeLockedHint !== undefined ? (
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                {typeLockedHint}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>
            {refund === undefined ? 'Amount' : 'Refund amount'}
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
            <ErrorText message={amountErrorMessage(amountError, context)} />
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Category</Text>
          {refund === undefined ? (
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
          ) : (
            <View style={styles.lockedCategory}>
              {lockedCategory !== undefined ? (
                <CategoryIcon
                  icon={lockedCategory.icon}
                  color={lockedCategory.color}
                  size={28}
                />
              ) : null}
              <Text style={[styles.hint, { color: colors.text }]}>
                {lockedCategory?.name ?? 'The expense’s category'}
                {lockedCategory?.isArchived ? ' (archived)' : ''}
              </Text>
            </View>
          )}
          {refund !== undefined ? (
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              A refund uses its expense’s category and reduces that category’s
              spending.
            </Text>
          ) : null}
          {categoryHint !== undefined ? (
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              {categoryHint}
            </Text>
          ) : null}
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

        {children}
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

export function Chip({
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

export function ErrorText({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle-outline" size={18} color={colors.text} />
      <Text style={[styles.errorText, { color: colors.text }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  lockedCategory: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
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
  buttonLabel: {
    ...typography.button,
  },
});
