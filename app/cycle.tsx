// Salary cycle settings (docs/ARCHITECTURE.md, Sections 8.2 and 9): shows the
// configured start day and today's cycle, previews a new day and saves it
// after a confirmation. Saving appends a cycle rule from the start of today;
// past cycles keep their rule.

import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CycleDayPicker } from '../src/components/CycleDayPicker';
import { CycleButton, CyclePreview } from '../src/components/CyclePreview';
import { SAVE_MESSAGES } from '../src/components/Onboarding';
import { useCycleSettings } from '../src/hooks/useCycleSettings';
import { useTheme } from '../src/hooks/useTheme';
import { formatCycleLabel, type StartDayPreview } from '../src/lib/cycle';
import { spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

export default function CycleScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const cycle = useCycleSettings();
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const { reload } = cycle;

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const header = <Stack.Screen options={{ title: 'Salary cycle' }} />;

  if (cycle.view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        <Text style={[styles.body, { color: colors.text }]}>
          Couldn’t load the cycle settings. Nothing was changed.
        </Text>
        <CycleButton label="Try again" primary onPress={reload} />
      </View>
    );
  }

  const { view } = cycle;
  const day = selected ?? view.configuredDay;
  const preview = view.preview(day);
  const canSave = !cycle.busy && preview.kind === 'change';

  const save = (confirmed: StartDayPreview) => {
    const result = cycle.save(day, confirmed);
    if (result.ok) {
      router.back();
    } else if (result.error !== 'busy') {
      setMessage(SAVE_MESSAGES[result.error]);
    }
  };

  const confirm = () => {
    if (preview.kind !== 'change') {
      return;
    }
    const confirmed = preview;
    Alert.alert(
      `Start cycles on day ${day}?`,
      `This cycle becomes ${formatCycleLabel(confirmed.transition)}; the next one is ${formatCycleLabel(confirmed.next)}. Past cycles and their totals don’t change.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Change', onPress: () => save(confirmed) },
      ],
    );
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      {header}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.strong, { color: colors.text }]}>
          {`Starts on day ${view.configuredDay}`}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {`Current cycle: ${formatCycleLabel(view.current)}`}
        </Text>
      </View>
      <Text style={[styles.body, { color: colors.text }]}>
        Choose the day your cycle starts. A change applies from today: past
        cycles and their totals stay as they are.
      </Text>
      <CycleDayPicker
        selected={day}
        configured={view.configuredDay}
        disabled={cycle.busy}
        onSelect={(value) => {
          setSelected(value);
          setMessage(null);
        }}
      />
      <CyclePreview preview={preview} startDay={day} />
      {message !== null ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {message}
        </Text>
      ) : null}
      <CycleButton label="Save" primary disabled={!canSave} onPress={confirm} />
      <CycleButton
        label="Cancel"
        accessibilityHint="Goes back without changing the cycle"
        onPress={() => router.back()}
      />
    </ScrollView>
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
  content: {
    gap: spacing.md,
    padding: spacing.md,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
    gap: spacing.xs,
  },
  strong: {
    ...typography.button,
  },
  body: {
    ...typography.body,
  },
});
