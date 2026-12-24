# Tracker

A minimalist, local-first Android app for tracking personal expenses, income and lending.

> **Status: in development.** The data layer, first-launch onboarding, the salary cycle setting (Settings → Salary cycle), category management (Settings → Categories), quick add, the Transactions list (search, filters, editing, delete with undo, and refunds) the Home cycle summary, Lending (people, ledgers and balances), Budgets (Settings → Budgets, with progress on Home), the app lock (Settings → App lock, using the phone's fingerprint, face or screen lock), CSV and Excel export (Settings → Export), encrypted backup and restore (Settings → Backup now and Restore), import from the CSV template (Settings → Import from template, using `docs/templates/import-template.csv`), the app icon, splash screen and About screen (Settings → About, with the version, license and source link), and a signed Android release workflow for GitHub Releases (see [docs/RELEASING.md](docs/RELEASING.md); not yet run) are built; the rest of Settings is still to come. See [Running the app](#running-the-app).

## What it is

Tracker logs every credit (money in) and debit (money out) in a few seconds. It uses your own categories and follows your real salary cycle (for example, the 10th to the 10th) instead of the calendar month. It also tracks money you lend and borrow, separately from spending.

All data stays on the phone. Nothing leaves the device unless you export or back it up yourself.

Tracker v1 is for Android only. It won't be on the Play Store; the APK will be published through GitHub Releases.

### Design principles

1. **Fast entry first:** logging a transaction takes under 5 seconds.
2. **Local-first and private:** data lives on the device.
3. **Minimal:** few screens, lots of whitespace, one accent colour.
4. **Correct money maths:** amounts are stored as integer paise, with no floating point.
5. **Ready for sync:** the data model is designed for cloud sync in a later phase.

## Planned capabilities (v1)

None of these are built yet.

- Quick add for credits and debits, with category, date, payment mode and note
- Your own categories (credit, debit or both), which are archived instead of deleted once used
- A salary-cycle start day you choose, with history, so past cycles keep their totals
- A Home summary for each cycle: credits, debits, net, spend by category, budgets and lending totals
- A transaction list with search, filters, edit, delete with undo, and refunds linked to the original debit
- Lending: a ledger per person (lent, received back, borrowed, paid back) with a running balance
- A budget for each debit category, with alerts at 80% and 100%
- An app lock using biometrics or the device PIN
- CSV and XLSX export, encrypted backup and restore, and import from a CSV template
- Light and dark themes

Out of scope for v1: cloud sync, accounts, investments, charts, AI features, SMS reading, iOS, Play Store and multiple currencies.

## Tech stack

| Concern | Choice |
|---|---|
| Framework | Expo (managed workflow) + React Native + TypeScript (strict) |
| Navigation | expo-router (file-based) |
| Database | expo-sqlite + Drizzle ORM (drizzle-kit migrations) |
| IDs | `expo-crypto` `randomUUID()` |
| App lock | expo-local-authentication |
| Secure values | expo-secure-store |
| Files and sharing | expo-file-system, expo-sharing, expo-document-picker |
| Backup encryption | Pure-JS AES-GCM with a passphrase-derived key |
| Export | CSV and XLSX (SheetJS) |
| Icons | `@expo/vector-icons` |
| Tests | Jest (`jest-expo`) for pure logic |
| Lint and format | ESLint + Prettier |

## Development environment

- Windows laptop, with development inside **WSL 2 Ubuntu**
- The project lives in the Linux filesystem (`~/projects/tracker`), not under `/mnt/c/...`
- Node.js (current LTS), installed inside Ubuntu with nvm
- VS Code with the WSL extension
- Preview on a real Android phone with **Expo Go**, in tunnel mode
- Android Studio, the emulator and local release builds are not used. Release APKs will be built by GitHub Actions.

## Architecture

Everything runs on the phone, in strict layers:

```
Screens (expo-router)  →  Hooks / logic  →  Repositories (Drizzle)  →  SQLite (tracker.db)
```

- Screens never touch the database. They call hooks.
- Hooks call repositories and pure logic functions.
- Pure logic in `src/lib/` has no React or database imports, so it can be unit-tested.
- Every table uses UUID IDs, `created_at` / `updated_at` / `deleted_at` timestamps and soft deletes.

The full design, data model, business rules and build plan are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). That document is the single source of truth for the project.

## Running the app

The app is an Expo (SDK 58) TypeScript project using Expo Router. It has four placeholder tabs (Home, Transactions, Lending, Settings) and a placeholder Add screen, and it follows the phone's light/dark setting. No features exist yet.

### Prerequisites

- Node.js (current LTS) installed inside WSL Ubuntu with nvm
- **Expo Go** installed on an Android phone (from the Play Store)
- A free Expo account. Run `npx expo login` once; the current Expo SDK's default tunnel requires it.

### Install and start

```bash
npm install
npx expo start --tunnel
```

Open **Expo Go** on the phone, tap **Scan QR code**, and scan the QR code shown in the terminal. Tunnel mode works even when the phone and laptop aren't on the same network.

### Troubleshooting

- **`getaddrinfo EAI_AGAIN` when starting the tunnel:** this may mean a DNS problem: the system couldn't look up Expo's tunnel hostname. Check that DNS lookups work, switch to a trusted alternative DNS resolver if appropriate, and restart WSL if needed (`wsl --shutdown` from Windows).
- **Expo Go stays stuck loading:** check the phone's network connection and DNS settings.

### Available scripts

| Command | What it does |
|---|---|
| `npm start` | Starts the Expo dev server (LAN mode; use `npx expo start --tunnel` from WSL) |
| `npm run lint` | Runs ESLint (`expo lint`) |
| `npm run typecheck` | Type-checks the project with `tsc --noEmit` (strict mode) |
| `npm run format` | Formats code with Prettier |
| `npm run format:check` | Checks formatting without changing files |
| `npm test` | Runs the Jest unit tests for the pure logic in `src/lib/` (`jest-expo` preset) |
| `npm run db:generate` | Generates a database migration from `src/db/schema.ts` (drizzle-kit) |

Documentation (`docs/` and `*.md`) is excluded from Prettier.

## Releases

Android APKs are built, signed and published by GitHub Actions when a `vMAJOR.MINOR.PATCH` tag is pushed. How to set up signing, release, install and update: [docs/RELEASING.md](docs/RELEASING.md).

## Contributing

This is a personal project, built one task at a time from the plan in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Commits follow [Conventional Commits](https://www.conventionalcommits.org/). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 Darshan B M
