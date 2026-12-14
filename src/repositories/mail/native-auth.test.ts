import { authErrorDetail, GoogleAuthorizationError, pickedAccount } from './native-auth';

// SPEC.md section 5, bank email privacy: no Google message reaches an error. Only the exception
// class and Google's status code (modules/gmail-auth `describe`), or bapp's own fixed text, are kept.
describe('authErrorDetail', () => {
  it.each<{ case: string; error: string | undefined; expected: string }>([
    { case: 'an ApiException: class and status, message dropped', error: 'ApiException (status 7): 7: Network error for me@gmail.com', expected: 'ApiException (status 7)' },
    { case: 'another exception: class only', error: 'IllegalStateException: account me@gmail.com not on this phone', expected: 'IllegalStateException' },
    { case: "bapp's own fixed text: kept", error: "No screen to show Google's consent on", expected: "No screen to show Google's consent on" },
    { case: 'no error text', error: undefined, expected: 'no token' },
    { case: 'empty error text', error: '', expected: 'no token' },
  ])('$case', ({ error, expected }) => {
    expect(authErrorDetail(error)).toBe(expected);
  });
});

// Spec, connect: Connect opens Android's account picker every time; backing out is a cancel.
// SPEC.md section 5, bank email privacy: an error keeps no text after the colon, so no address.
describe('pickedAccount', () => {
  it.each<{ case: string; result: Parameters<typeof pickedAccount>[0]; expected: string | null | { throws: string } }>([
    { case: 'an account picked: its email', result: { status: 'picked', email: 'me@gmail.com' }, expected: 'me@gmail.com' },
    { case: 'an account picked with spaces around it: trimmed, case kept for Android', result: { status: 'picked', email: ' Me@Gmail.com ' }, expected: 'Me@Gmail.com' },
    { case: 'backed out of the picker: null, a cancel', result: { status: 'cancelled' }, expected: null },
    { case: 'backed out, with an email anyway: still a cancel', result: { status: 'cancelled', email: 'me@gmail.com' }, expected: null },
    { case: 'picked with a blank email: treated as a cancel', result: { status: 'picked', email: '  ' }, expected: null },
    { case: 'picked with an empty email: treated as a cancel', result: { status: 'picked', email: '' }, expected: null },
    { case: 'picked with no email field: treated as a cancel', result: { status: 'picked' }, expected: null },
    { case: "no screen to show the picker on: an error with bapp's fixed text", result: { status: 'error', error: 'No screen to show the account picker on' }, expected: { throws: "Couldn't reach Google. Check your connection and try again. (No screen to show the account picker on)" } },
    { case: 'an Android exception naming the account: class only, no address', result: { status: 'error', error: 'SecurityException: me@gmail.com not allowed' }, expected: { throws: "Couldn't reach Google. Check your connection and try again. (SecurityException)" } },
    { case: 'an error with no text', result: { status: 'error' }, expected: { throws: "Couldn't reach Google. Check your connection and try again. (no token)" } },
  ])('$case', ({ result, expected }) => {
    if (expected !== null && typeof expected === 'object') {
      expect(() => pickedAccount(result)).toThrow(GoogleAuthorizationError);
      expect(() => pickedAccount(result)).toThrow(new Error(expected.throws));
    } else expect(pickedAccount(result)).toBe(expected);
  });
});
