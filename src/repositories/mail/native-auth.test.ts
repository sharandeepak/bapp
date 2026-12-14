import { authErrorDetail } from './native-auth';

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
