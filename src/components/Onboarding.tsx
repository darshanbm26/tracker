// First-launch onboarding (docs/ARCHITECTURE.md, Sections 7.6, 7.7 and 9).
// The root layout renders OnboardingGate once the database is ready; the app
// itself (`children`) renders only when onboarding is done, so no tab or
// modal appears first. There is no onboarding route: Android back here
// leaves the app without saving.
//
// Section 9 lists two steps; this is the first (the cycle start day). The
// optional app-lock step is deferred to T7.1, where the lock is built, so
// nothing here mentions or writes `app_lock_enabled`.

import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCycleSettings } from '../hooks/useCycleSettings';
import { useOnboarding } from '../hooks/useOnboarding';
import { useTheme } from '../hooks/useTheme';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CycleDayPicker } from './CycleDayPicker';
import { CycleButton, CyclePreview } from './CyclePreview';

export const SAVE_MESSAGES = {
  stale:
    'The date or your cycle history changed, so the preview was updated. Check it and try again.',
  clock_behind:
    'Your phone’s date is earlier than your last cycle change. Check the date and time, then try again.',
  unexpected: 'Couldn’t save. Nothing was changed.',
} as const;

export function OnboardingGate({ children }: { children: ReactNode }) {
  const onboarding = useOnboarding();

  if (onboarding.status === 'done') {
    return children;
  }
  if (onboarding.status === 'error') {
    return (
      <Screen>
        <Title>Tracker couldn’t check its setup.</Title>
        <Body>Your data wasn’t changed.</Body>
        <CycleButton label="Try again" primary onPress={onboarding.retry} />
        <CycleButton
          label="Continue without setup"
          accessibilityHint="Opens the app now. Setup is offered again the next time you open Tracker."
          onPress={onboarding.continueWithoutSetup}
        />
      </Screen>
    );
  }
  return (
    <Setup
      skipBusy={onboarding.busy}
      onSkip={onboarding.skip}
      onFinish={onboarding.finish}
    />
  );
}

type SetupProps = {
  skipBusy: boolean;
  onSkip: () => 'ok' | 'busy' | 'failed';
  onFinish: () => void;
};

function Setup({ skipBusy, onSkip, onFinish }: SetupProps) {
  const cycle = useCycleSettings();
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const busy = cycle.busy || skipBusy;

  const skip = () => {
    if (onSkip() === 'failed') {
      setMessage('Couldn’t skip setup. Nothing was changed. Try again.');
    }
  };

  if (cycle.view === null) {
    return (
      <Screen>
        <Title>Tracker couldn’t load your cycle settings.</Title>
        <Body>Nothing was changed.</Body>
        {message !== null ? <Body>{message}</Body> : null}
        <CycleButton label="Try again" primary onPress={cycle.reload} />
        <CycleButton label="Skip setup" disabled={busy} onPress={skip} />
      </Screen>
    );
  }

  const { view } = cycle;
  const day = selected ?? view.configuredDay;
  const preview = view.preview(day);

  const finish = () => {
    const result = cycle.save(day, preview, { completeOnboarding: true });
    if (result.ok) {
      onFinish();
    } else if (result.error !== 'busy') {
      setMessage(SAVE_MESSAGES[result.error]);
    }
  };

  return (
    <Screen>
      <Title>Welcome to Tracker</Title>
      <Body>
        Tracker adds up your money by cycle: the period from one payday to the
        next. Choose the day of the month your cycle starts. If you don’t get a
        monthly salary, keep day 1 for calendar months.
      </Body>
      <Body muted>You can change this later in Settings.</Body>
      <CycleDayPicker
        selected={day}
        configured={view.configuredDay}
        disabled={busy}
        onSelect={(value) => {
          setSelected(value);
          setMessage(null);
        }}
      />
      <CyclePreview preview={preview} startDay={day} />
      {message !== null ? <Body>{message}</Body> : null}
      <CycleButton
        label="Continue"
        primary
        disabled={busy || preview.kind === 'clock_behind'}
        onPress={finish}
      />
      <CycleButton
        label="Skip"
        accessibilityHint="Keeps the current cycle and opens the app"
        disabled={busy}
        onPress={skip}
      />
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
        },
      ]}
    >
      {children}
    </ScrollView>
  );
}

function Body({
  children,
  muted = false,
}: {
  children: string;
  muted?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Text
      style={[styles.body, { color: muted ? colors.textMuted : colors.text }]}
    >
      {children}
    </Text>
  );
}

function Title({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[styles.title, { color: colors.text }]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
  },
  title: {
    ...typography.button,
    fontSize: 22,
  },
  body: {
    ...typography.body,
  },
});
