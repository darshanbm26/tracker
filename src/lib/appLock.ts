// App lock rules (docs/ARCHITECTURE.md, Sections 9 and 10; task T7.1).
// Pure: no React, no database and no native modules, so every rule here is
// unit-tested. The hook (src/hooks/useAppLock.ts) feeds it AppState changes,
// clock readings and authentication results, and performs the native calls.
//
// Authentication is the phone's own (biometric with the device PIN, pattern
// or password as fallback). Tracker stores only `app_lock_enabled`.

// Section 10: lock again after 60 seconds in the background. Exactly 60,000
// ms locks; 59,999 ms does not.
export const LOCK_AFTER_MS = 60_000;

// Two clocks are read together. `wallMs` is Date.now(); `monoMs` is
// performance.now(), which on Android does not advance in deep sleep but is
// not moved by changing the phone's date and time. The larger elapsed value
// is used, so either anomaly alone cannot shorten the time away. This is a
// mitigation, not a trusted or tamper-proof time source.
export type ClockReading = { wallMs: number; monoMs: number };

// True when a session left at `since` must be locked again at `now`. A
// missing, non-finite or backwards reading always locks.
export function isLockDue(
  since: ClockReading | null,
  now: ClockReading,
): boolean {
  if (since === null) {
    return true;
  }
  const values = [since.wallMs, since.monoMs, now.wallMs, now.monoMs];
  if (!values.every(Number.isFinite)) {
    return true;
  }
  const wall = now.wallMs - since.wallMs;
  const mono = now.monoMs - since.monoMs;
  if (wall < 0 || mono < 0) {
    return true;
  }
  return Math.max(wall, mono) >= LOCK_AFTER_MS;
}

// Section 7.7: '0' or '1'. No live row means the lock was never turned on.
// Any value other than '0' (including a malformed one) counts as enabled,
// and a malformed value is not repaired here.
export type LockPreference = 'enabled' | 'disabled';

export function lockPreferenceFrom(values: readonly string[]): LockPreference {
  return values.every((value) => value === '0') ? 'disabled' : 'enabled';
}

// - error: the setting couldn't be read. Nothing but Retry is offered.
// - disabled: the lock is off.
// - locked: the lock is on and the phone's authentication is needed.
// - unlocked: the lock is on and this session is authenticated.
export type LockPhase = 'error' | 'disabled' | 'locked' | 'unlocked';

export type AuthPurpose = 'unlock' | 'enable' | 'disable';

// Why an authentication didn't succeed, from the native error code.
export type AuthFailure =
  'cancelled' | 'lockout' | 'no_credential' | 'unavailable' | 'failed';

export function authFailureFrom(error: string | null): AuthFailure {
  switch (error) {
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
    case 'user_fallback':
      return 'cancelled';
    case 'lockout':
      return 'lockout';
    case 'not_enrolled':
    case 'passcode_not_set':
      return 'no_credential';
    case 'not_available':
      return 'unavailable';
    default:
      return 'failed';
  }
}

// Native screen-capture protection (FLAG_SECURE), as last confirmed by the
// native call. 'unknown' until the first call in this runtime.
export type PrivacyState = 'unknown' | 'on' | 'off';

// One authentication at a time. `succeeded` is set when the phone reported
// success while Tracker was in the background: it is applied only when the
// app is back in the foreground in time, and never while backgrounded.
export type Attempt = {
  token: number;
  purpose: AuthPurpose;
  succeeded: boolean;
};

// How the last attempt ended, for the caller waiting on it.
// - interrupted: invalidated by the lifecycle, a newer lock or a cancel.
// - privacy: authenticated, but screen protection wasn't confirmed, so the
//   app stayed locked.
export type Settled =
  | { token: number; outcome: 'success' }
  | { token: number; outcome: 'failure'; failure: AuthFailure }
  | { token: number; outcome: 'interrupted' }
  | { token: number; outcome: 'privacy' };

export type LockState = {
  phase: LockPhase;
  // The app's actual foreground state (AppState 'active'), tracked
  // separately from authentication.
  foreground: boolean;
  // Start of the current background period; kept across repeated
  // background events.
  backgroundAt: ClockReading | null;
  privacy: PrivacyState;
  attempt: Attempt | null;
  settled: Settled | null;
  // One automatic prompt per lock event (cold start or relock).
  autoPromptDue: boolean;
  nextToken: number;
};

export type LockEvent =
  | { type: 'loaded'; preference: LockPreference }
  | { type: 'load_failed' }
  | { type: 'background'; at: ClockReading }
  | { type: 'foreground'; at: ClockReading }
  | { type: 'unlock_requested' }
  | { type: 'auth_started'; purpose: AuthPurpose }
  | { type: 'auth_result'; token: number; success: true }
  | { type: 'auth_result'; token: number; success: false; failure: AuthFailure }
  | { type: 'auth_cancelled' }
  | { type: 'privacy'; state: 'on' | 'off' }
  | { type: 'lock_enabled' }
  | { type: 'lock_disabled' };

// The state at startup, from the setting read (or its failure).
export function initialLockState(
  preference: LockPreference | 'error',
  foreground: boolean,
  at: ClockReading,
): LockState {
  return {
    phase:
      preference === 'error'
        ? 'error'
        : preference === 'enabled'
          ? 'locked'
          : 'disabled',
    foreground,
    backgroundAt: foreground ? null : at,
    privacy: 'unknown',
    attempt: null,
    settled: null,
    autoPromptDue: preference === 'enabled',
    nextToken: 1,
  };
}

// Whether an authentication for `purpose` may start now: never while
// another one is running, never in the background, and only from the phase
// it applies to. A failed setting read ('error') never authenticates.
export function canStartAuthentication(
  state: LockState,
  purpose: AuthPurpose,
): boolean {
  if (state.attempt !== null || !state.foreground) {
    return false;
  }
  switch (purpose) {
    case 'unlock':
      return state.phase === 'locked';
    case 'enable':
      return state.phase === 'disabled';
    case 'disable':
      return state.phase === 'unlocked';
  }
}

function interrupt(state: LockState): LockState {
  if (state.attempt === null) {
    return state;
  }
  return {
    ...state,
    attempt: null,
    settled: { token: state.attempt.token, outcome: 'interrupted' },
  };
}

// Applies a successful authentication in the foreground.
function applySuccess(state: LockState, attempt: Attempt): LockState {
  const cleared = { ...state, attempt: null };
  const expected =
    attempt.purpose === 'unlock'
      ? 'locked'
      : attempt.purpose === 'enable'
        ? 'disabled'
        : 'unlocked';
  if (state.phase !== expected) {
    return {
      ...cleared,
      settled: { token: attempt.token, outcome: 'interrupted' },
    };
  }
  if (attempt.purpose !== 'unlock') {
    return {
      ...cleared,
      settled: { token: attempt.token, outcome: 'success' },
    };
  }
  if (state.privacy !== 'on') {
    return {
      ...cleared,
      settled: { token: attempt.token, outcome: 'privacy' },
    };
  }
  return {
    ...cleared,
    phase: 'unlocked',
    backgroundAt: null,
    settled: { token: attempt.token, outcome: 'success' },
  };
}

export function reduceLock(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case 'loaded':
      if (state.phase !== 'error') {
        return state;
      }
      return {
        ...state,
        phase: event.preference === 'enabled' ? 'locked' : 'disabled',
        autoPromptDue: event.preference === 'enabled',
      };
    case 'load_failed':
      return state.phase === 'error'
        ? state
        : { ...interrupt(state), phase: 'error' };
    case 'background':
      if (!state.foreground) {
        // A repeated event keeps the original start of the period.
        return state.backgroundAt === null
          ? { ...state, backgroundAt: event.at }
          : state;
      }
      return { ...state, foreground: false, backgroundAt: event.at };
    case 'foreground': {
      if (state.foreground) {
        return state;
      }
      const due = isLockDue(state.backgroundAt, event.at);
      const back: LockState = {
        ...state,
        foreground: true,
        backgroundAt: null,
      };
      if (state.phase === 'unlocked' && due) {
        return { ...interrupt(back), phase: 'locked', autoPromptDue: true };
      }
      if (back.attempt === null) {
        return back;
      }
      if (due) {
        // Away too long for a pending or deferred result to be trusted.
        return interrupt(back);
      }
      return back.attempt.succeeded ? applySuccess(back, back.attempt) : back;
    }
    case 'unlock_requested':
      return state.autoPromptDue ? { ...state, autoPromptDue: false } : state;
    case 'auth_started':
      if (!canStartAuthentication(state, event.purpose)) {
        return state;
      }
      return {
        ...state,
        attempt: {
          token: state.nextToken,
          purpose: event.purpose,
          succeeded: false,
        },
        settled: null,
        nextToken: state.nextToken + 1,
        autoPromptDue: event.purpose === 'unlock' ? false : state.autoPromptDue,
      };
    case 'auth_result': {
      const { attempt } = state;
      if (
        attempt === null ||
        attempt.token !== event.token ||
        attempt.succeeded
      ) {
        // Stale: from an attempt that was invalidated or already answered.
        return state;
      }
      if (!event.success) {
        return {
          ...state,
          attempt: null,
          settled: {
            token: attempt.token,
            outcome: 'failure',
            failure: event.failure,
          },
        };
      }
      if (!state.foreground) {
        return { ...state, attempt: { ...attempt, succeeded: true } };
      }
      return applySuccess(state, attempt);
    }
    case 'auth_cancelled':
      return interrupt(state);
    case 'privacy':
      if (event.state !== 'on' && state.phase === 'unlocked') {
        // Protection lost while the lock is on: lock rather than show the
        // content unprotected. No automatic prompt, so a failing native call
        // can't cause a prompt loop.
        return { ...interrupt(state), privacy: event.state, phase: 'locked' };
      }
      return { ...state, privacy: event.state };
    case 'lock_enabled':
      if (state.phase !== 'disabled') {
        return state;
      }
      // Saved as on: open only if protection is confirmed, otherwise lock.
      return {
        ...state,
        phase: state.privacy === 'on' ? 'unlocked' : 'locked',
      };
    case 'lock_disabled':
      if (state.phase !== 'unlocked' && state.phase !== 'locked') {
        return state;
      }
      return { ...interrupt(state), phase: 'disabled', autoPromptDue: false };
  }
}

// What the root gate renders.
// - error / locked: only the lock screen; the navigator isn't mounted.
// - cover: the navigator stays mounted (state kept) under an opaque,
//   non-interactive cover hidden from accessibility, while the app is in
//   the background or screen protection isn't confirmed.
// - show: the app.
export type LockAccess = 'error' | 'locked' | 'cover' | 'show';

export function lockAccess(state: LockState): LockAccess {
  switch (state.phase) {
    case 'error':
      return 'error';
    case 'locked':
      return 'locked';
    case 'disabled':
      return 'show';
    case 'unlocked':
      return state.foreground && state.privacy === 'on' ? 'show' : 'cover';
  }
}

// User-facing messages. `interrupted` covers results that were set aside
// (backgrounded too long, cancelled, or replaced by a newer lock).
export type LockNoticeCode =
  | AuthFailure
  | 'interrupted'
  | 'privacy_failed'
  | 'save_failed'
  | 'save_failed_privacy_on'
  | 'privacy_remove_failed';

export type LockNotice = { purpose: AuthPurpose; code: LockNoticeCode };

export function lockNoticeMessage({ purpose, code }: LockNotice): string {
  if (purpose === 'unlock') {
    switch (code) {
      case 'cancelled':
        return 'Unlock was cancelled. Tracker is still locked.';
      case 'lockout':
        return 'Too many attempts. Wait a while, then try again.';
      case 'no_credential':
        return 'Your phone has no screen lock. Set a PIN, pattern or password in Android Settings, then try again.';
      case 'interrupted':
        return 'Unlock was interrupted. Try again.';
      case 'privacy_failed':
        return 'Tracker couldn’t turn on screen privacy, so it stayed locked. Try again.';
      default:
        return 'Couldn’t unlock. Try again.';
    }
  }
  if (purpose === 'enable') {
    switch (code) {
      case 'no_credential':
        return 'Your phone has no screen lock. Set a PIN, pattern or password in Android Settings first. App lock is still off.';
      case 'cancelled':
      case 'interrupted':
        return 'App lock wasn’t turned on.';
      case 'lockout':
        return 'Too many attempts. App lock is still off. Try again later.';
      case 'privacy_failed':
        return 'Couldn’t turn on screen privacy, so app lock is still off.';
      case 'save_failed':
        return 'Couldn’t save. App lock is still off.';
      case 'save_failed_privacy_on':
        return 'Couldn’t save. App lock is still off, but screenshots are still blocked. Try again.';
      default:
        return 'Couldn’t check your phone’s lock. App lock is still off.';
    }
  }
  switch (code) {
    case 'no_credential':
      return 'Your phone has no screen lock, so Tracker can’t confirm it’s you. Set a screen lock in Android Settings to turn app lock off.';
    case 'cancelled':
    case 'interrupted':
      return 'App lock is still on.';
    case 'lockout':
      return 'Too many attempts. App lock is still on. Try again later.';
    case 'save_failed':
      return 'Couldn’t save. App lock is still on.';
    case 'privacy_remove_failed':
      return 'App lock is off, but screenshots are still blocked. Try again.';
    default:
      return 'Couldn’t confirm it’s you. App lock is still on.';
  }
}
