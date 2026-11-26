# bapp

Budget app: a personal UPI budget ledger with category wallets. The app holds no money. See `SPEC.md` for the product spec.

Expo SDK 58, Expo Router, Drizzle ORM on `expo-sqlite`. Jest case tables for logic, one Playwright smoke test on Expo web.

## Commands

```bash
npm install
npm run web          # preview in the browser
npm run verify       # lint, typecheck, case-table tests
npm run e2e          # startup smoke test (the verify skill runs it)
npm run db:generate  # after a schema change
```

Project layout and coding rules are in `CLAUDE.md`.
