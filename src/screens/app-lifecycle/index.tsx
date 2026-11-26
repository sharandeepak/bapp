// Runs app-wide jobs while the person is onboarded: the monthly cycle and the SMS scan,
// on start and on foreground (SPEC.md section 8, root layout). Renders nothing yet.
// PR9 adds the "payment confirmed" toast and the error banner with retry here.
import { useCycleOnForeground } from '@/hooks/use-cycle-on-foreground';
import { useSmsSync } from '@/hooks/use-sms-sync';

export function AppLifecycle() {
  useCycleOnForeground();
  useSmsSync();
  return null;
}
