// Release versioning for the GitHub Actions release workflow
// (.github/workflows/release.yml). Development tool only: not part of the app
// bundle. Node built-ins only.
//
// Section 12 of docs/ARCHITECTURE.md: the app version comes from the Git tag
// (vMAJOR.MINOR.PATCH) and the Android versionCode is the GitHub Actions run
// number. The committed app.json keeps its development version; this script
// changes only the runner's working copy, which is never committed.
//
// Commands:
//
//   node scripts/release/set-version.mjs apply <tag> <versionCode> [app.json]
//     Checks the tag and versionCode, then writes expo.version and
//     expo.android.versionCode into app.json (default: ./app.json). No other
//     value changes (the file is rewritten as 2-space JSON).
//
//   node scripts/release/set-version.mjs asset-name <tag> <versionCode>
//     Prints the release APK file name, for example
//     tracker-v1.0.0-build12-arm64-v8a.apk.
//
//   node scripts/release/set-version.mjs check-order <tag> <versionCode> \
//       <releases.json> [--exclude-id <releaseId>] [--published-only]
//     Reads the repository's releases (the output of
//     `gh api --paginate --slurp repos/OWNER/REPO/releases`) and fails unless
//     publishing <tag> with <versionCode> keeps both orders increasing:
//       - no other draft exists (unless --published-only, used where the token
//         can't list drafts), and no release of any kind exists for <tag>;
//       - every published release has a stable vX.Y.Z tag and exactly one
//         Tracker APK whose name records its versionCode; otherwise the
//         previous versionCode can't be known, and the check fails closed;
//       - <tag> is newer (SemVer) than every published release, and
//         <versionCode> is greater than every published versionCode.
//     --exclude-id skips this run's own draft. On success it prints one JSON
//     line per published release ({tag, version, versionCode, assetName,
//     assetId, digest}) so the workflow can confirm each versionCode from the
//     APK itself.

import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// Stable SemVer only: no pre-release or build suffix, no leading zeros.
const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

// Android's largest allowed versionCode.
export const MAX_VERSION_CODE = 2100000000;

const ABI = 'arm64-v8a';
const ASSET =
  /^tracker-v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-build([1-9]\d*)-arm64-v8a\.apk$/;

export class ReleaseError extends Error {}

export function parseTag(tag) {
  const match = typeof tag === 'string' ? TAG.exec(tag) : null;
  if (!match) {
    throw new ReleaseError(
      `"${String(tag)}" is not a stable release tag of the form vMAJOR.MINOR.PATCH (for example v1.0.0).`,
    );
  }
  const parts = match.slice(1).map(Number);
  if (!parts.every(Number.isSafeInteger)) {
    throw new ReleaseError(`"${tag}" has a version number that is too large.`);
  }
  return { version: tag.slice(1), parts };
}

export function parseVersionCode(value) {
  const text = String(value);
  if (!/^[1-9]\d{0,9}$/.test(text) || Number(text) > MAX_VERSION_CODE) {
    throw new ReleaseError(
      `"${text}" is not a valid Android versionCode (a whole number from 1 to ${MAX_VERSION_CODE}).`,
    );
  }
  return Number(text);
}

export function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

export function assetName(tag, versionCode) {
  const { version } = parseTag(tag);
  return `tracker-v${version}-build${parseVersionCode(versionCode)}-${ABI}.apk`;
}

// Returns the new app.json text. Only expo.version and
// expo.android.versionCode change; everything else, including key order, is
// kept.
export function applyVersion(appJsonText, tag, versionCode) {
  const { version } = parseTag(tag);
  const code = parseVersionCode(versionCode);
  let config;
  try {
    config = JSON.parse(appJsonText);
  } catch {
    throw new ReleaseError('app.json is not valid JSON.');
  }
  const expo = config?.expo;
  if (
    !expo ||
    typeof expo !== 'object' ||
    !expo.android ||
    typeof expo.android !== 'object'
  ) {
    throw new ReleaseError('app.json has no expo.android section.');
  }
  expo.version = version;
  expo.android.versionCode = code;
  return `${JSON.stringify(config, null, 2)}\n`;
}

// The releases API output: one array, or (with --slurp) an array of pages.
export function parseReleases(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ReleaseError('The release list is not valid JSON.');
  }
  if (!Array.isArray(data))
    throw new ReleaseError('The release list is not an array.');
  const releases = data.every(Array.isArray) ? data.flat() : data;
  for (const release of releases) {
    if (
      !release ||
      typeof release !== 'object' ||
      !Number.isSafeInteger(release.id) ||
      typeof release.tag_name !== 'string' ||
      typeof release.draft !== 'boolean' ||
      !Array.isArray(release.assets)
    ) {
      throw new ReleaseError(
        'The release list has an entry in an unexpected format.',
      );
    }
  }
  return releases;
}

export function checkOrder({
  tag,
  versionCode,
  releases,
  excludeId = null,
  publishedOnly = false,
}) {
  const candidate = parseTag(tag);
  const code = parseVersionCode(versionCode);
  const published = [];
  for (const release of releases) {
    if (excludeId !== null && release.id === excludeId) continue;
    if (release.tag_name === tag) {
      throw new ReleaseError(
        `A ${release.draft ? 'draft ' : ''}release for ${tag} already exists. Published releases are never replaced; use a new patch version.`,
      );
    }
    if (release.draft) {
      if (publishedOnly) continue;
      throw new ReleaseError(
        `A draft release exists (tag "${release.tag_name}"). Publish or delete it deliberately before releasing.`,
      );
    }
    let previous;
    try {
      previous = parseTag(release.tag_name);
    } catch {
      throw new ReleaseError(
        `The published release "${release.tag_name}" doesn't have a stable vX.Y.Z tag, so release order can't be checked.`,
      );
    }
    const apks = release.assets.filter(
      (asset) =>
        typeof asset?.name === 'string' &&
        asset.name.toLowerCase().endsWith('.apk'),
    );
    const match = apks.length === 1 ? ASSET.exec(apks[0].name) : null;
    if (
      !match ||
      match[1] !== previous.version ||
      apks[0].state !== 'uploaded'
    ) {
      throw new ReleaseError(
        `The published release ${release.tag_name} doesn't have exactly one uploaded Tracker APK named with its versionCode, so its versionCode can't be determined.`,
      );
    }
    published.push({
      tag: release.tag_name,
      version: previous.version,
      parts: previous.parts,
      versionCode: Number(match[2]),
      assetName: apks[0].name,
      assetId: apks[0].id ?? null,
      digest: typeof apks[0].digest === 'string' ? apks[0].digest : null,
    });
  }
  for (const previous of published) {
    if (compareVersions(candidate.parts, previous.parts) <= 0) {
      throw new ReleaseError(
        `${tag} is not newer than the published release ${previous.tag}.`,
      );
    }
    if (code <= previous.versionCode) {
      throw new ReleaseError(
        `versionCode ${code} is not greater than ${previous.versionCode}, used by the published release ${previous.tag}. Push a new patch tag so a new workflow run gets a higher run number.`,
      );
    }
  }
  return published.map(
    ({ tag: t, version, versionCode: v, assetName: a, assetId, digest }) => ({
      tag: t,
      version,
      versionCode: v,
      assetName: a,
      assetId,
      digest,
    }),
  );
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'apply' && (rest.length === 2 || rest.length === 3)) {
    const [tag, versionCode, file = 'app.json'] = rest;
    writeFileSync(
      file,
      applyVersion(readFileSync(file, 'utf8'), tag, versionCode),
    );
    process.stdout.write(
      `app.json: version ${parseTag(tag).version}, versionCode ${parseVersionCode(versionCode)}\n`,
    );
    return;
  }
  if (command === 'asset-name' && rest.length === 2) {
    process.stdout.write(`${assetName(rest[0], rest[1])}\n`);
    return;
  }
  if (command === 'check-order' && rest.length >= 3) {
    const [tag, versionCode, file, ...options] = rest;
    let excludeId = null;
    let publishedOnly = false;
    for (let i = 0; i < options.length; i += 1) {
      if (
        options[i] === '--exclude-id' &&
        /^[1-9]\d*$/.test(options[i + 1] ?? '')
      ) {
        excludeId = Number(options[i + 1]);
        i += 1;
      } else if (options[i] === '--published-only') {
        publishedOnly = true;
      } else {
        throw new ReleaseError(`Unknown option "${options[i]}".`);
      }
    }
    const published = checkOrder({
      tag,
      versionCode,
      releases: parseReleases(readFileSync(file, 'utf8')),
      excludeId,
      publishedOnly,
    });
    for (const entry of published)
      process.stdout.write(`${JSON.stringify(entry)}\n`);
    return;
  }
  throw new ReleaseError(
    'Usage: set-version.mjs apply <tag> <versionCode> [app.json] | asset-name <tag> <versionCode> | check-order <tag> <versionCode> <releases.json> [--exclude-id <id>] [--published-only]',
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `set-version: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
