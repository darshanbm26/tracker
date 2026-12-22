---
title: "Tracker — Architecture & Build Plan (v1)"
subtitle: "Personal expense, income & lending tracker · Expo + TypeScript · local-first"
author: "Darshan B M (github.com/darshanbm26/tracker)"
date: "22 December 2026"
---

# 1. How to use this document

This is the single source of truth for building **Tracker v1**. It is written to be handed to an AI assistant (ChatGPT to draft prompts, Claude Code to write code).

- Every prompt should implement **one task** from Section 13, and nothing more.
- Every task has **acceptance criteria**. A task is done only when every criterion is checked by hand.
- If a prompt or generated code contradicts this document, **this document wins**. Change the document deliberately first, then the code.
- Commit this file to the repo as `docs/ARCHITECTURE.md` and keep a short `CLAUDE.md` at the repo root that points to it (Section 14).

# 2. Product summary

**What it is:** a minimalist Android app to log every credit (money in) and debit (money out) in a few seconds, with user-defined categories, a user-defined salary cycle, lending tracking, budgets, and export.

**Who it's for:** first the owner (daily personal use), designed so any user could use it. Not published on the Play Store in v1; distributed as an APK through GitHub Releases.

**Design principles**

1. **Fast entry first.** Logging a transaction must take under 5 seconds.
2. **Local-first and private.** All data lives on the phone. Nothing leaves the device except files the user explicitly exports or backs up.
3. **Minimal and aesthetic.** Few screens, lots of whitespace, one accent colour, no clutter.
4. **Correct money maths.** Amounts are integers in paise. No floating point anywhere.
5. **Sync-ready data model.** Cloud sync is a later phase, but the schema is designed for it from day one.

**Explicit non-goals for v1:** cloud sync, login/accounts, investments, charts, AI features, SMS reading, iOS, Play Store, multi-currency.

# 3. Decisions log (with reasons)

| # | Decision | Reason |
|---|---|---|
| D1 | Expo (React Native) + TypeScript | Fastest path to a real Android app; TypeScript also covers the future website and cloud client, so the whole project uses only two languages (TypeScript + Python for AI). |
| D2 | SQLite on the device (`expo-sqlite`) + Drizzle ORM | Free, offline, private; typed queries and migrations. |
| D3 | No cloud database in v1 | Avoids login, server security and cost. Cloud sync is planned for a later phase as *sync*, not a replacement for local storage. |
| D4 | Amounts stored as integer paise | ₹75.36 → `7536`. Prevents rounding errors. |
| D5 | UUID primary keys, `created_at` / `updated_at` / `deleted_at` on every table | Lets future sync merge data from several devices without ID clashes; soft deletes can sync. |
| D6 | Categories are user-defined, typed credit/debit/both, and archived rather than hard-deleted when used | Users create their own; old transactions must never lose their category. |
| D7 | User-defined salary cycle start day, with history | Reports follow the user's real month (e.g. 10th→10th). Changing the day applies going forward only. |
| D8 | Lending is a separate feature, not an expense category | Lending ₹1,500 is not spending; it is money owed back. |
| D9 | Development in WSL Ubuntu, preview on a real phone with Expo Go (tunnel mode) | Dev laptop has ~6 GB RAM; Android Studio and the emulator are not used. |
| D10 | APK built in the cloud by GitHub Actions, published to GitHub Releases on version tags | Avoids heavy local Gradle builds; gives a public download link. |
| D11 | Public GitHub repo; no personal data or secrets ever committed | Portfolio value without privacy risk. |
| D12 | License: MIT unless the owner decides otherwise before the first commit | Standard for portfolio projects. (Owner to confirm.) |
| D13 | Database-file encryption (SQLCipher) deferred to v1.x | It needs a development build and does not work in Expo Go. v1 relies on Android's app sandbox, device encryption and the in-app lock. |

# 4. Development environment

| Item | Value |
|---|---|
| OS | Windows laptop, development inside **WSL 2 Ubuntu** |
| WSL limits | `.wslconfig`: memory=3GB, processors=4, swap=4GB, autoMemoryReclaim=gradual |
| Project path | `/home/darshan/projects/tracker` (**never** under `/mnt/c/...`) |
| Node.js | Installed **inside Ubuntu via nvm**, current LTS. Do not use the Windows Node from inside WSL. |
| Editor | VS Code with the WSL extension (status bar shows "WSL: Ubuntu") |
| Git | SSH key auth to GitHub; noreply commit email |
| Preview | Expo Go on the Android phone, started with `npx expo start --tunnel` |
| Not used | Android Studio, Android emulator, local release builds |

**Constraints AI assistants must respect:** low RAM. Avoid heavy dependencies, don't add an emulator workflow, and keep the dependency list short.

# 5. Tech stack

Use the versions that `create-expo-app` installs for the current Expo SDK. Don't pin versions from memory.

| Concern | Choice |
|---|---|
| Framework | Expo (managed workflow) + React Native + TypeScript (strict) |
| Navigation | expo-router (file-based) |
| Database | expo-sqlite + drizzle-orm (with drizzle-kit for migrations, `useMigrations` on startup) |
| IDs | `expo-crypto` `randomUUID()` |
| State | React state + small hooks; add Zustand only if prop-drilling becomes painful |
| App lock | expo-local-authentication (biometric with device PIN fallback) |
| Secure values | expo-secure-store |
| Files / sharing | expo-file-system, expo-sharing, expo-document-picker |
| Backup encryption | Pure-JS crypto that works in Expo Go (e.g. `@noble/ciphers` AES-GCM + `@noble/hashes` scrypt/PBKDF2 for the passphrase) |
| Export | CSV (built in) and .xlsx via SheetJS (install from SheetJS's official instructions; the npm registry copy is outdated) |
| Icons | `@expo/vector-icons` (one icon set only) |
| Tests | Jest (`jest-expo` preset) for pure logic: money, cycles, balances |
| Lint / format | ESLint + Prettier |

# 6. Architecture

All of it runs on the phone. Only two things can leave the device: a backup or export file the user explicitly shares, and (in v3 only) the text of a single transaction sent to an AI service.

```
┌────────────────────── Android phone ───────────────────────┐
│  App lock (biometric) on open                              │
│                                                            │
│  Screens (expo-router)   Home · Add · Transactions ·       │
│                          Lending · Categories · Settings   │
│           │                                                │
│  Hooks / logic           totals, cycle maths, budgets,     │
│                          lending balances, validation      │
│           │                                                │
│  Repositories            one module per table; the ONLY    │
│  (Drizzle)               code allowed to touch the DB      │
│           │                                                │
│  SQLite file             tracker.db (app sandbox)          │
└───────────┬────────────────────────────────────────────────┘
            │ user-triggered only
            ▼
   Encrypted backup file / CSV / XLSX → share sheet → Google Drive, etc.
```

**Layer rules**

- Screens never import Drizzle or SQL directly. They call hooks.
- Hooks call repositories and pure logic functions.
- Pure logic (`src/lib/`) has no React and no DB imports, so it can be unit-tested.
- All money formatting and parsing goes through `src/lib/money.ts`.
- All cycle maths goes through `src/lib/cycle.ts`.

## 6.1 Folder structure

```
tracker/
├─ app/                      # expo-router screens
│  ├─ _layout.tsx            # root: DB migrations, app lock gate, theme
│  ├─ (tabs)/
│  │  ├─ _layout.tsx         # bottom tabs
│  │  ├─ index.tsx           # Home (cycle summary)
│  │  ├─ transactions.tsx
│  │  ├─ lending.tsx
│  │  └─ settings.tsx
│  ├─ add.tsx                # quick add (modal)
│  ├─ transaction/[id].tsx   # edit
│  ├─ categories/index.tsx
│  ├─ categories/[id].tsx    # create / edit
│  ├─ people/[id].tsx        # person ledger
│  └─ budgets.tsx
├─ src/
│  ├─ db/
│  │  ├─ client.ts           # opens SQLite, exports drizzle instance
│  │  ├─ schema.ts           # all tables
│  │  ├─ seed.ts             # default categories (first launch only)
│  │  └─ repositories/       # categories.ts, transactions.ts, people.ts, lending.ts, budgets.ts, settings.ts
│  ├─ lib/                   # money.ts, cycle.ts, dates.ts, lending.ts, budget.ts, csv.ts, backup.ts
│  ├─ hooks/                 # useCycleSummary.ts, useCategories.ts, ...
│  ├─ components/            # AmountInput, CategoryPicker, TxRow, Card, EmptyState, ...
│  └─ theme/                 # colors.ts, spacing.ts, typography.ts
├─ drizzle/                  # generated migrations (committed)
├─ __tests__/                # unit tests for src/lib
├─ docs/ARCHITECTURE.md      # this document
├─ CLAUDE.md
├─ .github/workflows/release.yml
├─ app.json / app.config.ts
├─ .gitignore  LICENSE  README.md
```

# 7. Data model

Conventions for **every** table:

- `id` TEXT primary key (UUID v4)
- `created_at`, `updated_at` INTEGER (Unix epoch milliseconds)
- `deleted_at` INTEGER NULL (soft delete; all normal queries filter `deleted_at IS NULL`)
- Money columns are INTEGER paise, always > 0. Direction is stored in a separate `type` or `direction` column, never as a negative amount.

## 7.1 categories

| Column | Type | Notes |
|---|---|---|
| name | TEXT | required, 1–30 chars, unique among non-deleted categories of the same type (case-insensitive) |
| type | TEXT | `credit` \| `debit` \| `both` |
| color | TEXT | hex from a fixed palette |
| icon | TEXT | icon name from the chosen icon set |
| sort_order | INTEGER | for user reordering |
| is_archived | INTEGER (0/1) | archived categories are hidden from pickers but kept for history |

**Default seed (first launch only, all editable):**

- Credit: Salary, Scholarship, Family support, Refund, Cashback, Other income
- Debit: Rent, Food – daily, Food – outside, Groceries, Family, Medical, Travel, Shopping, Bills & recharge, Small UPI, Other

## 7.2 transactions

| Column | Type | Notes |
|---|---|---|
| type | TEXT | `credit` \| `debit` |
| amount_paise | INTEGER | > 0, max 10,00,00,000 rupees (1,000,000,000 paise) |
| category_id | TEXT FK → categories.id | required; the category's type must be compatible (`both` or the same type) |
| occurred_at | INTEGER | epoch ms of when it happened (user can change the date) |
| note | TEXT NULL | max 200 chars |
| payment_mode | TEXT | `upi` \| `cash` \| `card` \| `bank` \| `other` (default `upi`) |
| linked_transaction_id | TEXT NULL FK → transactions.id | for refunds: a credit linked to the original debit |

**Refund rule:** a refund is a `credit` with `linked_transaction_id` set and the **same category** as the original debit. In reports it reduces that debit category's spend (net spend), and it doesn't count as income.

## 7.3 people

| Column | Type | Notes |
|---|---|---|
| name | TEXT | required, 1–40 chars |
| note | TEXT NULL | optional |

## 7.4 lending_entries

| Column | Type | Notes |
|---|---|---|
| person_id | TEXT FK → people.id | required |
| direction | TEXT | `lent` \| `received_back` \| `borrowed` \| `paid_back` |
| amount_paise | INTEGER | > 0 |
| occurred_at | INTEGER | epoch ms |
| note | TEXT NULL | max 200 chars |

**Balance per person** = (lent − received_back) − (borrowed − paid_back).
Positive means the person owes the user; negative means the user owes the person. Lending entries are **not** income or expense and never appear in category reports. Home shows them separately as "Lent out" and "Borrowed".

## 7.5 budgets

| Column | Type | Notes |
|---|---|---|
| category_id | TEXT FK | debit or both categories only; one active budget per category |
| amount_paise | INTEGER | > 0; applies to every cycle |
| is_active | INTEGER (0/1) | |

Alerts: show a warning state at **≥ 80%** and an over-budget state at **≥ 100%** of the cycle's net spend for that category.

## 7.6 cycle_settings (history of the salary cycle)

| Column | Type | Notes |
|---|---|---|
| start_day | INTEGER | 1–31 |
| effective_from | INTEGER | epoch ms (start of the local day) from which this rule applies |

On first launch, insert `start_day = 1` (calendar month) with `effective_from = 0`. The onboarding screen asks the user to change it.

## 7.7 app_settings (key–value)

Keys: `theme` (`system`/`light`/`dark`), `app_lock_enabled` (`0`/`1`), `last_backup_at`, `onboarding_done`, `currency` (fixed `INR` in v1).

# 8. Business rules

## 8.1 Money (`src/lib/money.ts`)

- `parseRupeesToPaise("75.36") → 7536`. Accepts up to 2 decimals; rejects negatives, letters, and more than 2 decimals.
- `formatPaise(7536) → "₹75.36"`, `formatPaise(1050000) → "₹10,500"` (Indian digit grouping; hide `.00`).
- Never use floating-point arithmetic on amounts. Sums are integer additions.

## 8.2 Salary cycle (`src/lib/cycle.ts`)

- Given a date and the start day `d` in effect for that date, the cycle starts on day `d` of the month. If the month has fewer days than `d`, it starts on the **last day** of that month (e.g. d=31 → 28/29 Feb).
- A cycle runs from its start (00:00 local) up to, but not including, the next cycle start.
- Cycle label: `"10 Nov – 9 Dec"`.
- Changing the start day inserts a new `cycle_settings` row with `effective_from = start of today`. Past cycles keep using the rule that was in effect for them.
- Edge case: the cycle that contains the change date runs from its old start to the first new-rule start after the change.
- Must be covered by unit tests: d=1, d=10, d=31 across Feb (leap and non-leap), the change of rule in the middle of a month, and year boundaries.

## 8.3 Categories

- A category used by any transaction or budget cannot be hard-deleted; the UI offers **Archive** instead. Unused categories can be deleted (soft delete).
- Archived categories still show their name and colour on old transactions.
- The picker on the Add screen shows only non-archived categories that match the selected type (credit/debit, plus `both`), in `sort_order`.

## 8.4 Validation

- Amount required and > 0; category required; date not more than 1 day in the future.
- Inline errors under the field; the Save button is disabled until the form is valid.

## 8.5 Cycle summary (Home)

For the current cycle: total credits (excluding refunds), total debits (net of refunds), net = credits − debits, spend by category (sorted descending), budget status per budgeted category, lending totals (lent out and owed to others).

# 9. Screens (v1)

**Navigation:** bottom tabs **Home · Transactions · Lending · Settings**, and a floating **+** button on Home and Transactions that opens **Add** as a modal.

| Screen | Contents |
|---|---|
| Onboarding (first launch) | 2 steps: choose the cycle start day (1–31, default 1), optionally enable the app lock. Can be skipped. |
| Home | Cycle label with ‹ › to move between cycles; Credits / Debits / Net cards; spend-by-category list with thin progress bars (budget %); lending summary; recent 5 transactions. |
| Add (modal) | Big amount input with a numeric keypad, Credit/Debit toggle, category chips (filtered by type), date (default today), payment mode, optional note, Save. Remembers the last-used type. |
| Transactions | List grouped by date, with a running daily total; search by note; filters by type, category, date range and payment mode; tap to edit; swipe or long-press to delete with an undo snackbar. |
| Edit transaction | Same form as Add, plus Delete and "Add refund" (creates a linked credit). |
| Categories | Two sections (Credit / Debit; `both` appears in both); create, edit name/colour/icon/type, reorder, archive/unarchive, delete if unused. |
| Lending | People list with their balance (green = they owe you, red = you owe them); total owed to you / by you; add person. |
| Person ledger | All entries for one person; add an entry (lent / received back / borrowed / paid back); balance at the top. |
| Budgets | List of budgets with this cycle's progress; add or edit a budget per debit category. |
| Settings | Cycle start day; Categories; Budgets; App lock on/off; Theme; Export (CSV / XLSX, choose a cycle or date range); Backup now / Restore; Import from template; About (version, GitHub link, license). |

## 9.1 Visual design (minimalist)

- Neutral background (off-white light / near-black dark), **one accent colour**, green for credits and muted red for debits only on amounts.
- System font; amounts in a larger weight; generous spacing (8-pt grid).
- Cards with subtle borders, no heavy shadows or gradients.
- Light and dark themes (follow the system by default).
- Empty states with one line of guidance and one action button.
- Touch targets ≥ 44 pt; supports Android font scaling.

# 10. Security & privacy

- **App lock:** when enabled, require biometric or device PIN on cold start and after 60 seconds in the background.
- **Never store:** bank account numbers, card numbers, UPI PINs, passwords or OTPs. Notes are free text, so show a hint on the note field: "Don't save PINs or card numbers here."
- **Backups:** JSON export of all tables, encrypted with AES-GCM using a key derived from a user passphrase (scrypt or PBKDF2 with a random salt). File name: `tracker-backup-YYYYMMDD.trkbak`. The passphrase is never stored. Restore validates the format version and asks for confirmation before replacing the data.
- **Exports (CSV/XLSX)** are unencrypted. Show a warning before sharing.
- **Database-file encryption (SQLCipher)** is deferred to v1.x (decision D13).
- **Repo hygiene:** `.gitignore` must exclude `*.db`, `*.sqlite*`, `*.trkbak`, `*.xlsx`, `*.csv` (except `docs/templates/`), `.env*`, `*.keystore`, `*.jks`, `credentials.json`, `node_modules/`, `.expo/`, `android/`, `ios/`, `dist/`. Secrets (signing keystore, passwords) live only in GitHub Actions secrets.

# 11. Export & import

- **Export:** choose current cycle, a specific cycle, a date range, or everything. Output:
  - CSV: `date, type, amount_rupees, category, payment_mode, note`
  - XLSX: sheet "Summary" (totals by category for the range) and sheet "Transactions" (the CSV columns)
- **Import:** only from the app's own template (`docs/templates/import-template.csv`, same columns as the CSV export). Unknown categories are created automatically (as the matching type). A preview screen shows the row count, totals and errors before anything is saved.
- **One-off migration of the owner's existing Excel:** a separate script (Python, run on the laptop, not part of the app) converts the old monthly sheets into the import template. Not shipped in the app.

# 12. Build, versioning & release

- **Versioning:** SemVer tags `vMAJOR.MINOR.PATCH`. The app's `version` comes from the tag; Android `versionCode` = the GitHub Actions run number, so it always increases.
- **Branching:** `main` always works. Each task goes on `feature/<short-name>` and is merged when its acceptance criteria pass.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
- **Release workflow (`.github/workflows/release.yml`):** on a pushed tag `v*` → set up Node and JDK on the runner → `npm ci` → `npx expo prebuild --platform android` → `./gradlew assembleRelease` → sign with the keystore from secrets → upload the APK to a GitHub Release with auto-generated notes.
- **APK size:** build **arm64-v8a only**; enable R8 minify and resource shrinking (via `expo-build-properties`); keep dependencies minimal. Target ≈ 20–30 MB.
- **Signing key:** generated once, stored as a base64 GitHub secret, **and backed up separately** (e.g. on Google Drive). Losing it means updates require an uninstall, and uninstalling deletes the app's data.
- **App identity:** name "Tracker", package `com.darshanbm26.tracker`, custom adaptive icon and splash (minimal monogram).

# 13. Build plan — v1 tasks

Each task is one prompt, one branch and one merge. Do them in order.

## M0 — Project setup

**T0.1 Repo hygiene.** Add `.gitignore` (Section 10), `LICENSE`, `README.md` (what it is, stack, how to run), `docs/ARCHITECTURE.md`, `CLAUDE.md`.
*Accept:* `git status` is clean after commit; no data/secret patterns are tracked.

**T0.2 Create the Expo app in the existing repo.** Run `create-expo-app` with the TypeScript template into the current folder, enable strict TS, add ESLint + Prettier, and set the app name and package.
*Accept:* `npx expo start --tunnel` → the app opens in Expo Go on the phone; `npm run lint` passes.

**T0.3 Base navigation and theme.** Tabs (Home, Transactions, Lending, Settings) with placeholder screens, a + button opening the Add modal, light/dark theme tokens.
*Accept:* all tabs and the modal open; theme follows the system setting.

## M1 — Data layer

**T1.1 Schema + migrations.** Drizzle schema for all tables in Section 7, generated migrations, migrations run on startup.
*Accept:* a fresh install creates every table; restarting the app doesn't re-run migrations.

**T1.2 Seed + repositories.** Default categories and cycle row on first launch only; repository functions (create/update/softDelete/list) for each table.
*Accept:* first launch seeds exactly once; repositories never return soft-deleted rows.

**T1.3 Pure logic + tests.** `money.ts`, `cycle.ts`, `lending.ts`, `budget.ts` with Jest tests covering every rule in Section 8.
*Accept:* `npm test` passes; the cycle edge cases from 8.2 are all tested.

## M2 — Categories

**T2.1 Categories screens.** List by type, create/edit (name, type, colour, icon), reorder, archive/unarchive, delete only if unused.
*Accept:* a used category can't be deleted (only archived); duplicate names of the same type are rejected.

## M3 — Transactions

**T3.1 Quick add.** The Add modal from Section 9 with validation.
*Accept:* logging an entry takes ≤ 5 taps after typing the amount; invalid input shows inline errors.

**T3.2 List, search, filter, edit, delete with undo, refunds.**
*Accept:* filters combine correctly; delete-undo restores the row; a refund reduces that category's net spend.

## M4 — Cycle & Home

**T4.1 Onboarding + cycle setting.** Set and change the start day (writes cycle history).
*Accept:* changing the day affects only current and future cycles; past cycle totals are unchanged.

**T4.2 Home summary.** Everything in 8.5, with navigation between cycles.
*Accept:* totals match a manual sum for a test month (including a refund and a lending entry, which must be excluded from spend).

## M5 — Lending

**T5.1 People + ledger + balances.**
*Accept:* lent 1,500 → received 450 → received 400 shows a ₹650 balance owed to the user.

## M6 — Budgets

**T6.1 Budgets screen + progress on Home.**
*Accept:* 80% and 100% states appear at the right thresholds, based on net spend.

## M7 — App lock

**T7.1 Biometric/PIN gate** on cold start and after 60 s in the background; a toggle in Settings.
*Accept:* with the lock on, the app content isn't visible before authentication (including in the Android recent-apps preview where possible).

## M8 — Export, backup, import

**T8.1 CSV + XLSX export** via the share sheet, with a warning.
**T8.2 Encrypted backup + restore.**
**T8.3 Import from template** with a preview.
*Accept:* backup → wipe app data → restore gives identical totals; a wrong passphrase fails safely; importing the template file creates the expected rows.

## M9 — Release

**T9.1 Icon, splash, app name, version display in About.**
**T9.2 GitHub Actions release workflow + signing secrets.**
*Accept:* pushing tag `v1.0.0` produces a signed arm64 APK on GitHub Releases that installs on the phone and keeps its data when updated to `v1.0.1`.

# 14. Rules for AI coding assistants (put in `CLAUDE.md`)

```
Read docs/ARCHITECTURE.md before any change. It is the source of truth.
Implement only the task named in the prompt. Do not start other tasks.
TypeScript strict; no `any`; no unused code.
Amounts are integer paise. Use src/lib/money.ts for all parsing/formatting.
Cycle maths only via src/lib/cycle.ts.
Screens never touch the DB directly: screens → hooks → repositories.
Every table: UUID id, created_at, updated_at, deleted_at; soft delete only.
Do not add a dependency unless the task needs it; say why in the summary.
Keep it working in Expo Go (no native modules that need a dev build) unless the task says otherwise.
Never commit data files, backups, keystores or secrets.
End every task with: files changed, how to test by hand, and a suggested Conventional Commit message.
```

## 14.1 Prompt template (for drafting prompts)

```
Context: Tracker app. Follow docs/ARCHITECTURE.md and CLAUDE.md.
Task: <task id + title from Section 13>
Scope: <exact screens/files>. Do not change anything else.
Requirements: <copy the relevant rules from Sections 7–11>
Acceptance criteria: <copy from Section 13>
Before coding: list the files you will create or change and wait for my OK.
After coding: run lint and tests, then give me manual test steps and a commit message.
```

# 15. Roadmap after v1

| Version | Scope |
|---|---|
| v1.x | Charts (category split, cycle-to-cycle comparison); recurring entries (rent, recharge, family); savings goals (emergency fund, bike); development build + SQLCipher encryption; in-app "update available" check against GitHub Releases |
| v2.0 | Investments: FD/RD (calculated maturity), mutual funds (NAV from a public API), stocks and PF (manual values) |
| v3.0 | AI service in **Python + FastAPI**: natural-language entry ("swiggy 487"), auto-categorisation (a local lookup of past notes first, the LLM only for unknown cases), monthly summary in plain words; an evaluation set measuring categorisation accuracy |
| Later | Optional cloud sync (Supabase/Postgres) as *sync*, keeping SQLite as the primary store; a TypeScript landing page with a download button; a Play Store decision |
