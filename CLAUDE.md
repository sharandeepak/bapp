# bapp

Personal UPI budget app with category wallets. Expo SDK 58, TypeScript strict, Android first. `SPEC.md` is the product source of truth (flows, data, edge cases). `DESIGN_PROMPT.md` holds the visual language.

## Layers

Each file belongs to one layer. `eslint.config.js` enforces the import fences, so a lint error means the code is in the wrong layer: move it rather than loosen the rule.

| Path | Owns | Calls |
|------|------|-------|
| `src/app/` | Routes only. Read params, render a screen. | screens |
| `src/screens/<feature>/` | Screen UI. Render state, forward events. | hooks, components |
| `src/components/` | Shared presentational UI. Props in, callbacks out. | other components |
| `src/hooks/` | React glue: call a service, hold loading, error and ready state. | services via `useServices()` |
| `src/services/` | Business logic in plain TypeScript. Time comes from a `Clock`. | repository interfaces |
| `src/repositories/<name>/` | Database queries and every third-party or device call. `index.ts` is the interface; `sqlite.ts`, `memory.ts`, `native.ts` or `web.ts` implement it. | Drizzle, Expo modules |
| `src/providers/` | Composition root: opens the DB, runs migrations, wires repositories into services (`repositories.ts`). | everything |
| `src/lib/` | Pure helpers every layer may use: money formatting and parsing, period keys. | `src/types/` only |
| `src/types/` | Domain types from SPEC.md section 2 and 3. | nothing |
| `src/testing/` | Test helpers: memory repositories and services with a fixed clock. Test files only. | everything |

Path-scoped rules in `.claude/rules/` load when you touch each layer.

## Decisions

- Cloud-ready seams. Repository methods are one atomic write each, so a Supabase version maps each to one server call. `AuthRepository` returns the local device user today; a cloud sign-in is a new implementation. IDs come from an `IdGenerator`, time from a `Clock`. `wallets`, `entries` and `merchant_memory` sync later; `payment_signals` and `settings` stay on the device.
- Each repository folder has `create.ts` (and `create.web.ts` when web differs) that picks the implementation. `src/providers/repositories.ts` and `src/services/index.ts` list every repository and service once; parallel PRs swap implementations inside their own folders and never edit those two files.

- Drizzle ORM on `expo-sqlite`. Sequelize needs Node database drivers and cannot run in React Native. Repository interfaces keep the ORM swappable: a move to Supabase or another ORM is a new `<name>/<impl>.ts` per repository with no service changes.
- Money is integer paise. Times are ISO 8601 UTC strings. Keys are UUID strings.
- React Compiler is on (`app.json`) and handles memoization for speed. Hand-written `useMemo` is only for values whose identity is a correctness need, such as the services object hooks use as an effect dependency.
- Component choice order: `@expo/ui` universal, then an `expo-*` module, then React Native core, then a community library.

## Skills to consult

- `expo-ui`: before choosing any control, sheet, list row or form section.
- `expo-examples`: before integrating a third-party library.
- `ui-ux-pro-max`: design, accessibility and the pre-delivery checklist in its `references/pro-rules.md`.
- Expo packages ship their own skills: `node_modules/<package>/skills/` (for example `expo-sqlite`). Read the one for a package before using its API. The installed `.d.ts` files beat memory and web docs.

## Workflow

- Tests are case tables: input and expected output rows from SPEC.md, written before the code (`.claude/rules/testing.md`).
- New feature: the `new-feature` skill.
- Before calling any change done: the `verify` skill. It runs `logic-reviewer` and `ui-reviewer` in parallel and loops until clean.
- `npm run verify` (lint, typecheck, case tables) is the gate and runs in seconds. Install packages with `npx expo install`.

## Gotchas

- Open the DB with `openDb()` (async). On web the SQLite worker must finish loading before Drizzle's sync queries run.
- `metro.config.js` adds the cross-origin isolation headers web SQLite needs to every dev-server response, because Expo CLI sends `index.html` before Metro middleware runs.
- After editing `src/repositories/db/schema.ts`, run `npm run db:generate` and commit the new `drizzle/` files. Never hand-edit generated SQL.
- `npm run e2e` is a startup smoke test on Expo web (Playwright). The `verify` skill runs it. Real-device checks wait for the EAS build in phase P4.

## Agent skills

### Issue tracker

Local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default role names (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
