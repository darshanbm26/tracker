// About (docs/ARCHITECTURE.md, Section 9: "About (version, GitHub link,
// license)"; task T9.1). Pure: no React, no native modules.
//
// The version comes from the project configuration (app.json `version`,
// read through expo-constants by useAppInfo), never from Expo Go's own
// version. T9.2 is to write the release tag's version into that
// configuration before building, so About shows it without changes here.

export const APP_DESCRIPTION =
  'A private, local-first tracker for expenses, income, lending and budgets.';
export const DEVELOPER = 'Darshan B M';
export const LICENSE_NAME = 'MIT License';
export const COPYRIGHT = 'Copyright © 2026 Darshan B M';
export const REPOSITORY_URL = 'https://github.com/darshanbm26/tracker';

export const DEFAULT_APP_NAME = 'Tracker';
export const UNKNOWN_VERSION = 'Unknown';

// Semantic Versioning 2.0.0 (semver.org's reference expression).
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

// Longer values are refused rather than shown.
const MAX_VERSION_LENGTH = 64;
const MAX_NAME_LENGTH = 40;

export function isSemver(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_VERSION_LENGTH &&
    SEMVER.test(value)
  );
}

export type AppInfo = { name: string; version: string };

// The name and version to show, from the configuration (or null when it's
// missing): an invalid or missing version shows as "Unknown", an invalid
// or missing name as "Tracker".
export function appInfo(
  config: { name?: unknown; version?: unknown } | null | undefined,
): AppInfo {
  const name = typeof config?.name === 'string' ? config.name.trim() : '';
  return {
    name:
      name !== '' && Array.from(name).length <= MAX_NAME_LENGTH
        ? name
        : DEFAULT_APP_NAME,
    version: isSemver(config?.version) ? config.version : UNKNOWN_VERSION,
  };
}
