// Add person (docs/ARCHITECTURE.md, Sections 7.3, 9 and 10; owner
// decisions T5.1 D1, D3, D11): a name (1–40 characters) and an optional
// note. A name already in use only gets a warning: people are identified by
// their id, never by name. Save is in the header, so it stays visible above
// the keyboard; the header's back arrow cancels.

import { router, Stack } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrorText } from '../../src/components/TransactionForm';
import { useAddPerson } from '../../src/hooks/useLending';
import { useTheme } from '../../src/hooks/useTheme';
import { nameLength } from '../../src/lib/categories';
import {
  checkPersonName,
  hasSameName,
  PERSON_NAME_MAX,
  personNameErrorMessage,
} from '../../src/lib/people';
import { NOTE_HINT } from '../../src/lib/transactionForm';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

export default function AddPersonScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const add = useAddPerson();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  // An untouched form shows no errors.
  const [touched, setTouched] = useState(false);

  const nameError = checkPersonName(name);
  const canSave = nameError === null && !add.busy && !add.saved;
  const shownError = touched ? nameError : null;
  const length = nameLength(name);

  const save = () => {
    if (!canSave) {
      return;
    }
    const result = add.save({ name, note });
    if (result.ok) {
      router.back();
    } else if (result.error === 'invalid') {
      setTouched(true);
    } else if (result.error === 'unexpected') {
      // The form keeps its values, so saving can be tried again.
      Alert.alert(
        'Couldn’t save',
        'The person couldn’t be saved. Nothing was changed. Try again.',
      );
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Add person',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: !canSave, busy: add.busy }}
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
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: colors.text }]}>Name</Text>
            <Text
              style={[styles.hint, { color: colors.textMuted }]}
              accessibilityLabel={`${length} of ${PERSON_NAME_MAX} characters`}
            >
              {length}/{PERSON_NAME_MAX}
            </Text>
          </View>
          <TextInput
            accessibilityLabel="Name"
            value={name}
            onChangeText={(text) => {
              setName(text);
              setTouched(true);
            }}
            onBlur={() => setTouched(true)}
            autoCapitalize="words"
            autoFocus
            placeholder="Who is it?"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: shownError !== null ? colors.text : colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          />
          {shownError !== null ? (
            <ErrorText message={personNameErrorMessage(shownError)} />
          ) : hasSameName(add.people, name) ? (
            <Text
              style={[styles.hint, { color: colors.textMuted }]}
              accessibilityLiveRegion="polite"
            >
              You already have someone named {name.trim()}. You can still save:
              both are kept separately.
            </Text>
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>
            Note (optional)
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {NOTE_HINT}
          </Text>
          <TextInput
            accessibilityLabel="Note"
            accessibilityHint={NOTE_HINT}
            value={note}
            onChangeText={setNote}
            multiline
            autoCapitalize="sentences"
            placeholder="Add a note"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              styles.multiline,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          />
        </View>
      </ScrollView>
    </>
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
  input: {
    ...typography.body,
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  multiline: {
    minHeight: minTouchTarget * 2,
    textAlignVertical: 'top',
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
