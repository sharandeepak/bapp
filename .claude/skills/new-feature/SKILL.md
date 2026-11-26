---
name: new-feature
description: Build a bapp feature slice from SPEC.md through every layer, case tables first (schema, repository, service, hook, screen). Use when starting a SPEC flow, screen, or build-order phase.
---

# Build a feature slice

Work bottom-up, case tables before code. Each step ends green before the next starts, so a failure points at one layer. The settings slice is the reference: `src/repositories/settings/`, `src/services/settings-service.ts` and its test, `src/hooks/use-setting.ts`, `src/screens/home/`.

## Steps

1. Cases: read the SPEC.md sections for the feature. For each function the feature needs, write its case table (`it.each`, see `.claude/rules/testing.md`) with a stub that throws. Done when every rule, branch, limit and section 12 edge case is a row, and `npm test` shows those rows red.
2. Types and schema: domain types in `src/types/<feature>.ts`. Tables in `src/repositories/db/schema.ts` per SPEC.md section 3, then `npm run db:generate`. Done when a new file exists in `drizzle/`.
3. Repository: `src/repositories/<name>/index.ts` (interface), `sqlite.ts`, `memory.ts`, and a `sqlite.test.ts` case table. Device or third-party APIs get `native.ts` and `web.ts` (the web fake from SPEC.md section 5). Done when its rows pass.
4. Service: implement until the step 1 tables pass. Register it in `createServices()` and wire it in `src/providers/app-provider.tsx`. Done when `npm test` is all green.
5. Hook: `src/hooks/use-<feature>.ts` returns state and actions for one screen.
6. UI: route in `src/app/`, screen in `src/screens/<feature>/`, shared parts in `src/components/`. Check the `expo-ui` skill for every control. Done when `npm run lint && npm run typecheck` pass.
7. Verify: run the `verify` skill. Done when it reports green.
