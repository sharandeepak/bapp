/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PARSE_PATTERNS } from './sms-parse';

const MODULE = join(__dirname, '../../modules/sms-inbox/android/src/main/java/expo/modules/smsinbox');
const read = (file: string) => readFileSync(join(MODULE, file), 'utf8');

/** `Regex("...", I)` literals in file order, as pattern source and case flag. */
function kotlinRegexes(source: string): { source: string; ignoreCase: boolean }[] {
  return [...source.matchAll(/Regex\("((?:[^"\\]|\\.)*)"(, I)?\)/g)].map((m) => ({
    source: m[1].replace(/\\(.)/g, '$1'),
    ignoreCase: m[2] !== undefined,
  }));
}

// SPEC.md section 5: the card's Kotlin parser (DebitSms.kt) copies sms-parse.ts pattern for pattern.
describe('DebitSms.kt matches sms-parse.ts', () => {
  const kotlin = kotlinRegexes(read('DebitSms.kt'));

  it('has one copy per TypeScript pattern', () => {
    expect(kotlin).toHaveLength(PARSE_PATTERNS.length);
  });

  it.each(PARSE_PATTERNS.map((pattern, i) => ({ case: `${i}: ${pattern.source}`, i, pattern })))('$case', ({ i, pattern }) => {
    // JavaScript escapes "/" in a literal's source; Kotlin strings do not need to.
    expect(kotlin[i]).toEqual({ source: pattern.source.replace(/\\\//g, '/'), ignoreCase: pattern.flags.includes('i') });
  });
});

// SPEC.md section 5, brands: the prefix rule length is the same on both sides.
describe('OutsideCard.kt brand rule', () => {
  it('uses the 5-letter prefix rule', () => {
    expect(read('OutsideCard.kt')).toContain('private const val PREFIX_MIN = 5');
    expect(readFileSync(join(__dirname, 'categories.ts'), 'utf8')).toContain('const PREFIX_MIN = 5;');
  });
});
