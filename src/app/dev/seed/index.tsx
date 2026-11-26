// Dev-only: /dev/seed finishes onboarding with sample wallets (see src/screens/dev-seed).
// The file is dev/seed/index.tsx, not dev/seed.tsx, on purpose: before onboarding, a guarded URL
// falls back to the unguarded route with the shortest name (expo-router sortRoutes). "dev/seed"
// is shorter than "onboarding" and would seed every fresh app; "dev/seed/index" is not.
import { DevSeed } from '@/screens/dev-seed';

export default function DevSeedRoute() {
  return <DevSeed />;
}
