// First-launch onboarding state (docs/ARCHITECTURE.md, Sections 7.7 and 9).
// Used by the root layout's onboarding gate, after the database is ready.
//
// - `onboarding_done` = '1' → 'done'. Unset or '0' → 'needed'.
// - A failed read → 'error'. It is never treated as done: the gate offers
//   Retry, or continuing without setup for this runtime only. Continuing
//   writes nothing, so the normal check runs again on the next cold launch.
// - Skip writes only `onboarding_done` = '1'. Choosing a day is saved by
//   useCycleSettings together with the flag. Either way the optional app
//   lock step ('lock') follows; `done` then opens the app.
// - The lock step isn't saved: `onboarding_done` is already '1', so if the
//   app closes during it, the next launch opens the app with the lock as it
//   was (it is turned on only by a successful authentication there or in
//   Settings). No other settings key is used.

import { useCallback, useRef, useState } from 'react';

import {
  completeOnboarding,
  listAppSettings,
} from '../db/repositories/settings';

export type OnboardingStatus = 'needed' | 'lock' | 'done' | 'error';

// Set by "Continue without setup"; a module variable lasts for the current
// JavaScript runtime and is reset by a cold launch.
let continuedWithoutSetup = false;

function readStatus(): OnboardingStatus {
  if (continuedWithoutSetup) {
    return 'done';
  }
  try {
    const done = listAppSettings().some(
      (setting) => setting.key === 'onboarding_done' && setting.value === '1',
    );
    return done ? 'done' : 'needed';
  } catch {
    return 'error';
  }
}

export function useOnboarding() {
  const [status, setStatus] = useState<OnboardingStatus>(readStatus);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const retry = useCallback(() => {
    setStatus(readStatus());
  }, []);

  // Only after a failed read: opens the app for this runtime, writes nothing.
  const continueWithoutSetup = useCallback(() => {
    continuedWithoutSetup = true;
    setStatus('done');
  }, []);

  // 'failed': the flag couldn't be saved, and onboarding stays open.
  const skip = useCallback((): 'ok' | 'busy' | 'failed' => {
    if (busyRef.current) {
      return 'busy';
    }
    busyRef.current = true;
    setBusy(true);
    try {
      completeOnboarding();
      setStatus('lock');
      return 'ok';
    } catch {
      return 'failed';
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // After useCycleSettings saved the day together with the flag.
  const finish = useCallback(() => {
    setStatus('lock');
  }, []);

  // After the optional app lock step.
  const done = useCallback(() => {
    setStatus('done');
  }, []);

  return { status, busy, retry, continueWithoutSetup, skip, finish, done };
}
