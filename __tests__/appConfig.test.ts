/// <reference types="jest" />

// T9.2-F3: Android permissions in app.json.
//
// expo-screen-capture registers Activity.registerScreenCaptureCallback when
// its native module is created, which happens when src/hooks/useAppLock.ts is
// imported at startup. On Android 14+ that call needs the install-time
// permission DETECT_SCREEN_CAPTURE, declared by the library's own manifest.
// Blocking it (as v1.0.0 did) crashes the app before the first screen. The
// other six blocks keep storage, media, network, overlay and vibration out of
// the APK (T9.2, decisions D10 and D11). The release workflow checks the
// final APK holds exactly the required permissions.

const REQUIRED_AT_STARTUP = ['android.permission.DETECT_SCREEN_CAPTURE'];

const REQUIRED_BLOCKS = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.VIBRATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.INTERNET',
];

type AppConfig = { expo: { android?: { blockedPermissions?: unknown } } };

function permissionProblems(config: AppConfig): string[] {
  const blocked = config.expo.android?.blockedPermissions;
  if (!Array.isArray(blocked)) return ['android.blockedPermissions is missing'];
  const problems: string[] = [];
  for (const permission of REQUIRED_AT_STARTUP) {
    if (blocked.includes(permission)) problems.push(`${permission} is blocked`);
  }
  for (const permission of REQUIRED_BLOCKS) {
    if (!blocked.includes(permission)) {
      problems.push(`${permission} is not blocked`);
    }
  }
  return problems;
}

function withBlocked(config: AppConfig, blocked: unknown): AppConfig {
  return {
    expo: {
      ...config.expo,
      android: { ...config.expo.android, blockedPermissions: blocked },
    },
  };
}

const appJson = require('../app.json') as AppConfig;

describe('app.json Android permissions', () => {
  it('does not block a permission needed at startup, and keeps the six blocks', () => {
    expect(permissionProblems(appJson)).toEqual([]);
  });

  it('rejects the v1.0.0 configuration that blocked DETECT_SCREEN_CAPTURE', () => {
    const v100 = withBlocked(appJson, [
      ...REQUIRED_BLOCKS.slice(0, 5),
      'android.permission.DETECT_SCREEN_CAPTURE',
      'android.permission.INTERNET',
    ]);
    expect(permissionProblems(v100)).toEqual([
      'android.permission.DETECT_SCREEN_CAPTURE is blocked',
    ]);
  });

  it.each(REQUIRED_BLOCKS)(
    'rejects a configuration without the %s block',
    (permission) => {
      const config = withBlocked(
        appJson,
        REQUIRED_BLOCKS.filter((p) => p !== permission),
      );
      expect(permissionProblems(config)).toEqual([
        `${permission} is not blocked`,
      ]);
    },
  );

  it('rejects a configuration without blockedPermissions', () => {
    expect(permissionProblems(withBlocked(appJson, undefined))).toEqual([
      'android.blockedPermissions is missing',
    ]);
  });
});
