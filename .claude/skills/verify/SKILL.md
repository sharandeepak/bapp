---
name: verify
description: Verify a bapp change before calling it done. Runs the logic and UI reviewer agents in parallel, applies their cross-layer requests, and loops until every check is green. Use after finishing any code change, feature or fix.
---

# Verify a change

## Steps

1. List the changed files: `git diff --name-only HEAD` plus `git ls-files --others --exclude-standard`. Split them by owner:
   - `logic-reviewer`: `src/services/`, `src/repositories/`, `src/hooks/`, `src/types/`, `drizzle/`
   - `ui-reviewer`: `src/app/`, `src/screens/`, `src/components/`, `src/theme/`
2. In one message, start each agent that has files, with its file list and the SPEC.md sections the change implements. Owners never overlap, so they edit in parallel safely.
3. Read each report. Apply the cross-layer items yourself, such as a hook or service signature the UI asked for.
4. When step 3 changed files, go back to step 1 with only those files. Stop after three rounds and report what is still open.
5. Run `npm run verify && npm run e2e`. The E2E run is the startup smoke test: it proves the app still boots, migrates and renders after the change. When it fails, read `test-results/*/error-context.md`, fix the cause, and rerun. Done when both exit 0 and the last round's reports list no open findings.

## Report

Per round: what each agent fixed and what you fixed. Then the check results and anything still open.
