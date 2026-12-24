import {
  LOCK_AFTER_MS,
  authFailureFrom,
  canStartAuthentication,
  initialLockState,
  isLockDue,
  lockAccess,
  lockNoticeMessage,
  lockPreferenceFrom,
  reduceLock,
  type ClockReading,
  type LockEvent,
  type LockNoticeCode,
  type LockState,
} from '../src/lib/appLock';

const T0: ClockReading = { wallMs: 1_800_000_000_000, monoMs: 5_000 };
const after = (ms: number, mono = ms): ClockReading => ({
  wallMs: T0.wallMs + ms,
  monoMs: T0.monoMs + mono,
});

const run = (state: LockState, ...events: LockEvent[]) =>
  events.reduce(reduceLock, state);

// Locked, in the foreground, with screen protection confirmed.
const lockedReady = () =>
  run(initialLockState('enabled', true, T0), {
    type: 'privacy',
    state: 'on',
  });

// Unlocked by a successful authentication (token 1).
const unlocked = () =>
  run(
    lockedReady(),
    { type: 'auth_started', purpose: 'unlock' },
    { type: 'auth_result', token: 1, success: true },
  );

describe('isLockDue (60-second rule)', () => {
  it('does not lock at 59,999 ms', () => {
    expect(isLockDue(T0, after(59_999))).toBe(false);
  });

  it('locks at exactly 60,000 ms and above', () => {
    expect(LOCK_AFTER_MS).toBe(60_000);
    expect(isLockDue(T0, after(60_000))).toBe(true);
    expect(isLockDue(T0, after(60_001))).toBe(true);
    expect(isLockDue(T0, after(3_600_000))).toBe(true);
  });

  it('uses the larger of the wall-clock and monotonic durations', () => {
    // Wall clock moved back (date changed) but the monotonic clock ran on.
    expect(isLockDue(T0, after(10_000, 60_000))).toBe(true);
    // Deep sleep: the monotonic clock paused while the wall clock ran on.
    expect(isLockDue(T0, after(60_000, 2_000))).toBe(true);
    expect(isLockDue(T0, after(59_999, 59_999))).toBe(false);
  });

  it('locks on a backwards clock', () => {
    expect(isLockDue(T0, after(-1, 1_000))).toBe(true);
    expect(isLockDue(T0, after(1_000, -1))).toBe(true);
  });

  it('locks on missing or non-finite readings', () => {
    expect(isLockDue(null, T0)).toBe(true);
    expect(isLockDue(T0, { wallMs: Number.NaN, monoMs: T0.monoMs })).toBe(true);
    expect(
      isLockDue(T0, { wallMs: T0.wallMs, monoMs: Number.POSITIVE_INFINITY }),
    ).toBe(true);
    expect(isLockDue({ wallMs: Number.NaN, monoMs: 0 }, T0)).toBe(true);
  });
});

describe('lockPreferenceFrom', () => {
  it('is disabled only when unset or every value is 0', () => {
    expect(lockPreferenceFrom([])).toBe('disabled');
    expect(lockPreferenceFrom(['0'])).toBe('disabled');
  });

  it('treats 1 and any malformed value as enabled', () => {
    expect(lockPreferenceFrom(['1'])).toBe('enabled');
    for (const bad of ['', 'true', 'yes', ' 0', '01', '2', 'off']) {
      expect(lockPreferenceFrom([bad])).toBe('enabled');
    }
    expect(lockPreferenceFrom(['0', '1'])).toBe('enabled');
  });
});

describe('authFailureFrom', () => {
  it('maps native error codes', () => {
    expect(authFailureFrom('user_cancel')).toBe('cancelled');
    expect(authFailureFrom('system_cancel')).toBe('cancelled');
    expect(authFailureFrom('app_cancel')).toBe('cancelled');
    expect(authFailureFrom('user_fallback')).toBe('cancelled');
    expect(authFailureFrom('lockout')).toBe('lockout');
    expect(authFailureFrom('not_enrolled')).toBe('no_credential');
    expect(authFailureFrom('passcode_not_set')).toBe('no_credential');
    expect(authFailureFrom('not_available')).toBe('unavailable');
    for (const other of [
      'timeout',
      'unable_to_process',
      'no_space',
      'unknown',
      'invalid_context',
      'authentication_failed',
      'something_new',
      null,
    ]) {
      expect(authFailureFrom(other)).toBe('failed');
    }
  });
});

describe('startup', () => {
  it('cold start with the lock on is locked, with one automatic prompt due', () => {
    const state = initialLockState('enabled', true, T0);
    expect(state.phase).toBe('locked');
    expect(state.autoPromptDue).toBe(true);
    expect(lockAccess(state)).toBe('locked');
  });

  it('cold start with the lock off shows the app', () => {
    const state = initialLockState('disabled', true, T0);
    expect(lockAccess(state)).toBe('show');
    expect(state.autoPromptDue).toBe(false);
  });

  it('a failed read shows only the error gate and never authenticates', () => {
    const state = initialLockState('error', true, T0);
    expect(lockAccess(state)).toBe('error');
    expect(canStartAuthentication(state, 'unlock')).toBe(false);
    expect(canStartAuthentication(state, 'enable')).toBe(false);
    expect(canStartAuthentication(state, 'disable')).toBe(false);
    // An authentication result can't open it either.
    const after = run(
      state,
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'auth_result', token: 1, success: true },
      { type: 'privacy', state: 'on' },
      { type: 'lock_enabled' },
    );
    expect(lockAccess(after)).toBe('error');
  });

  it('a successful retry applies the setting: enabled stays locked', () => {
    const state = initialLockState('error', true, T0);
    const enabled = run(state, { type: 'loaded', preference: 'enabled' });
    expect(lockAccess(enabled)).toBe('locked');
    expect(enabled.autoPromptDue).toBe(true);
    const disabled = run(state, { type: 'loaded', preference: 'disabled' });
    expect(lockAccess(disabled)).toBe('show');
  });

  it('a loaded event outside the error state changes nothing', () => {
    const state = unlocked();
    expect(run(state, { type: 'loaded', preference: 'disabled' })).toBe(state);
  });

  it('starting in the background records the time', () => {
    const state = initialLockState('enabled', false, T0);
    expect(state.backgroundAt).toEqual(T0);
    expect(canStartAuthentication(state, 'unlock')).toBe(false);
  });
});

describe('unlocking', () => {
  it('success in the foreground with protection confirmed unlocks', () => {
    const state = unlocked();
    expect(state.phase).toBe('unlocked');
    expect(lockAccess(state)).toBe('show');
    expect(state.settled).toEqual({ token: 1, outcome: 'success' });
  });

  it('failure and cancellation stay locked', () => {
    for (const failure of ['cancelled', 'lockout', 'failed'] as const) {
      const state = run(
        lockedReady(),
        { type: 'auth_started', purpose: 'unlock' },
        { type: 'auth_result', token: 1, success: false, failure },
      );
      expect(lockAccess(state)).toBe('locked');
      expect(state.settled).toEqual({ token: 1, outcome: 'failure', failure });
      // No automatic prompt again: the user retries.
      expect(state.autoPromptDue).toBe(false);
    }
  });

  it('success without confirmed screen protection stays locked', () => {
    const state = run(
      initialLockState('enabled', true, T0),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'auth_result', token: 1, success: true },
    );
    expect(lockAccess(state)).toBe('locked');
    expect(state.settled).toEqual({ token: 1, outcome: 'privacy' });
  });

  it('allows only one attempt at a time', () => {
    const state = run(lockedReady(), {
      type: 'auth_started',
      purpose: 'unlock',
    });
    expect(canStartAuthentication(state, 'unlock')).toBe(false);
    expect(run(state, { type: 'auth_started', purpose: 'unlock' })).toBe(state);
  });

  it('ignores stale and repeated results', () => {
    const started = run(lockedReady(), {
      type: 'auth_started',
      purpose: 'unlock',
    });
    expect(
      run(started, { type: 'auth_result', token: 99, success: true }),
    ).toBe(started);
    const cancelled = run(started, { type: 'auth_cancelled' });
    expect(cancelled.settled).toEqual({ token: 1, outcome: 'interrupted' });
    // The old token's success arrives after the cancel: still locked.
    const late = run(cancelled, {
      type: 'auth_result',
      token: 1,
      success: true,
    });
    expect(lockAccess(late)).toBe('locked');
    // A new attempt gets a new token.
    const retry = run(late, { type: 'auth_started', purpose: 'unlock' });
    expect(retry.attempt?.token).toBe(2);
  });

  it('an unlock request consumes the automatic prompt', () => {
    const state = run(lockedReady(), { type: 'unlock_requested' });
    expect(state.autoPromptDue).toBe(false);
  });

  it('never starts in the background', () => {
    const state = run(lockedReady(), { type: 'background', at: T0 });
    expect(canStartAuthentication(state, 'unlock')).toBe(false);
  });
});

describe('background and foreground', () => {
  it('covers the app while in the background', () => {
    const state = run(unlocked(), { type: 'background', at: T0 });
    expect(lockAccess(state)).toBe('cover');
  });

  it('59,999 ms away keeps the session; 60,000 ms relocks', () => {
    const away = run(unlocked(), { type: 'background', at: T0 });
    const short = run(away, { type: 'foreground', at: after(59_999) });
    expect(lockAccess(short)).toBe('show');
    const long = run(away, { type: 'foreground', at: after(60_000) });
    expect(lockAccess(long)).toBe('locked');
    expect(long.autoPromptDue).toBe(true);
  });

  it('keeps the first background time across repeated background events', () => {
    const state = run(
      unlocked(),
      { type: 'background', at: T0 },
      { type: 'background', at: after(50_000) },
      { type: 'background', at: after(55_000) },
    );
    expect(state.backgroundAt).toEqual(T0);
    expect(
      lockAccess(run(state, { type: 'foreground', at: after(60_000) })),
    ).toBe('locked');
  });

  it('ignores repeated foreground events', () => {
    const state = unlocked();
    expect(run(state, { type: 'foreground', at: after(120_000) })).toBe(state);
  });

  it('relocks after a clock anomaly', () => {
    const away = run(unlocked(), { type: 'background', at: T0 });
    expect(
      lockAccess(run(away, { type: 'foreground', at: after(-5_000, 1_000) })),
    ).toBe('locked');
    expect(
      lockAccess(
        run(away, {
          type: 'foreground',
          at: { wallMs: Number.NaN, monoMs: 1 },
        }),
      ),
    ).toBe('locked');
  });

  it('a relock interrupts a running enable or disable authentication', () => {
    const state = run(
      unlocked(),
      { type: 'auth_started', purpose: 'disable' },
      { type: 'background', at: T0 },
      { type: 'foreground', at: after(60_000) },
    );
    expect(state.phase).toBe('locked');
    expect(state.attempt).toBeNull();
    expect(state.settled).toEqual({ token: 2, outcome: 'interrupted' });
    const late = run(state, { type: 'auth_result', token: 2, success: true });
    expect(late.phase).toBe('locked');
  });

  it('a locked app returning to the foreground does not prompt again', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'auth_result', token: 1, success: false, failure: 'cancelled' },
      { type: 'background', at: T0 },
      { type: 'foreground', at: after(120_000) },
    );
    expect(state.autoPromptDue).toBe(false);
  });
});

describe('authentication and the lifecycle', () => {
  it('a success received in the background is not applied there', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'background', at: T0 },
      { type: 'auth_result', token: 1, success: true },
    );
    expect(state.phase).toBe('locked');
    expect(lockAccess(state)).toBe('locked');
    expect(state.attempt?.succeeded).toBe(true);
  });

  it('it is applied on a prompt return within 60 seconds', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'background', at: T0 },
      { type: 'auth_result', token: 1, success: true },
      { type: 'foreground', at: after(5_000) },
    );
    expect(lockAccess(state)).toBe('show');
  });

  it('it is discarded after 60 seconds or more in the background', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'background', at: T0 },
      { type: 'auth_result', token: 1, success: true },
      { type: 'foreground', at: after(60_000) },
    );
    expect(lockAccess(state)).toBe('locked');
    expect(state.settled).toEqual({ token: 1, outcome: 'interrupted' });
  });

  it('a pending attempt is invalidated by a long background period', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'background', at: T0 },
      { type: 'foreground', at: after(90_000) },
    );
    expect(state.attempt).toBeNull();
    const late = run(state, { type: 'auth_result', token: 1, success: true });
    expect(lockAccess(late)).toBe('locked');
  });

  it('a short prompt-caused background keeps the attempt', () => {
    const state = run(
      lockedReady(),
      { type: 'auth_started', purpose: 'unlock' },
      { type: 'background', at: T0 },
      { type: 'foreground', at: after(3_000) },
    );
    expect(state.attempt?.token).toBe(1);
    expect(state.autoPromptDue).toBe(false);
    const done = run(state, { type: 'auth_result', token: 1, success: true });
    expect(lockAccess(done)).toBe('show');
  });
});

describe('screen protection', () => {
  it('losing protection while unlocked locks, without an automatic prompt', () => {
    const state = run(unlocked(), { type: 'privacy', state: 'off' });
    expect(lockAccess(state)).toBe('locked');
    expect(state.autoPromptDue).toBe(false);
  });

  it('turning the lock on opens only with protection confirmed', () => {
    const off = initialLockState('disabled', true, T0);
    const withPrivacy = run(
      off,
      { type: 'privacy', state: 'on' },
      { type: 'lock_enabled' },
    );
    expect(withPrivacy.phase).toBe('unlocked');
    expect(lockAccess(withPrivacy)).toBe('show');
    const without = run(off, { type: 'lock_enabled' });
    expect(without.phase).toBe('locked');
  });

  it('turning the lock off moves to disabled', () => {
    const state = run(unlocked(), { type: 'lock_disabled' });
    expect(state.phase).toBe('disabled');
    expect(lockAccess(run(state, { type: 'privacy', state: 'off' }))).toBe(
      'show',
    );
  });
});

describe('enable and disable authentication', () => {
  it('enable starts only from disabled, disable only from unlocked', () => {
    const off = initialLockState('disabled', true, T0);
    expect(canStartAuthentication(off, 'enable')).toBe(true);
    expect(canStartAuthentication(off, 'disable')).toBe(false);
    expect(canStartAuthentication(off, 'unlock')).toBe(false);
    const on = unlocked();
    expect(canStartAuthentication(on, 'disable')).toBe(true);
    expect(canStartAuthentication(on, 'enable')).toBe(false);
  });

  it('a successful enable authentication settles without changing the phase', () => {
    const state = run(
      initialLockState('disabled', true, T0),
      { type: 'auth_started', purpose: 'enable' },
      { type: 'auth_result', token: 1, success: true },
    );
    expect(state.phase).toBe('disabled');
    expect(state.settled).toEqual({ token: 1, outcome: 'success' });
  });
});

describe('lockNoticeMessage', () => {
  const codes: LockNoticeCode[] = [
    'cancelled',
    'lockout',
    'no_credential',
    'unavailable',
    'failed',
    'interrupted',
    'privacy_failed',
    'save_failed',
    'save_failed_privacy_on',
    'privacy_remove_failed',
  ];

  it('has a message for every purpose and code', () => {
    for (const purpose of ['unlock', 'enable', 'disable'] as const) {
      for (const code of codes) {
        expect(lockNoticeMessage({ purpose, code }).length).toBeGreaterThan(0);
      }
    }
  });

  it('says what state the lock is in after a failed change', () => {
    expect(lockNoticeMessage({ purpose: 'enable', code: 'cancelled' })).toBe(
      'App lock wasn’t turned on.',
    );
    expect(lockNoticeMessage({ purpose: 'disable', code: 'cancelled' })).toBe(
      'App lock is still on.',
    );
    expect(
      lockNoticeMessage({ purpose: 'enable', code: 'no_credential' }),
    ).toMatch(/Android Settings/);
    expect(lockNoticeMessage({ purpose: 'unlock', code: 'cancelled' })).toMatch(
      /still locked/,
    );
  });
});
