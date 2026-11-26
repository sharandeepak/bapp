---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "e2e/**"
---

# Test rules

Tests are case tables: each row is an input and its expected output, taken from SPEC.md. The table is written first and runs red, then the code makes it green.

- Write tables with `it.each` and named rows (`{ case, ...input, expected }`), one `describe` per function. Name the `describe` after the SPEC.md section it proves (`// SPEC.md section 2: balance rules`). `src/services/settings-service.test.ts` is the pattern.
- Rows come from the SPEC: every rule, every named branch, every limit, and every section 12 edge case that touches the function. Add boundary rows: empty, zero, negative, exact limit, one past the limit, duplicate.
- A bug fix starts with a new row that fails without the fix.
- Services test against `memory.ts` repositories and `fixedClock()`. SQLite repositories test against `createTestDb()` (real SQL, every migration) and start with `@jest-environment node`.
- Logic only. UI components and thin glue (routes, providers, hooks that only forward a service call) get no unit tests.
- `e2e/smoke.spec.ts` checks that the app starts, migrations run and data reaches the screen. The `verify` skill runs it on every change. It stays a smoke test: flows are proven by the case tables.
