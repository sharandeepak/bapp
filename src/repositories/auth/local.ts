import type { User } from '@/types/auth';

import type { AuthRepository } from './index';

/** Fixed id for the one device user. A cloud move backfills rows owned by this id to the signed-in user. */
export const LOCAL_USER_ID = 'local';

export class LocalAuthRepository implements AuthRepository {
  async currentUser(): Promise<User> {
    return { id: LOCAL_USER_ID, kind: 'local', displayName: null };
  }
}
