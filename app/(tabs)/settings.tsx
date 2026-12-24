import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { CycleButton } from '../../src/components/CyclePreview';
import { useAppLock } from '../../src/hooks/useAppLock';
import { useLastBackupAt } from '../../src/hooks/useBackup';
import { useCycleSettings } from '../../src/hooks/useCycleSettings';
import { useTheme } from '../../src/hooks/useTheme';
import { formatLocalDate, localDateOf } from '../../src/lib/dates';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

export default function SettingsScreen() {
  const { colors } = useTheme();
  // Ignores repeated taps once navigation has started; released when this
  // screen is focused again.
  const navigating = useRef(false);
  // Reloaded on focus, so a change made on the Salary cycle screen shows.
  const { view, reload } = useCycleSettings();
  // App lock (Section 10). Both directions need the phone's authentication;
  // the switch shows only the saved state.
  const lock = useAppLock();
  // Reloaded on focus: when the last complete backup file was created.
  const lastBackupAt = useLastBackupAt();
  const toggleLock = () => {
    void (lock.enabled ? lock.disable() : lock.enable());
  };

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
      reload();
    }, [reload]),
  );

  const open = (
    path:
      | '/budgets'
      | '/categories'
      | '/cycle'
      | '/export'
      | '/backup'
      | '/restore'
      | '/import'
      | '/about',
  ) => {
    if (navigating.current) {
      return;
    }
    navigating.current = true;
    router.push(path);
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.container}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            view === null
              ? 'Salary cycle'
              : `Salary cycle, starts on day ${view.configuredDay}`
          }
          accessibilityHint="Opens the cycle start day setting"
          onPress={() => open('/cycle')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="calendar-outline" size={22} color={colors.text} />
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              Salary cycle
            </Text>
            {view !== null ? (
              <Text style={[styles.rowDetail, { color: colors.textMuted }]}>
                {`Starts on day ${view.configuredDay}`}
              </Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Categories"
          accessibilityHint="Opens category management"
          onPress={() => open('/categories')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="pricetags-outline" size={22} color={colors.text} />
          <Text style={[styles.rowLabel, { color: colors.text }]}>
            Categories
          </Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Budgets"
          accessibilityHint="Opens budgets for spending categories"
          onPress={() => open('/budgets')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="wallet-outline" size={22} color={colors.text} />
          <Text style={[styles.rowLabel, { color: colors.text }]}>Budgets</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="App lock"
          accessibilityHint={
            lock.enabled
              ? 'Asks for your phone’s authentication, then turns app lock off'
              : 'Asks for your phone’s authentication, then turns app lock on'
          }
          accessibilityState={{ checked: lock.enabled, disabled: lock.busy }}
          disabled={lock.busy}
          onPress={toggleLock}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="lock-closed-outline" size={22} color={colors.text} />
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              App lock
            </Text>
            <Text style={[styles.rowDetail, { color: colors.textMuted }]}>
              Uses your phone’s fingerprint, face or screen lock, and asks again
              after 60 seconds in the background. Screenshots and screen
              recording are blocked while it’s on.
            </Text>
          </View>
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <Switch
              value={lock.enabled}
              disabled={lock.busy}
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export"
          accessibilityHint="Opens CSV and Excel export"
          onPress={() => open('/export')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="share-outline" size={22} color={colors.text} />
          <Text style={[styles.rowLabel, { color: colors.text }]}>Export</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Backup now"
          accessibilityHint="Opens encrypted backup"
          onPress={() => open('/backup')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons
            name="shield-checkmark-outline"
            size={22}
            color={colors.text}
          />
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              Backup now
            </Text>
            <Text style={[styles.rowDetail, { color: colors.textMuted }]}>
              {lastBackupAt === null
                ? 'No backup file created yet'
                : `Last backup file created: ${formatLocalDate(localDateOf(lastBackupAt.at), lastBackupAt.now)}`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Restore"
          accessibilityHint="Opens restore from a backup file"
          onPress={() => open('/restore')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="arrow-undo-outline" size={22} color={colors.text} />
          <Text style={[styles.rowLabel, { color: colors.text }]}>Restore</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Import from template"
          accessibilityHint="Opens CSV import with a preview"
          onPress={() => open('/import')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons
            name="document-text-outline"
            size={22}
            color={colors.text}
          />
          <Text style={[styles.rowLabel, { color: colors.text }]}>
            Import from template
          </Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="About"
          accessibilityHint="Shows the app version, license and source link"
          onPress={() => open('/about')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons
            name="information-circle-outline"
            size={22}
            color={colors.text}
          />
          <Text style={[styles.rowLabel, { color: colors.text }]}>About</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      {lock.message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.notice, { color: colors.text }]}
        >
          {lock.message}
        </Text>
      ) : null}
      {lock.pending ? (
        <CycleButton
          label="Cancel"
          accessibilityHint="Closes the waiting request. App lock stays as it is."
          onPress={lock.cancelPending}
        />
      ) : null}
      {lock.screenshotsStillBlocked && !lock.busy ? (
        <CycleButton
          label="Allow screenshots again"
          onPress={lock.retryPrivacy}
        />
      ) : null}
      <Text style={[styles.message, { color: colors.textMuted }]}>
        More settings will appear here.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: spacing.md,
    gap: spacing.lg,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget + spacing.sm,
    paddingHorizontal: spacing.md,
  },
  rowLabel: {
    ...typography.body,
    flex: 1,
  },
  // The Salary cycle title sits in a vertical column (rowText): no `flex`
  // here, because `flex: 1` sets a zero flex basis and lets the title be
  // squeezed (clipped) instead of taking its full text height.
  rowTitle: {
    ...typography.body,
  },
  rowText: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  rowDetail: {
    ...typography.body,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md,
  },
  message: {
    ...typography.body,
    textAlign: 'center',
  },
  notice: {
    ...typography.body,
  },
});
