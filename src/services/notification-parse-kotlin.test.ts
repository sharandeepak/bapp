/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { NOTIFICATION_PATTERNS } from './notification-parse';
import { SAME_PAYMENT_MS } from './signal-dedup';

const MODULE = join(__dirname, '../../modules/sms-inbox/android/src/main/java/expo/modules/smsinbox');
const read = (file: string) => readFileSync(join(MODULE, file), 'utf8');

/** `Regex("...", I)` literals in file order, as pattern source and case flag. */
function kotlinRegexes(source: string): { source: string; ignoreCase: boolean }[] {
  return [...source.matchAll(/Regex\(\s*"((?:[^"\\]|\\.)*)"(, I)?\)/g)].map((m) => ({
    source: m[1].replace(/\\(.)/g, (_, ch: string) => (ch === 'n' ? '\\n' : ch)),
    ignoreCase: m[2] !== undefined,
  }));
}

// .scratch/payment-signals/spec.md, parsing notifications: the listener's Kotlin parser
// (UpiNotification.kt) copies notification-parse.ts pattern for pattern.
describe('UpiNotification.kt matches notification-parse.ts', () => {
  const kotlin = kotlinRegexes(read('UpiNotification.kt'));

  it('has one copy per TypeScript pattern', () => {
    expect(kotlin).toHaveLength(NOTIFICATION_PATTERNS.length);
  });

  it('refuses more than 2 decimals, as parseAmountInput does', () => {
    expect(read('UpiNotification.kt')).toContain(`if (text.substringAfter('.', "").length > 2) null`);
  });

  it.each(NOTIFICATION_PATTERNS.map((pattern, i) => ({ case: `${i}: ${pattern.source}`, i, pattern })))('$case', ({ i, pattern }) => {
    expect(kotlin[i]).toEqual({ source: pattern.source.replace(/\\\//g, '/'), ignoreCase: pattern.flags.includes('i') });
  });
});

// .scratch/payment-signals/spec.md, duplicate rule: the card's Kotlin copy (SignalDedup.kt) uses the
// same window, inclusive, and the same rule lines as signal-dedup.ts.
describe('SignalDedup.kt matches signal-dedup.ts', () => {
  const kotlin = read('SignalDedup.kt');

  it.each<{ case: string; line: string }>([
    { case: 'the 10-minute window', line: 'const val SAME_PAYMENT_MS = 10 * 60_000L' },
    { case: 'rule 1 and different sources', line: 'if (a.source == b.source || a.amount != b.amount) return false' },
    { case: 'rule 2: equal references decide when both have one', line: 'if (a.upiRef != b.upiRef) return false' },
    { case: 'rule 2: else the window, inclusive', line: '} else if (Math.abs(a.atMs - b.atMs) > SAME_PAYMENT_MS) {' },
    { case: 'rule 3: payee UPI IDs, case ignored', line: 'return a.payeeUpiId.equals(b.payeeUpiId, ignoreCase = true)' },
    { case: 'rule 4: oldest unpaired first', line: '.firstOrNull { it.signal.id != signal.id && !it.paired && samePayment(signal, it.signal) }' },
    { case: 'the list keeps exactly 10 minutes', line: 'recent.filter { nowMs - it.signal.atMs <= SAME_PAYMENT_MS }' },
  ])('$case', ({ line }) => {
    expect(kotlin).toContain(line);
  });

  it('the TypeScript window is 10 minutes', () => {
    expect(SAME_PAYMENT_MS).toBe(600_000);
  });

  it('the listener makes ids in the notificationSignalId shape', () => {
    expect(read('NotificationSignalStore.kt')).toContain('val id = "n-$app-" + UUID.randomUUID().toString()');
  });

  it('the listener treats an update within the same window as one signal', () => {
    expect(read('NotificationSignalStore.kt')).toContain('<= SignalDedup.SAME_PAYMENT_MS');
  });
});
