# CLAUDE.md

Permanent instructions for Claude Code in this repository.

**Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before every change. It is the single source of truth.** If a prompt or code contradicts it, the document wins. Never edit it unless the owner explicitly asks.

## Rules (from ARCHITECTURE.md, Section 14)

- Implement only the task explicitly named in the prompt. Do not start other tasks.
- TypeScript strict; no `any`; no unused code.
- Amounts are integer paise. All money parsing and formatting goes through `src/lib/money.ts`.
- Cycle maths only through `src/lib/cycle.ts`.
- Screens never access the database directly: screens → hooks → repositories.
- Every table has a UUID `id` plus `created_at`, `updated_at` and `deleted_at`; soft deletes only.
- Do not add a dependency unless the task genuinely needs it; explain why in the summary.
- Keep Expo Go compatibility (no native modules that need a dev build) unless the architecture or task explicitly says otherwise.
- Never commit data files, backups, keystores or secrets.
- Update `CHANGELOG.md` at the end of every task, recording only actual, verified work.
- End every task with: files changed, manual test steps, and a suggested Conventional Commit message.
