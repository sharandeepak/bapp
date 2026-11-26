---
paths:
  - "src/services/**"
  - "src/hooks/**"
  - "src/types/**"
---

# Service layer rules

Services hold the business rules from SPEC.md. They are plain TypeScript so they run the same in Jest, on web and on the phone.

- A service takes repository interfaces and a `Clock` in its constructor, and is built in `createServices()` (`src/services/index.ts`). Read time from the clock or a parameter.
- Pure rules (balance, period key, QR parse, SMS parse and match) are exported functions that take state and time as arguments. Use-case classes call them and the repositories.
- Money is integer paise end to end. Convert to and from rupees only at the input or display edge, with the money helpers.
- A failure throws an `Error` subclass with a message a screen can show. A service never swallows an error or drops a write (SPEC.md section 12).
- Every public function and method has a case table in a colocated `*.test.ts` (see `.claude/rules/testing.md`), written before the code.
- Hooks in `src/hooks/` call services through `useServices()` and return a `{ status: 'loading' | 'ready' | 'error' }` state plus actions. They hold no business rules.
