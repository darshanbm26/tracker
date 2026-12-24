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
import {
  KEPT_SETTINGS,
  REPLACE_WARNING,
  useRestore,
} from '../src/hooks/useRestore';
import { useTheme } from '../src/hooks/useTheme';
import type { BackupCounts } from '../src/lib/backup';
import { formatLocalDate, localDateOf } from '../src/lib/dates';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

const ROWS: { key: keyof BackupCounts; label: string }[] = [
  { key: 'transactions', label: 'Transactions' },
  { key: 'categories', label: 'Categories' },
  { key: 'people', label: 'People' },
  { key: 'lending_entries', label: 'Lending entries' },
  { key: 'budgets', label: 'Budgets' },
  { key: 'cycle_settings', label: 'Salary cycle rules' },
];

export default function RestoreScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const restore = useRestore();
  const [shown, setShown] = useState(false);
  const { phase, preview } = restore;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: 'Restore' }} />

      {phase === 'idle' || phase === 'picking' ? (
        <>
          <Text style={[styles.body, { color: colors.text }]}>
            Choose a Tracker backup file (.trkbak). You’ll see what it contains
            before anything is changed.
          </Text>
          <CycleButton
            label={phase === 'picking' ? 'Choosing…' : 'Choose backup file'}
            primary
            disabled={phase === 'picking'}
            onPress={() => {
              void restore.choose();
            }}
          />
        </>
      ) : null}

      {phase === 'passphrase' || phase === 'deriving' ? (
        <>
          <Text style={[styles.label, { color: colors.text }]}>
            Backup passphrase
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              accessibilityLabel="Backup passphrase"
              value={restore.passphrase}
              onChangeText={restore.setPassphrase}
              editable={phase === 'passphrase'}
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
              accessibilityLabel={shown ? 'Hide passphrase' : 'Show passphrase'}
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
          {phase === 'deriving' ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.body, { color: colors.text }]}
            >
              {`Unlocking the backup… ${restore.percent}%`}
            </Text>
          ) : null}
          <CycleButton
            label={phase === 'deriving' ? 'Unlocking…' : 'Unlock backup'}
            primary
            disabled={phase !== 'passphrase' || restore.passphrase === ''}
            onPress={() => {
              void restore.unlock();
            }}
          />
          <CycleButton label="Cancel" onPress={restore.cancel} />
        </>
      ) : null}

      {(phase === 'confirm' || phase === 'replacing') && preview !== null ? (
        <>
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
              {`Backup from ${formatLocalDate(localDateOf(preview.backup.createdAt), preview.now)}`}
            </Text>
            <View style={styles.tableHead}>
              <Text
                style={[styles.cell, styles.first, { color: colors.textMuted }]}
              >
                {' '}
              </Text>
              <Text style={[styles.cell, { color: colors.textMuted }]}>
                Backup
              </Text>
              <Text style={[styles.cell, { color: colors.textMuted }]}>
                Now
              </Text>
            </View>
            {ROWS.map((row) => (
              <View
                key={row.key}
                style={styles.tableRow}
                accessible
                accessibilityLabel={`${row.label}: ${preview.backup.counts[row.key].live} in the backup, ${preview.current[row.key].live} now`}
              >
                <Text
                  style={[styles.cell, styles.first, { color: colors.text }]}
                >
                  {row.label}
                </Text>
                <Text style={[styles.cell, { color: colors.text }]}>
                  {preview.backup.counts[row.key].live}
                </Text>
                <Text style={[styles.cell, { color: colors.text }]}>
                  {preview.current[row.key].live}
                </Text>
              </View>
            ))}
          </View>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {KEPT_SETTINGS}
          </Text>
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
              Replace all data?
            </Text>
            <Text style={[styles.body, { color: colors.text }]}>
              {REPLACE_WARNING}
            </Text>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              If you might need your current data, cancel and use Backup now
              first.
            </Text>
            <CycleButton
              label={phase === 'replacing' ? 'Restoring…' : 'Replace data'}
              primary
              disabled={phase !== 'confirm'}
              accessibilityHint="Deletes the current data and restores the backup"
              onPress={restore.replace}
            />
            <CycleButton
              label="Cancel"
              disabled={phase !== 'confirm'}
              onPress={restore.cancel}
            />
          </View>
        </>
      ) : null}

      {phase === 'done' ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.title, { color: colors.text }]}
          >
            Restore complete
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            Your data was replaced with the backup.
          </Text>
          <CycleButton label="Go to Home" primary onPress={restore.goHome} />
        </>
      ) : null}

      {restore.message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {restore.message}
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
  label: {
    ...typography.body,
  },
  card: {
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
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
  tableHead: {
    flexDirection: 'row',
  },
  tableRow: {
    flexDirection: 'row',
    minHeight: minTouchTarget,
    alignItems: 'center',
  },
  cell: {
    ...typography.body,
    flex: 1,
    textAlign: 'right',
  },
  first: {
    flex: 2,
    textAlign: 'left',
  },
});
