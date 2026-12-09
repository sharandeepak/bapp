/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { payeeNameKey } from './notification-parse';

const OUTSIDE_CARD = join(__dirname, '../../modules/sms-inbox/android/src/main/java/expo/modules/smsinbox/OutsideCard.kt');
const kotlin = readFileSync(OUTSIDE_CARD, 'utf8');

/** The pattern of `private val <name> = Regex("...")` in OutsideCard.kt. */
function kotlinRegex(name: string): string {
  const match = new RegExp(`private val ${name} = Regex\\("((?:[^"\\\\]|\\\\.)*)"\\)`).exec(kotlin);
  if (!match) throw new Error(`OutsideCard.kt has no ${name}`);
  return match[1].replace(/\\(.)/g, '$1');
}

/** OutsideCard.payeeNameKey's steps, run with the patterns read from the Kotlin source. */
function kotlinNameKey(name: string | null): string | null {
  if (name === null) return null;
  const key = name.toLowerCase().replace(new RegExp(kotlinRegex('NAME_SPLIT'), 'g'), ' ').trim();
  return new RegExp(kotlinRegex('NAME_LETTER')).test(key) ? key : null;
}

// SPEC.md section 5, payments made outside bapp: the card finds name memory with the same key the
// app saved it under, so OutsideCard.kt's payeeNameKey must match notification-parse.ts exactly.
describe('OutsideCard.kt payeeNameKey matches notification-parse.ts', () => {
  it('takes the same steps: lower-case, runs to one space, trim, needs a letter', () => {
    expect(kotlin).toContain('val key = name.lowercase().replace(NAME_SPLIT, " ").trim()');
    expect(kotlin).toContain('return if (NAME_LETTER.containsMatchIn(key)) key else null');
  });

  it.each<{ case: string; name: string | null; expected: string | null }>([
    { case: 'no name', name: null, expected: null },
    { case: 'empty', name: '', expected: null },
    { case: 'plain name', name: 'Sharma Tea Stall', expected: 'sharma tea stall' },
    { case: 'case, punctuation and runs of spaces', name: '  SHARMA   tea-stall!! ', expected: 'sharma tea stall' },
    { case: 'letters outside a-z drop out', name: 'Café Coffee Day', expected: 'caf coffee day' },
    { case: 'digits stay', name: 'Shop 24x7', expected: 'shop 24x7' },
    { case: 'digits only is not a name', name: '12345', expected: null },
    { case: 'symbols only is not a name', name: '***', expected: null },
    { case: 'one letter', name: 'A', expected: 'a' },
    { case: 'a UPI ID splits at @ and dots', name: 'Zomato.Order@ybl', expected: 'zomato order ybl' },
    { case: 'tabs and new lines', name: 'Tea\tStall\nKochi', expected: 'tea stall kochi' },
  ])('$case', ({ name, expected }) => {
    expect(payeeNameKey(name)).toBe(expected);
    expect(kotlinNameKey(name)).toBe(expected);
  });
});
