---
paths:
  - "src/repositories/**"
  - "drizzle/**"
  - "drizzle.config.ts"
---

# Repository layer rules

Repositories are the only code that touches storage or anything outside the app: SQLite, SMS inbox, UPI apps, share sheet, files, camera decode, network.

- One folder per repository. `index.ts` exports the interface the services use. Implementations sit beside it: `sqlite.ts` (Drizzle), `memory.ts` (tests), and `native.ts` or `web.ts` for device APIs. `create.ts` picks the implementation the app uses (`create.web.ts` when web differs). Swap implementations there, never in `src/providers/`.
- When a folder has `contract.ts`, every implementation's test runs its `describe...Contract` tables, so memory and SQLite behave the same.
- Each method is one atomic write. A use case that changes two tables gets one repository method that does both in a transaction, so a cloud version maps it to one server call.
- Methods are `async` and return plain domain types from `src/types/`, never Drizzle rows or SDK objects. This keeps a later move to Postgres or another ORM inside this folder.
- A repository holds no business rules: no balance maths, no matching, no defaults. It stores and fetches.
- Schema follows SPEC.md section 3: UUID text keys, integer paise, ISO 8601 UTC text times, text enums with `CHECK`, `created_at`, `updated_at`, `deleted_at` on every table, and the listed indexes and unique constraints.
- After a schema change: `npm run db:generate`, then commit the new SQL and `drizzle/meta` files.
- Every `sqlite.ts` has a `sqlite.test.ts` case table against `createTestDb()`, with rows for each query, each unique constraint, and each filter boundary.
- Read the package's own skill (`node_modules/<package>/skills/`) and its `.d.ts` before using an Expo module.
