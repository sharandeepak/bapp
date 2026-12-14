/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Entry } from '@/types/ledger';
import type { CardState, ParsedDebitSms } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';
import type { SignalKey } from '@/types/signals';

import { brandWallet } from './categories';
import { parseUpiNotification, payeeNameKey } from './notification-parse';
import { buildCardState, CARD_RULES, nearPendingPayment } from './outside-card';
import { samePayment } from './signal-dedup';
import { parseBankSms } from './sms-parse';

/**
 * The wallet card contract: one table that the TypeScript rules (here) and their Kotlin copies
 * (CardContractTest.kt, on the JVM) both run. The card runs before the app starts, so it parses and
 * decides in Kotlin; these rows keep the two in step without reading Kotlin source.
 */
type Contract = {
  state: CardState;
  smsParse: { case: string; sender: string; body: string; expected: ParsedDebitSms | null }[];
  notificationParse: { case: string; app: UpiAppId; title: string; body: string; expected: ParsedDebitSms | null }[];
  payeeNameKey: { case: string; name: string | null; expected: string | null }[];
  samePayment: { case: string; a: SignalKey; b: SignalKey; expected: boolean }[];
  nearHold: { case: string; holds: CardState['holds']; signalAt: string; expected: boolean }[];
  brandWallet: { case: string; brands: CardState['brands']; payeeName: string | null; payeeUpiId: string | null; expected: string | null }[];
};

const contract = JSON.parse(readFileSync(join(__dirname, '../../modules/sms-inbox/contract/card-rules.json'), 'utf8')) as Contract;

/** Every key path in `value`, arrays read through their first item, so a renamed or missing key shows. */
function shape(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.length > 0 ? shape(value[0], `${path}[]`) : [`${path}[]`];
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, v]) => [`${path}.${key}`, ...shape(v, `${path}.${key}`)]).sort();
  }
  return [];
}

/** A pending bapp debit, as the scan sees a hold. */
const pendingDebit = (hold: CardState['holds'][number], i: number): Entry => ({
  id: `p${i}`, walletId: 'food', kind: 'debit', status: 'pending', amount: hold.amount, periodKey: '2026-12', occurredAt: hold.startedAt,
  resolvedAt: null, source: 'qr', verification: null, merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
});

// SPEC.md section 5, payments made outside bapp: the state the card reads.
describe('card-rules.json published state', () => {
  it('rules are the numbers the app publishes', () => {
    expect(contract.state.rules).toEqual(CARD_RULES);
  });

  it('has every key the app publishes, and no other', () => {
    const published = buildCardState({
      smsEnabled: true, notificationsEnabled: true, askNewMerchants: true, theme: 'dark', haptics: false,
      wallets: [{ id: 'food', name: 'Food', icon: 'utensils', colorKey: 'apricot', categoryTag: 'food', monthlyAmount: 500000, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null }],
      memories: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Tea' }], nameMemories: [{ nameKey: 'sharma tea stall', walletId: 'food', lastName: 'Sharma' }],
      pending: [pendingDebit({ amount: 20000, startedAt: '2026-12-20T04:00:00.000Z' }, 0)], totals: [], now: '2026-12-20T04:00:00.000Z',
    });
    expect(shape(contract.state)).toEqual(shape(published));
  });
});

// SPEC.md section 5, parsing: DebitSms.kt parses the same SMS to the same debit.
describe('card-rules.json smsParse: parseBankSms', () => {
  it.each(contract.smsParse)('$case', ({ sender, body, expected }) => {
    expect(parseBankSms(sender, body, '2026-12-20T04:00:00.000Z')).toEqual(expected);
  });
});

// .scratch/payment-signals/spec.md, parsing notifications: UpiNotification.kt reads the same payment.
describe('card-rules.json notificationParse: parseUpiNotification', () => {
  it.each(contract.notificationParse)('$case', ({ app, title, body, expected }) => {
    expect(parseUpiNotification(app, title, body, '2026-12-20T04:00:00.000Z')).toEqual(expected);
  });
});

// .scratch/payment-signals/spec.md, merchant memory by name: the card looks up name memory with the key the app saved.
describe('card-rules.json payeeNameKey', () => {
  it.each(contract.payeeNameKey)('$case', ({ name, expected }) => {
    expect(payeeNameKey(name)).toBe(expected);
  });
});

// .scratch/payment-signals/spec.md, duplicate rule: one payment opens the card once.
describe('card-rules.json samePayment', () => {
  it.each(contract.samePayment)('$case', ({ a, b, expected }) => {
    expect(samePayment(a, b)).toBe(expected);
    expect(samePayment(b, a)).toBe(expected);
  });
});

// SPEC.md section 5, rule 4: a signal near a pending bapp payment opens no card.
describe('card-rules.json nearHold: nearPendingPayment', () => {
  it.each(contract.nearHold)('$case', ({ holds, signalAt, expected }) => {
    expect(nearPendingPayment(holds.map(pendingDebit), signalAt)).toBe(expected);
  });
});

// SPEC.md section 5, brands: the first brand word in table order that matches the payee names the wallet.
describe('card-rules.json brandWallet', () => {
  it.each(contract.brandWallet)('$case', ({ brands, payeeName, payeeUpiId, expected }) => {
    expect(brandWallet(brands, payeeName, payeeUpiId)).toBe(expected);
  });
});
