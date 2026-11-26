import type { User } from '@/types/auth';

/**
 * Who is signed in. Local-only today: `local.ts` always returns the device user.
 * A cloud move adds a `supabase.ts` (or another provider) with sign-in and sign-out,
 * and services keep calling `currentUser()`.
 */
export interface AuthRepository {
  currentUser(): Promise<User>;
}
