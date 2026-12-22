# Tracker

A minimalist, local-first Android app for tracking personal expenses, income and lending.

> **Status: repository setup.** The Expo app hasn't been created yet, so there is nothing to run. See [Running the app](#running-the-app).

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

**Currently working:** nothing to run yet. The repository holds only documentation and configuration.

**Planned (works only after task T0.2 creates the Expo app):**

```bash
npx expo start --tunnel
```

Then open the project in **Expo Go** on an Android phone by scanning the QR code. Setup steps will be added here once they exist.

## Contributing

This is a personal project, built one task at a time from the plan in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Commits follow [Conventional Commits](https://www.conventionalcommits.org/). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 Darshan B M
