import { type KeypadKey, nextAmountText } from './keypad';

// SPEC.md section 4 step 3: the in-app keypad on the Pay screen
describe('nextAmountText', () => {
  it.each<{ case: string; text: string; key: KeypadKey; expected: string }>([
    { case: 'first digit', text: '', key: '2', expected: '2' },
    { case: 'digits append', text: '20', key: '0', expected: '200' },
    { case: 'zero on empty', text: '', key: '0', expected: '0' },
    { case: 'a digit replaces a lone zero', text: '0', key: '5', expected: '5' },
    { case: 'zero after a lone zero stays one zero', text: '0', key: '0', expected: '0' },
    { case: 'point on empty starts at 0.', text: '', key: '.', expected: '0.' },
    { case: 'point after a lone zero', text: '0', key: '.', expected: '0.' },
    { case: 'point after digits', text: '200', key: '.', expected: '200.' },
    { case: 'second point is ignored', text: '200.5', key: '.', expected: '200.5' },
    { case: 'point after point is ignored', text: '200.', key: '.', expected: '200.' },
    { case: 'zero after 0. is kept', text: '0.', key: '0', expected: '0.0' },
    { case: 'first decimal', text: '200.', key: '5', expected: '200.5' },
    { case: 'second decimal', text: '200.5', key: '0', expected: '200.50' },
    { case: 'third decimal is ignored', text: '200.50', key: '1', expected: '200.50' },
    { case: 'sixth digit fits ₹1,00,000', text: '10000', key: '0', expected: '100000' },
    { case: 'seventh digit is ignored', text: '100000', key: '0', expected: '100000' },
    { case: 'decimals still fit after six digits', text: '100000.', key: '5', expected: '100000.5' },
    { case: 'delete drops the last digit', text: '200', key: 'delete', expected: '20' },
    { case: 'delete drops the point', text: '200.', key: 'delete', expected: '200' },
    { case: 'delete the last digit leaves nothing', text: '2', key: 'delete', expected: '' },
    { case: 'delete on empty', text: '', key: 'delete', expected: '' },
  ])('$case', ({ text, key, expected }) => {
    expect(nextAmountText(text, key)).toBe(expected);
  });
});
