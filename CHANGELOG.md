# Changelog

All notable changes to Tracker are documented here.

This changelog records completed and verified project work. It does not replace `docs/ARCHITECTURE.md`, Git history, code review, or task acceptance criteria.

Each task entry records: task ID and title (from Section 13 of `docs/ARCHITECTURE.md`), actual completion date, files created/modified/deleted, summary of changes, important decisions and reasons, verification actually performed with results, commit hash (only once actually committed), and known issues or incomplete work.

## [Unreleased]

### T0.1 — Repository Hygiene

- **Status:** Implemented and verified locally; not yet committed (the owner commits manually).
- **Date:** 2026-12-22
- **Branch:** `feature/t0-1-repo-hygiene`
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
- **Pending:** Acceptance criterion "`git status` is clean after commit" can only be checked after the owner commits. Commit hash to be added once committed.
- **Notes:** Section 7.2 of `docs/ARCHITECTURE.md` has an inconsistent maximum amount (₹10,00,00,000 vs 1,000,000,000 paise). Not changed here; to be resolved before T1.1/T1.3.
