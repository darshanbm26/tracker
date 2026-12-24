/// <reference types="jest" />

// T9.1: About's name and version (src/lib/about.ts) and the configuration
// they come from.

import {
  APP_DESCRIPTION,
  appInfo,
  COPYRIGHT,
  DEFAULT_APP_NAME,
  DEVELOPER,
  isSemver,
  LICENSE_NAME,
  REPOSITORY_URL,
  UNKNOWN_VERSION,
} from '../src/lib/about';

describe('isSemver', () => {
  it.each([
    '1.0.0',
    '0.0.1',
    '1.0.1',
    '10.20.30',
    '1.0.0-rc.1',
    '1.0.0-alpha.beta-2',
    '1.0.0+build.7',
    '1.0.0-rc.1+sha.4a14558',
  ])('accepts %j', (version) => {
    expect(isSemver(version)).toBe(true);
  });

  it.each([
    '',
    'v1.0.0',
    '1.0',
    '1',
    '01.0.0',
    '1.00.0',
    '1.0.0-',
    '1.0.0+',
    '1.0.0-01',
    ' 1.0.0',
    '1.0.0 ',
    '1.0.0\n',
    '1.0.0.0',
    'latest',
    `1.0.0-${'a'.repeat(60)}`,
  ])('refuses %j', (version) => {
    expect(isSemver(version)).toBe(false);
  });

  it.each([undefined, null, 1, 1.0, {}, ['1.0.0']])(
    'refuses the non-string %p',
    (value) => {
      expect(isSemver(value)).toBe(false);
    },
  );
});

describe('appInfo', () => {
  it('uses the configured name and version', () => {
    expect(appInfo({ name: 'Tracker', version: '1.0.1' })).toEqual({
      name: 'Tracker',
      version: '1.0.1',
    });
  });

  it('shows Unknown for a missing or invalid version', () => {
    for (const config of [
      null,
      undefined,
      {},
      { version: '' },
      { version: 'v1.0.0' },
      { version: 100 },
    ]) {
      expect(appInfo(config).version).toBe(UNKNOWN_VERSION);
    }
  });

  it('falls back to Tracker for a missing, blank or overlong name', () => {
    for (const name of [undefined, '', '   ', 7, 'x'.repeat(41)]) {
      expect(appInfo({ name, version: '1.0.0' }).name).toBe(DEFAULT_APP_NAME);
    }
    expect(appInfo({ name: '  Tracker  ' }).name).toBe('Tracker');
  });
});

describe('About text', () => {
  it('is the approved text', () => {
    expect(APP_DESCRIPTION).toBe(
      'A private, local-first tracker for expenses, income, lending and budgets.',
    );
    expect(DEVELOPER).toBe('Darshan B M');
    expect(LICENSE_NAME).toBe('MIT License');
    expect(COPYRIGHT).toBe('Copyright © 2026 Darshan B M');
    expect(REPOSITORY_URL).toBe('https://github.com/darshanbm26/tracker');
  });
});

describe('the project configuration About reads', () => {
  // app.json is the single source of the version; T9.2 is to set it from
  // the release tag.
  const { expo } = require('../app.json') as {
    expo: { name: string; version: string };
  };

  it('is a valid name and version', () => {
    expect(appInfo(expo)).toEqual({ name: 'Tracker', version: expo.version });
    expect(isSemver(expo.version)).toBe(true);
  });
});
