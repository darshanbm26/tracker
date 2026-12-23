# Changelog

All notable changes to Tracker are documented here.

This changelog records completed and verified project work. It does not replace `docs/ARCHITECTURE.md`, Git history, code review, or task acceptance criteria.

Each task entry records: task ID and title (from Section 13 of `docs/ARCHITECTURE.md`), actual completion date, files created/modified/deleted, summary of changes, important decisions and reasons, verification actually performed with results, commit hash (only once actually committed), and known issues or incomplete work.

## [Unreleased]

### T0.3 — Base navigation and theme

- **Status:** Completed. Both Section 13 acceptance criteria passed (owner-confirmed on the phone, before and after the dependency fix).
- **Date:** 2026-12-23
- **Branch:** `feature/t0-3-navigation-theme`
- **Files created:** `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/transactions.tsx`, `app/(tabs)/lending.tsx`, `app/(tabs)/settings.tsx`, `app/add.tsx`, `src/theme/colors.ts`, `src/theme/spacing.ts`, `src/theme/typography.ts`, `src/hooks/useTheme.ts`, `src/components/AddButton.tsx`
- **Files modified:** `package.json`, `package-lock.json`, `app.json`, `README.md` (status line and "Running the app" intro), `CHANGELOG.md`
- **Files deleted:** `App.tsx`, `index.ts` (replaced by the Expo Router entry point)
- **Changes:**
  - Entry point: `package.json` `main` changed from `index.ts` to `expo-router/entry`.
  - Root layout (`app/_layout.tsx`): a stack holding the tabs (no header) and `add` presented as a modal titled "Add"; wrapped in Expo Router's `ThemeProvider` with a navigation theme built from our colour tokens; `<StatusBar style="auto" />`.
  - Tabs (`app/(tabs)/_layout.tsx`): Expo Router's built-in JavaScript tabs (`expo-router/js-tabs`), in the order Home, Transactions, Lending, Settings, with Ionicons outline icons; active items use `accent`, inactive items use `textMuted`.
  - Placeholder screens show one line of muted text each. No data, business logic or database access.
  - `AddButton`: 56 dp round accent button with a + icon, `accessibilityLabel="Add transaction"`, shown only on Home and Transactions; opens `/add`. It is placed inside the screen content, above the tab bar and the system navigation.
  - Add modal (`app/add.tsx`): placeholder text and a **Close** button (`router.back()`, min 44 dp).
  - Theme tokens: `src/theme/colors.ts` (light and dark: background, surface, text, textMuted, border, accent, onAccent, credit, debit; `credit`/`debit` are reserved for amounts and not used yet), `spacing.ts` (8-pt grid; `minTouchTarget` 44), `typography.ts` (system font; body and button styles).
  - `src/hooks/useTheme.ts`: picks light or dark tokens from React Native's `useColorScheme()`; light if the system reports no preference.
  - `app.json`: `userInterfaceStyle` `light` → `automatic`; added `scheme: "tracker"` and the `expo-router` plugin (added by `npx expo install`). Name `Tracker`, slug `tracker` and package `com.darshanbm26.tracker` unchanged.
- **Dependencies added** (versions selected by `npx expo install` for SDK 58):
  - `expo-router` 58.1.2: routing, tabs, modal stack and navigation theming (Section 5).
  - `react-native-safe-area-context` 5.11.1, `react-native-screens` 4.31.0, `expo-linking` 58.0.18, `expo-constants` 58.0.16: required peers of `expo-router`.
  - `@expo/vector-icons` 15.1.1: Ionicons for the tab and + icons (Section 5; one icon set only).
  - `expo-system-ui` 58.0.7: makes `userInterfaceStyle` work in Android builds other than Expo Go.
  - npm also installed automatic peer packages: `@expo/metro-runtime` 58.0.19 (required peer of `expo-router`), plus `react-native-reanimated` 4.8.1, `react-native-gesture-handler` 3.5.1, `react-native-worklets` 0.14.3 and `react-dom` 19.3.1. The last four don't match the versions SDK 58 lists (4.7.1, ~3.3.0, 0.13.3, 19.3.0). They come from `expo-router`'s drawer and web support, and npm printed an `ERESOLVE overriding peer dependency` warning for `react-dom`. None of them is included in the Android bundle (see Verification). *Resolved later in T0.3:* all four are now pinned to the SDK 58 versions (see Dependency compatibility fix).
  - No existing package changed version and none was removed.
- **Decisions:**
  - Used `expo-router/js-tabs`; the `Tabs` export from `expo-router` is deprecated in this version.
  - Tab icons take their colour from the theme tokens based on focus, rather than from the tab bar's `ColorValue` (which allows `null` and numbers that Ionicons doesn't accept). This keeps strict types without casts.
  - Typed routes and a `@/` path alias were not enabled; imports are relative (owner decision).
  - `useTheme` lives in `src/hooks/` (owner decision).
  - The four placeholder screens repeat one small style block; a shared placeholder component would have been an extra file outside the approved scope.
- **Verification by Claude Code (2026-12-23):**
  - `npm run lint`: exit 0. `npm run typecheck`: exit 0 (after fixing a tab icon type error found by strict mode). `npm run format:check`: all matched files formatted.
  - `npx expo install --check`: "Dependencies are up to date".
  - `npx expo-doctor`: **19/20**. Failed check: "Missing peer dependency: expo-font, required by @expo/vector-icons … Your app may crash outside of Expo Go without this dependency." `expo-font` 58.0.12 is present through `expo`, so Expo Go is unaffected. *Historical, resolved:* fixed by the dependency compatibility fix below (Expo Doctor now 20/20).
  - `npx expo config --type introspect`: `userInterfaceStyle: 'automatic'`, `scheme: 'tracker'`, Android `uiMode` config change and `expo_system_ui_user_interface_style` resource present; name, slug and package unchanged.
  - `npx expo export --platform android`, output outside the repository: succeeded (Hermes bundle 2.6 MB). A source-map export lists 1,172 modules, including all 12 new project files, and no modules from `react-native-reanimated`, `react-native-gesture-handler`, `react-native-worklets`, `react-dom` or `react-native-drawer-layout`.
  - `npx expo start --tunnel`, run for 120 seconds: Metro started and reported waiting on an Expo tunnel URL; no errors. Stopped by the time limit.
  - `npm audit`: unchanged from T0.2 (13 entries from the same three advisories in `plist` and `minimatch`). No fix, downgrade or override performed.
  - `docs/ARCHITECTURE.md` SHA-256 unchanged; `CLAUDE.md`, `LICENSE`, `.gitignore`, `tsconfig.json` and the ESLint and Prettier configs unchanged. `git diff --check` clean. No secrets, tunnel URLs or data files among the new files.
- **`expo-font` attempt by Claude Code (2026-12-23, owner-approved): failed, nothing installed.** *Historical, resolved by the dependency compatibility fix below; not a current blocker.*
  - `npx expo install expo-font` (SDK version ~58.0.12) wrote `expo-font` to `package.json`, then its `npm install` step failed: `ERESOLVE could not resolve … While resolving: react-dom@19.3.1 … Found: react@19.3.0 … Conflicting peer dependency: react@19.3.1`. The lockfile was not changed.
  - `package.json` was restored to its state before the attempt, so it matches the lockfile again. No package versions changed.
  - Cause: the `react-dom` 19.3.1 that npm auto-installed earlier in T0.3 needs `react` ^19.3.1, but SDK 58 pins `react` 19.3.0.
  - Read-only checks: with the lockfile at that point, `npm install --dry-run` and `npm ci --dry-run` both failed with the same `ERESOLVE` error, so a fresh install of the branch would have failed (since resolved). The local `node_modules` stayed intact, so the app kept running on this machine.
  - Read-only checks: `expo-modules-autolinking` shows that a native Android build would link `react-native-reanimated` 4.8.1, `react-native-gesture-handler` 3.5.1 and `react-native-worklets` 0.14.3 (SDK 58 lists 4.7.1, ~3.3.0 and 0.13.3), although the app's JavaScript doesn't use them. This is a risk for the native build (T9.2), not for Expo Go.
  - Dry runs (no changes made) showed that both candidate fixes resolve: pinning all four auto-installed packages to the SDK 58 versions plus `expo-font`, or pinning only `react-dom` 19.3.0 plus `expo-font`.
  - Re-check after restoring `package.json`: lint, typecheck and format check pass; `npx expo install --check` "Dependencies are up to date"; `npx expo-doctor` still 19/20 (same `expo-font` warning); `npm audit` unchanged (13 entries); `git diff --check` clean; architecture checksum unchanged.
- **Dependency compatibility fix by Claude Code (2026-12-23, owner-approved Option A):**
  - Ran `npx expo install react-dom react-native-reanimated react-native-gesture-handler react-native-worklets expo-font`. It succeeded.
  - New direct dependencies at the SDK 58 versions from `expo/bundledNativeModules.json`: `expo-font` ~58.0.12 (58.0.12), `react-dom` 19.3.0, `react-native-reanimated` 4.7.1, `react-native-gesture-handler` ~3.3.0 (3.3.0), `react-native-worklets` 0.13.3.
  - Reasons: `expo-font` is a required native peer of `@expo/vector-icons`. The other four were already installed as automatic peers at non-SDK versions; pinning them fixes the `react-dom`/`react` conflict and aligns the native modules a future Android build would compile. They exist to lock versions only and must not be used to add features.
  - Lockfile: 4 version changes (`react-dom` 19.3.1 → 19.3.0, `react-native-reanimated` 4.8.1 → 4.7.1, `react-native-gesture-handler` 3.5.1 → 3.3.0, `react-native-worklets` 0.14.3 → 0.13.3); no packages added or removed; 5 packages lost npm's "peer" flag (metadata only). No other version changed.
  - `npx expo install` also added an `expo-font` entry to the `app.json` plugins. `app.json` was outside this step's approved scope, and the plugin does nothing without options (it only embeds custom fonts; the app uses the system font), so the entry was removed and `app.json` restored to its pre-step content. Expo Doctor passes without it.
  - No `--force`, `--legacy-peer-deps`, `npm audit fix` or dependency overrides used.
- **Verification by Claude Code after the fix (2026-12-23):**
  - `npm install --dry-run` and `npm ci --dry-run`: both succeed ("up to date").
  - Clean `npm ci` from copies of `package.json` and `package-lock.json` in a temporary folder outside the repository: 782 packages installed, exit 0, no peer-dependency warnings (only the known ESLint 9 deprecation notice); `npm ls --all` reports no invalid or missing packages. The repository's `node_modules` was not touched.
  - `npm run lint`: exit 0. `npm run typecheck`: exit 0. `npm run format:check`: all matched files formatted.
  - `npx expo-doctor`: **20/20 checks passed**. `npx expo install --check`: "Dependencies are up to date".
  - `npx expo export --platform android` (output outside the repository): succeeded; 1,172 modules including all 12 project files; still no modules from `react-native-reanimated`, `react-native-gesture-handler`, `react-native-worklets` or `react-dom`. The bundle file name (a content hash) is identical to the export before the fix, so the app's JavaScript bundle is unchanged.
  - `npm audit`: unchanged, 13 entries (11 high, 2 moderate) from the same three advisories in `plist` and `minimatch`.
  - `git diff --check` clean; `docs/ARCHITECTURE.md` SHA-256 unchanged.
- **Verification by the owner (2026-12-23, before the dependency fix):** tested on the owner's Android phone in Expo Go: **32/32 manual test cases passed**, covering app startup, all four tabs, the + button's visibility and behaviour, opening and closing the Add modal from Home and from Transactions, Android back navigation, light and dark themes, live system theme switching, status bar appearance, and general usability, alignment and stability. Both acceptance criteria were met in this run.
- **Verification by the owner (2026-12-23, after the dependency fix):** restarted the app with `npx expo start --tunnel --clear` and verified it on the owner's Android phone in Expo Go: **passed**. The 32/32 results above remain valid. **Both acceptance criteria passed.**
- **Known issues and follow-ups (not blockers for T0.3):**
  - Native-build consideration (T9.2): Android autolinking would compile `react-native-reanimated`, `react-native-gesture-handler` and `react-native-worklets` (now at SDK 58 versions) into the APK even though the app doesn't use them. Review their effect on build and APK size (target ≈ 20–30 MB) then.
  - Security: the 13 `npm audit` entries (three advisories in `plist` and `minimatch`) remain; re-check when compatible Expo updates are available and before any production release.
  - `eslint` 9.39.5 (the version Expo tooling selected) is marked deprecated by npm; the notice appears on install. Unchanged since T0.2.
- **Pending:** commit hash to be added once the commit exists.

### T0.2 — Create the Expo app in the existing repo

- **Status:** Completed. Both Section 13 acceptance criteria passed (see Verification).
- **Date:** 2026-12-23
- **Branch:** `feature/t0-2-expo-app`
- **Files created:** `package.json`, `package-lock.json`, `app.json`, `tsconfig.json`, `index.ts`, `App.tsx`, `assets/` (6 template PNGs), `eslint.config.js`, `.prettierrc.json`, `.prettierignore`
- **Files modified:** `.gitignore` (appended rules only), `README.md` (status line and "Running the app" section), `CHANGELOG.md`
- **Files deleted:** None. `docs/ARCHITECTURE.md`, `LICENSE` and `CLAUDE.md` unchanged.
- **Changes:**
  - Generated with `npx create-expo-app@latest tracker --template blank-typescript --no-install` (create-expo-app 5.0.0) in a scratch folder outside the repo, then copied only the approved files with no-overwrite copies, so T0.1 files were preserved.
  - Expo SDK 58: `expo` ~58.1.5, `expo-status-bar` ~58.0.6, `react` 19.3.0, `react-native` 0.88.2, `typescript` ~6.0.3, `@types/react` ~19.3.0 (all from the template).
  - `app.json`: name `Tracker`, slug `tracker`, `android.package` `com.darshanbm26.tracker`. Other template values left as generated.
  - Strict TypeScript: `tsconfig.json` extends `expo/tsconfig.base` with `"strict": true` (template default); added `typecheck` script (`tsc --noEmit`).
  - ESLint + Prettier: dev dependencies `eslint` 9.39.5, `eslint-config-expo` 58.0.4, `prettier` 3.10.3, `eslint-config-prettier` 10.2.0, versions chosen by `npx expo install`. Flat config uses Expo's config, then Prettier's to disable conflicting rules, and makes `@typescript-eslint/no-explicit-any` and `@typescript-eslint/no-unused-vars` errors for `.ts`/`.tsx` files (CLAUDE.md rules). Scripts: `lint`, `typecheck`, `format`, `format:check`.
  - `.prettierignore` excludes `docs/`, `*.md` and `package-lock.json`, so documentation is never reformatted.
  - `.gitignore`: appended `.metro-health-check*`, `expo-env.d.ts`, `*.tsbuildinfo`, `npm-debug.*`, `*.p8`, `*.p12`, `*.key`, `*.pem`. No existing line changed.
- **Decisions:**
  - Used the `blank-typescript` template, not `default`, because `default` includes expo-router, tabs and theming, which belong to T0.3.
  - Did not copy the template's `LICENSE` (0BSD; would replace MIT) or `gitignore` (would lose the data/secret/CSV-template rules).
  - Did not copy the generated `AGENTS.md` and `.claude/settings.json`: not approved, and `AGENTS.md` contradicts the architecture (routes in `src/app/`, EAS builds).
  - Moved `eslint-config-expo` from `dependencies` (where `expo install` placed it) to `devDependencies`, same version.
  - Kept the ESLint 9 version that Expo tooling selected, although npm marks it deprecated.
  - No `npm audit fix`, forced audit fix, dependency downgrade or dependency override was performed; any of these could break the SDK-aligned versions (see Security).
- **Verification by Claude Code (initial, 2026-12-23):**
  - Toolchain: Node v26.15.1 is the latest LTS ("Lithium") per nodejs.org/dist/index.json; `expo@58.1.5` engines allow `^26.0.0`, `react-native@0.88.2` allows `>= 26.0.0`. Expo's versions API lists SDK 58 as stable (not beta), with Android Expo Go client 58.0.7.
  - `npm run lint`: passed (exit 0, no output).
  - Lint rule probe via stdin (no file created): `any` and an unused variable both reported as errors.
  - `npm run typecheck`: passed (exit 0); `tsc --showConfig` shows `"strict": true`.
  - `npm run format:check`: "All matched files use Prettier code style!"
  - `npx expo-doctor`: 20/20 checks passed.
  - `npx expo config --type public`: name `Tracker`, slug `tracker`, sdkVersion `58.0.0`, android package `com.darshanbm26.tracker`.
  - `git check-ignore`: all T0.1 data/secret/build samples and the new patterns ignored; `docs/templates/*.csv` re-included; all T0.2 files trackable.
  - `docs/ARCHITECTURE.md` SHA-256 unchanged (`e24c3d09…236a`); `git diff --check` clean.
  - `npx expo start --tunnel`: failed. Expo SDK 58's default tunnel requires a logged-in Expo account ("Couldn't create a signed tunnel URL … not logged in to your Expo account").
- **Verification by the owner (2026-12-23):**
  - Ran `npx expo start --tunnel` after the environment fixes below: tunnel URL and QR code generated.
  - Scanned the QR code with Expo Go on the owner's Android phone; the app opened and showed the template placeholder text ("Open up App.tsx to start working on your app!"). **Acceptance criterion passed** (owner-confirmed; not observed by Claude Code).
- **Final verification by Claude Code (2026-12-23):**
  - `npm run lint`: exit 0, no problems. **Acceptance criterion passed.**
  - `npm run typecheck`: exit 0. `npm run format:check`: all matched files formatted. `npx expo-doctor`: 20/20 checks passed. `git diff --check`: clean.
  - `docs/ARCHITECTURE.md` SHA-256 unchanged; `LICENSE` and `CLAUDE.md` identical to the previous commit.
  - No secrets, credentials, tunnel URLs, IP addresses or data files among the files to be committed; all lockfile packages resolve from `registry.npmjs.org`.
- **Environment troubleshooting (owner, outside the repository; no project files changed):**
  - Logged in to the Expo CLI (`npx expo login`), which the SDK 58 default tunnel requires.
  - Tunnel hostnames failed to resolve (`getaddrinfo EAI_AGAIN`); the default Windows DNS resolver refused the lookups. Fixed by switching Windows to a public DNS resolver and restarting WSL.
  - Resolved a further Expo Go loading issue on the phone.
- **Security (`npm audit`, run by Claude Code, 2026-12-23):**
  - 13 entries (11 high, 2 moderate, 0 critical), identical with `--omit=dev`. They come from three advisories affecting two underlying packages; the other entries are Expo packages that depend on them.
    - `plist` 3.1.1 (high, GHSA-rwwr-mcmf-whxp: uncontrolled recursion in the binary plist parser), via `expo` → `@expo/config-plugins` → `xcode` → `simple-plist`. Used when generating iOS native projects.
    - `minimatch` 10.2.6 (moderate, GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4: glob-pattern denial of service and incorrect `escape()` output), via `expo` → `@expo/fingerprint`. Used when fingerprinting project files for native builds.
  - Assessment: both appear to have low exposure under the current Android-only, managed (Expo Go) development workflow, because they are mainly associated with Node-side build tooling rather than code in the app on the phone. They are not ruled out entirely.
  - No compatible fix was found within the installed Expo dependency ranges: the patched versions are outside the ranges `simple-plist` and `@expo/fingerprint` accept, and npm's only suggestion is downgrading to `expo@52`.
  - No `npm audit fix`, forced fix, downgrade or override was performed.
- **Commit:** `475e844` — `chore: create expo app with strict typescript, eslint and prettier`
- **Merge:** pull request #2, merge commit `7dacbf0` (2026-12-23), merged into `main`. Verified with read-only Git commands by Claude Code: `7dacbf0` has parents `e2087fe` and `475e844`, its tree is identical to `475e844`, and it is on `origin/main`.
- **Pending:**
  - Re-check these advisories when compatible Expo updates become available, and before any production release.
- **Notes:** `.expo/` and `node_modules/` are created locally and are ignored.

### T0.1 — Repository Hygiene

- **Status:** Completed. Committed, pushed and merged into `main`.
- **Date:** 2026-12-22 (implemented and committed); merged 2026-12-23
- **Branch:** `feature/t0-1-repo-hygiene`
- **Commit:** `06d4e40` — `chore: add repository hygiene and project documentation`
- **Merge:** pull request #1, merge commit `e2087fe`
- **Files created:** `.gitignore`, `LICENSE`, `README.md`, `CLAUDE.md`, `CHANGELOG.md`
- **Files modified:** None. `docs/ARCHITECTURE.md` was already committed and left unchanged.
- **Changes:**
  - `.gitignore`: exactly the Section 10 patterns, plus `!docs/templates/**/*.csv` so import templates stay trackable.
  - `LICENSE`: standard MIT License, © 2026 Darshan B M (decision D12).
  - `README.md`: description, planned v1 capabilities, stack, dev environment and high-level architecture. States that the app isn't runnable yet and that `npx expo start --tunnel` applies only after T0.2.
  - `CLAUDE.md`: short pointer to `docs/ARCHITECTURE.md` with the Section 14 rules.
  - `CHANGELOG.md`: this file.
- **Decisions:**
  - `CHANGELOG.md` added to T0.1 as an owner-approved scope extension.
  - `CLAUDE.md` gained one owner-approved rule beyond Section 14: update `CHANGELOG.md` with actual, verified work after every task.
  - `.env*` also ignores `.env.example`; kept as written in Section 10.
- **Verification:**
  - `git check-ignore --no-index -v -n` on sample paths: all data/secret/build samples ignored (`*.db`, `*.sqlite`, `*.sqlite3`, `*.sqlite-journal`, `*.trkbak`, `*.xlsx`, `*.csv` at root and in `docs/`, `.env`, `.env.local`, `.env.example`, `*.keystore`, `*.jks`, `credentials.json`, `node_modules/`, `.expo/`, `android/`, `ios/`, `dist/`). `docs/templates/import-template.csv` and `docs/templates/sub/a.csv` not ignored. `docs/ARCHITECTURE.md`, the five new files, and sample `app/`, `src/`, `drizzle/` paths not ignored.
  - `docs/ARCHITECTURE.md` SHA-256 identical before and after; `git diff --quiet HEAD -- docs/ARCHITECTURE.md` reports no change.
  - `git status`: only the five new files are untracked; no data, backup or secret files present.
  - No lint or test tooling exists yet, so none was run.
  - After the merge, checked with read-only Git commands by Claude Code (2026-12-23): `06d4e40` is an ancestor of `origin/main`, and `e2087fe` is the merge commit (parents `61ccb48` and `06d4e40`). The merged tree contains only `.gitignore`, `CHANGELOG.md`, `CLAUDE.md`, `LICENSE`, `README.md` and `docs/ARCHITECTURE.md`; no data, backup or secret files are tracked.
  - Acceptance criterion "`git status` is clean after commit": passed. `git status` reported a clean working tree on a branch created from `e2087fe`, at the start of T0.2 (2026-12-23).
- **Notes:** Section 7.2 of `docs/ARCHITECTURE.md` has an inconsistent maximum amount (₹10,00,00,000 vs 1,000,000,000 paise). Not changed here; to be resolved before T1.1/T1.3.
