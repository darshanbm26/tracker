// App lock state for the root gate, Settings and onboarding (task T7.1;
// docs/ARCHITECTURE.md, Sections 9 and 10). The rules are in
// src/lib/appLock.ts; this module holds the one store for the runtime and
// performs the native calls.
//
// - The store is a module variable, so a cold start (or JavaScript reload)
//   always begins from the saved setting: there is no saved session.
// - `app_lock_enabled` is read synchronously before the first render, so the
//   gate never shows content while the setting is unknown.
// - One authentication at a time across the app. Its result counts only for
//   its own token and only in the foreground.
// - Screen protection (FLAG_SECURE through expo-screen-capture, with its own
//   key) is on whenever the saved setting is on, and is confirmed before the
//   content is shown. Native privacy calls run one after another.
// - Only `app_lock_enabled` is saved. No PIN, password or biometric data.

import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import {
  createAppSetting,
  listAppSettings,
  updateAppSetting,
} from '../db/repositories/settings';
import { RepositoryError } from '../db/repositories/shared';
import {
  authFailureFrom,
  canStartAuthentication,
  initialLockState,
  lockAccess,
  lockNoticeMessage,
  lockPreferenceFrom,
  reduceLock,
  type AuthPurpose,
  type ClockReading,
  type LockEvent,
  type LockNotice,
  type LockNoticeCode,
  type LockPreference,
  type LockState,
  type Settled,
} from '../lib/appLock';

const PRIVACY_KEY = 'tracker-app-lock';

// Weak biometrics (Android class 2) with the device credential allowed:
// the combination that works on every supported Android version
// (decision D6). Strong-only would refuse PIN fallback on Android 9–10.
const PROMPTS: Record<AuthPurpose, string> = {
  unlock: 'Unlock Tracker',
  enable: 'Turn on app lock',
  disable: 'Turn off app lock',
};

function authOptions(
  purpose: AuthPurpose,
): LocalAuthentication.LocalAuthenticationOptions {
  return {
    promptMessage: PROMPTS[purpose],
    promptDescription: 'Use your fingerprint, face or screen lock.',
    disableDeviceFallback: false,
    biometricsSecurityLevel: 'weak',
  };
}

type Store = {
  lock: LockState;
  notice: LockNotice | null;
  // The running unlock, enable or disable flow, if any.
  operation: number | null;
};

let store: Store | null = null;
let nextOperation = 1;
let currentFlow: Promise<unknown> | null = null;
let privacyQueue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
const waiting = new Map<number, (settled: Settled) => void>();

function now(): ClockReading {
  return { wallMs: Date.now(), monoMs: performance.now() };
}

function readPreference(): LockPreference | 'error' {
  try {
    const values = listAppSettings()
      .filter((setting) => setting.key === 'app_lock_enabled')
      .map((setting) => setting.value);
    return lockPreferenceFrom(values);
  } catch {
    return 'error';
  }
}

function getStore(): Store {
  if (store === null) {
    store = {
      lock: initialLockState(
        readPreference(),
        AppState.currentState === 'active',
        now(),
      ),
      notice: null,
      operation: null,
    };
  }
  return store;
}

function setStore(next: Store): void {
  store = next;
  for (const listener of [...listeners]) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function cancelNativePrompt(): void {
  LocalAuthentication.cancelAuthenticate().catch(() => undefined);
}

function dispatch(event: LockEvent): void {
  const previous = getStore();
  const lock = reduceLock(previous.lock, event);
  if (lock === previous.lock) {
    return;
  }
  // An attempt ended other than by its own result (lifecycle, relock or a
  // cancel): dismiss any prompt still showing for it.
  const dropped = previous.lock.attempt;
  if (
    dropped !== null &&
    lock.attempt?.token !== dropped.token &&
    !(event.type === 'auth_result' && event.token === dropped.token)
  ) {
    cancelNativePrompt();
  }
  setStore({ ...previous, lock });
  const { settled } = lock;
  if (settled !== null && settled !== previous.lock.settled) {
    const resolve = waiting.get(settled.token);
    if (resolve !== undefined) {
      waiting.delete(settled.token);
      resolve(settled);
    }
  }
}

function notify(notice: LockNotice | null): void {
  setStore({ ...getStore(), notice });
}

// The foreground state from AppState itself, in case an event was missed.
function syncAppState(
  status: string | null = AppState.currentState ?? null,
): void {
  dispatch(
    status === 'active'
      ? { type: 'foreground', at: now() }
      : { type: 'background', at: now() },
  );
}

// Runs native privacy calls one after another, so a slow call can't finish
// after (and override) a newer one. Resolves true when it succeeded.
function setPrivacy(on: boolean): Promise<boolean> {
  const run = privacyQueue.then(async () => {
    try {
      if (on) {
        await ScreenCapture.preventScreenCaptureAsync(PRIVACY_KEY);
      } else {
        await ScreenCapture.allowScreenCaptureAsync(PRIVACY_KEY);
      }
      dispatch({ type: 'privacy', state: on ? 'on' : 'off' });
      return true;
    } catch {
      // A failed 'on' counts as off. A failed 'off' leaves the last known
      // state: protection may still be active.
      if (on) {
        dispatch({ type: 'privacy', state: 'off' });
      }
      return false;
    }
  });
  privacyQueue = run;
  return run;
}

function wantsPrivacy(lock: LockState): boolean | null {
  if (lock.phase === 'error') {
    return null;
  }
  return lock.phase !== 'disabled';
}

// Brings native protection in line with the saved setting.
function syncPrivacy(): Promise<boolean> {
  const wanted = wantsPrivacy(getStore().lock);
  return wanted === null ? Promise.resolve(false) : setPrivacy(wanted);
}

// Update, or create if it was never set (the same pattern as Add's
// remembered type). False when it couldn't be saved.
function saveLockPreference(value: '0' | '1'): boolean {
  try {
    try {
      updateAppSetting('app_lock_enabled', value);
    } catch (error) {
      if (!(error instanceof RepositoryError && error.code === 'not_found')) {
        throw error;
      }
      createAppSetting('app_lock_enabled', value);
    }
    return true;
  } catch {
    return false;
  }
}

function noticeCode(settled: Settled): LockNoticeCode {
  switch (settled.outcome) {
    case 'failure':
      return settled.failure;
    case 'privacy':
      return 'privacy_failed';
    default:
      return 'interrupted';
  }
}

// Starts one authentication and resolves when it is settled: by its result
// in the foreground, or by being interrupted. Never waits on a native call
// that doesn't return: a cancel or lifecycle change settles it.
function authenticate(purpose: AuthPurpose): Promise<Settled | null> {
  syncAppState();
  const before = getStore().lock;
  dispatch({ type: 'auth_started', purpose });
  const { attempt } = getStore().lock;
  if (attempt === null || attempt.token !== before.nextToken) {
    return Promise.resolve(null);
  }
  const { token } = attempt;
  const settled = new Promise<Settled>((resolve) => {
    waiting.set(token, resolve);
  });
  void (async () => {
    // Clears a request the native module may still hold from before (for
    // example after a reload); there is no prompt of ours on screen now.
    await LocalAuthentication.cancelAuthenticate().catch(() => undefined);
    if (getStore().lock.attempt?.token !== token) {
      return;
    }
    let result: LocalAuthentication.LocalAuthenticationResult;
    try {
      result = await LocalAuthentication.authenticateAsync(
        authOptions(purpose),
      );
    } catch {
      dispatch({
        type: 'auth_result',
        token,
        success: false,
        failure: 'failed',
      });
      return;
    }
    dispatch(
      result.success
        ? { type: 'auth_result', token, success: true }
        : {
            type: 'auth_result',
            token,
            success: false,
            failure: authFailureFrom(result.error),
          },
    );
  })();
  return settled;
}

// Runs one flow at a time; returns undefined when another is running.
function runOperation<T>(flow: () => Promise<T>): Promise<T> | undefined {
  if (getStore().operation !== null) {
    return undefined;
  }
  const id = nextOperation++;
  setStore({ ...getStore(), operation: id, notice: null });
  const running = flow().finally(() => {
    if (getStore().operation === id) {
      setStore({ ...getStore(), operation: null });
    }
  });
  currentFlow = running;
  return running;
}

function unlock(): void {
  syncAppState();
  if (!canStartAuthentication(getStore().lock, 'unlock')) {
    return;
  }
  void runOperation(async () => {
    dispatch({ type: 'unlock_requested' });
    // Protection first: the content is never shown without it.
    if (getStore().lock.privacy !== 'on' && !(await setPrivacy(true))) {
      notify({ purpose: 'unlock', code: 'privacy_failed' });
      return;
    }
    const settled = await authenticate('unlock');
    if (settled === null) {
      notify({ purpose: 'unlock', code: 'interrupted' });
    } else if (settled.outcome !== 'success') {
      notify({ purpose: 'unlock', code: noticeCode(settled) });
    }
  });
}

// Dismisses a pending prompt (for example one an old Android version never
// answers) and invalidates its token. It never unlocks anything.
function cancelPending(): void {
  dispatch({ type: 'auth_cancelled' });
}

async function cancelAndUnlock(): Promise<void> {
  cancelPending();
  await currentFlow;
  unlock();
}

function retryRead(): void {
  if (getStore().lock.phase !== 'error') {
    return;
  }
  const preference = readPreference();
  dispatch(
    preference === 'error'
      ? { type: 'load_failed' }
      : { type: 'loaded', preference },
  );
  void syncPrivacy();
}

// Turns the lock on: check the phone has a screen lock, authenticate, turn
// on protection, then save. Any failure leaves the lock off.
function enable(): Promise<boolean> {
  syncAppState();
  const { lock } = getStore();
  if (lock.phase !== 'disabled' || !lock.foreground) {
    return Promise.resolve(false);
  }
  const running = runOperation(async () => {
    let level: LocalAuthentication.SecurityLevel;
    try {
      level = await LocalAuthentication.getEnrolledLevelAsync();
    } catch {
      notify({ purpose: 'enable', code: 'unavailable' });
      return false;
    }
    // PIN, pattern or password alone (SECRET) is enough.
    if (level === LocalAuthentication.SecurityLevel.NONE) {
      notify({ purpose: 'enable', code: 'no_credential' });
      return false;
    }
    const settled = await authenticate('enable');
    if (settled === null || settled.outcome !== 'success') {
      notify({
        purpose: 'enable',
        code: settled === null ? 'interrupted' : noticeCode(settled),
      });
      return false;
    }
    if (!(await setPrivacy(true))) {
      notify({ purpose: 'enable', code: 'privacy_failed' });
      return false;
    }
    if (getStore().lock.phase !== 'disabled') {
      return false;
    }
    if (!saveLockPreference('1')) {
      const removed = await setPrivacy(false);
      notify({
        purpose: 'enable',
        code: removed ? 'save_failed' : 'save_failed_privacy_on',
      });
      return false;
    }
    dispatch({ type: 'lock_enabled' });
    return true;
  });
  return running ?? Promise.resolve(false);
}

// Turns the lock off: authenticate, save, then remove protection. Any
// failure before saving leaves the lock on.
function disable(): Promise<boolean> {
  syncAppState();
  const { lock } = getStore();
  if (lock.phase !== 'unlocked' || !lock.foreground) {
    return Promise.resolve(false);
  }
  const running = runOperation(async () => {
    const settled = await authenticate('disable');
    if (settled === null || settled.outcome !== 'success') {
      notify({
        purpose: 'disable',
        code: settled === null ? 'interrupted' : noticeCode(settled),
      });
      return false;
    }
    if (!saveLockPreference('0')) {
      notify({ purpose: 'disable', code: 'save_failed' });
      return false;
    }
    dispatch({ type: 'lock_disabled' });
    if (!(await setPrivacy(false))) {
      notify({ purpose: 'disable', code: 'privacy_remove_failed' });
    }
    return true;
  });
  return running ?? Promise.resolve(false);
}

// Retries removing protection after it failed while the lock is off.
function retryPrivacy(): void {
  if (getStore().operation !== null) {
    return;
  }
  void runOperation(async () => {
    const ok = await syncPrivacy();
    const { lock } = getStore();
    if (!ok && lock.phase === 'disabled') {
      notify({ purpose: 'disable', code: 'privacy_remove_failed' });
    }
  });
}

function useStore(): Store {
  return useSyncExternalStore(subscribe, getStore);
}

function messageFor(
  notice: LockNotice | null,
  purposes: readonly AuthPurpose[],
) {
  return notice !== null && purposes.includes(notice.purpose)
    ? lockNoticeMessage(notice)
    : null;
}

// For the root gate only: follows AppState, sets screen protection to the
// saved setting and prompts once per lock event.
export function useAppLockGate() {
  const state = useStore();
  const { lock, operation } = state;

  useEffect(() => {
    syncAppState();
    const subscription = AppState.addEventListener('change', syncAppState);
    void syncPrivacy();
    return () => {
      subscription.remove();
    };
  }, []);

  const autoPrompt =
    lock.phase === 'locked' &&
    lock.foreground &&
    lock.autoPromptDue &&
    lock.attempt === null &&
    operation === null;

  useEffect(() => {
    if (autoPrompt) {
      unlock();
    }
  }, [autoPrompt]);

  return {
    access: lockAccess(lock),
    pending: lock.attempt !== null,
    busy: operation !== null,
    message: messageFor(state.notice, ['unlock']),
    unlock,
    cancelAndUnlock,
    retryRead,
  };
}

// For Settings and onboarding: the saved state and the authenticated
// enable and disable flows.
export function useAppLock() {
  const state = useStore();
  const { lock } = state;
  return {
    enabled: lock.phase !== 'disabled',
    busy: state.operation !== null,
    pending: lock.attempt !== null,
    message: messageFor(state.notice, ['enable', 'disable']),
    screenshotsStillBlocked: lock.phase === 'disabled' && lock.privacy === 'on',
    enable,
    disable,
    cancelPending,
    retryPrivacy,
  };
}
