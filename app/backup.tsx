import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CycleButton } from '../src/components/CyclePreview';
import { ErrorText } from '../src/components/TransactionForm';
import { RECORD_FAILED, useBackup } from '../src/hooks/useBackup';
import { useTheme } from '../src/hooks/useTheme';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

export default function BackupScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const backup = useBackup();
  const busy = backup.phase !== 'idle';

  const status =
    backup.phase === 'deriving'
      ? `Protecting with your passphrase… ${backup.percent}%`
      : backup.phase === 'encrypting'
        ? 'Encrypting…'
        : backup.phase === 'writing'
          ? 'Creating the file…'
          : backup.phase === 'sharing'
            ? 'Share sheet open'
            : null;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: 'Backup now' }} />
      <Text style={[styles.body, { color: colors.text }]}>
        Tracker saves all your data in one encrypted file that you can keep in
        Google Drive or another safe place, and restore later.
      </Text>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Ionicons name="warning-outline" size={22} color={colors.text} />
        <Text style={[styles.body, styles.flex, { color: colors.text }]}>
          If you forget this passphrase, the backup can’t be opened. Tracker
          can’t recover it. Use a long passphrase you don’t use anywhere else.
        </Text>
      </View>

      <PassphraseField
        label="Passphrase"
        value={backup.passphrase}
        onChange={backup.setPassphrase}
        editable={!busy}
      />
      {backup.passphraseMessage !== null ? (
        <ErrorText message={backup.passphraseMessage} />
      ) : (
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          At least 12 characters.
        </Text>
      )}
      <PassphraseField
        label="Confirm passphrase"
        value={backup.confirmation}
        onChange={backup.setConfirmation}
        editable={!busy}
      />
      {backup.mismatch ? (
        <ErrorText message="The passphrases don’t match." />
      ) : null}

      {status !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {status}
        </Text>
      ) : null}
      {backup.message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {backup.message}
        </Text>
      ) : null}
      {backup.recordFailed ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {RECORD_FAILED}
        </Text>
      ) : null}

      <CycleButton
        label={busy ? 'Backing up…' : 'Create backup'}
        primary
        disabled={!backup.canCreate}
        accessibilityHint="Creates an encrypted backup file and opens the share sheet"
        onPress={() => {
          void backup.create();
        }}
      />
    </ScrollView>
  );
}

function PassphraseField({
  label,
  value,
  onChange,
  editable,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
}) {
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          editable={editable}
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          textContentType="none"
          spellCheck={false}
          style={[
            styles.input,
            { color: colors.text, borderColor: colors.border },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? `Hide ${label}` : `Show ${label}`}
          onPress={() => setShown((current) => !current)}
          style={({ pressed }) => [
            styles.toggle,
            { opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Ionicons
            name={shown ? 'eye-off-outline' : 'eye-outline'}
            size={22}
            color={colors.text}
          />
        </Pressable>
      </View>
    </View>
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
  hint: {
    ...typography.body,
  },
  flex: {
    flex: 1,
  },
  card: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    ...typography.body,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  input: {
    ...typography.body,
    flex: 1,
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  toggle: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
