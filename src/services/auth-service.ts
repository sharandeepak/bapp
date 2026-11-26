import type { AuthRepository } from '@/repositories/auth';
import type { User } from '@/types/auth';

/** Who is using the app. Local-only today. Screens never branch on local vs cloud. */
export class AuthService {
  constructor(private readonly repo: AuthRepository) {}

  currentUser(): Promise<User> {
    return this.repo.currentUser();
  }
}
