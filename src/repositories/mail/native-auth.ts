import { requireOptionalNativeModule } from 'expo';

import type { GmailAuth, GmailToken } from './gmail';

type NativeResult = { status: 'granted' | 'needs-consent' | 'cancelled' | 'error'; token?: string; scopes?: string[]; error?: string };

/** The local Expo module in `modules/gmail-auth` (Kotlin). Present only in the Android custom build. */
type GmailAuthModule = {
  authorizeAsync(email: string | null, interactive: boolean): Promise<NativeResult>;
  clearTokenAsync(token: string): Promise<void>;
};

/**
 * The part of the module's error kept in an error: the exception class and Google's status code
 * (`ApiException (status 7)`), or bapp's own fixed text. The exception's message after the colon is
 * dropped: it comes from Google and can name the account, so it must not reach a screen or a log.
 */
export function authErrorDetail(error: string | undefined): string {
  const head = (error ?? '').split(':')[0].trim();
  return head === '' ? 'no token' : head;
}

/** Google's authorization client did not answer: no network, Play services missing, or an Android error. */
export class GoogleAuthorizationError extends Error {
  constructor(detail: string) {
    super(`Couldn't reach Google. Check your connection and try again. (${detail})`);
    this.name = 'GoogleAuthorizationError';
  }
}

/** Android's Google authorization client, or null where the module is missing (web, iOS, Expo Go). */
export function nativeGmailAuth(): GmailAuth | null {
  const native = requireOptionalNativeModule<GmailAuthModule>('GmailAuth');
  if (!native) return null;
  return {
    async authorize(email, interactive): Promise<GmailToken> {
      const result = await native.authorizeAsync(email, interactive);
      if (result.status === 'granted' && result.token) return { status: 'granted', token: result.token, scopes: result.scopes ?? [] };
      if (result.status === 'needs-consent' || result.status === 'cancelled') return { status: result.status };
      throw new GoogleAuthorizationError(authErrorDetail(result.error));
    },
    clearToken: (token) => native.clearTokenAsync(token),
  };
}
