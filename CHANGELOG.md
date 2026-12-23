# Changelog

All notable changes to Tracker are documented here.

This changelog records completed and verified project work. It does not replace `docs/ARCHITECTURE.md`, Git history, code review, or task acceptance criteria.

Each task entry records: task ID and title (from Section 13 of `docs/ARCHITECTURE.md`), actual completion date, files created/modified/deleted, summary of changes, important decisions and reasons, verification actually performed with results, commit hash (only once actually committed), and known issues or incomplete work.

## [Unreleased]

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
- **Pending:**
  - Re-check these advisories when compatible Expo updates become available, and before any production release.
  - Commit hash to be added once the commit exists.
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
