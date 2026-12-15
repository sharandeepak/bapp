import type { AppEvent } from '@/services/events';

import { onLedgerChange, type ReloadOn, type ReloadSignal, shouldReload } from './reload-rules';

const onReview = (event: AppEvent) => event.type === 'review-changed';

const entries: ReloadSignal = { kind: 'event', event: { type: 'entries-changed', walletIds: ['w1'] } };
const wallets: ReloadSignal = { kind: 'event', event: { type: 'wallets-changed' } };
const review: ReloadSignal = { kind: 'event', event: { type: 'review-changed' } };

// SPEC.md section 11: hooks re-read after app events, saved settings and a return to the foreground
// (section 10: coming back from a system settings page; section 8: Settings rows follow saved keys).
describe('shouldReload', () => {
  it.each<{ case: string; rules: ReloadOn; signal: ReloadSignal; expected: boolean }>([
    { case: 'no rules ignore an app event', rules: {}, signal: entries, expected: false },
    { case: 'no rules ignore a saved setting', rules: {}, signal: { kind: 'setting', key: 'theme' }, expected: false },
    { case: 'no rules ignore a return to the foreground', rules: {}, signal: { kind: 'app-state', state: 'active' }, expected: false },
    { case: 'ledger rule reloads on entries changed', rules: { events: onLedgerChange }, signal: entries, expected: true },
    { case: 'ledger rule reloads on wallets changed', rules: { events: onLedgerChange }, signal: wallets, expected: true },
    {
      case: 'ledger rule reloads on a payment confirmed by SMS',
      rules: { events: onLedgerChange },
      signal: { kind: 'event', event: { type: 'payment-confirmed', entry: {} as never } },
      expected: true,
    },
    { case: 'ledger rule ignores review changed', rules: { events: onLedgerChange }, signal: review, expected: false },
    { case: 'review rule reloads on review changed', rules: { events: onReview }, signal: review, expected: true },
    { case: 'review rule ignores entries changed', rules: { events: onReview }, signal: entries, expected: false },
    { case: 'event rule ignores a saved setting', rules: { events: () => true }, signal: { kind: 'setting', key: 'theme' }, expected: false },
    { case: 'event rule ignores a return to the foreground', rules: { events: () => true }, signal: { kind: 'app-state', state: 'active' }, expected: false },
    { case: 'watched setting key reloads', rules: { settingKeys: ['upiApps', 'upiNotifAnswers'] }, signal: { kind: 'setting', key: 'upiNotifAnswers' }, expected: true },
    { case: 'other setting key is ignored', rules: { settingKeys: ['upiApps'] }, signal: { kind: 'setting', key: 'theme' }, expected: false },
    { case: 'empty key list ignores every setting', rules: { settingKeys: [] }, signal: { kind: 'setting', key: 'theme' }, expected: false },
    { case: 'setting rule ignores an app event', rules: { settingKeys: ['upiApps'] }, signal: entries, expected: false },
    { case: 'setting rule ignores a return to the foreground', rules: { settingKeys: ['upiApps'] }, signal: { kind: 'app-state', state: 'active' }, expected: false },
    { case: 'foreground rule reloads when the app becomes active', rules: { foreground: true }, signal: { kind: 'app-state', state: 'active' }, expected: true },
    { case: 'foreground rule ignores going to the background', rules: { foreground: true }, signal: { kind: 'app-state', state: 'background' }, expected: false },
    { case: 'foreground rule ignores inactive (a system dialog on top)', rules: { foreground: true }, signal: { kind: 'app-state', state: 'inactive' }, expected: false },
    { case: 'foreground off ignores the app becoming active', rules: { foreground: false }, signal: { kind: 'app-state', state: 'active' }, expected: false },
    { case: 'foreground rule ignores an app event', rules: { foreground: true }, signal: entries, expected: false },
    {
      case: 'combined rules reload on the foreground',
      rules: { foreground: true, settingKeys: ['notificationsEnabled'], events: onLedgerChange },
      signal: { kind: 'app-state', state: 'active' },
      expected: true,
    },
    {
      case: 'combined rules reload on a watched key',
      rules: { foreground: true, settingKeys: ['notificationsEnabled'], events: onLedgerChange },
      signal: { kind: 'setting', key: 'notificationsEnabled' },
      expected: true,
    },
    {
      case: 'combined rules reload on a matching event',
      rules: { foreground: true, settingKeys: ['notificationsEnabled'], events: onLedgerChange },
      signal: wallets,
      expected: true,
    },
    {
      case: 'combined rules ignore everything else',
      rules: { foreground: true, settingKeys: ['notificationsEnabled'], events: onLedgerChange },
      signal: review,
      expected: false,
    },
  ])('$case', ({ rules, signal, expected }) => {
    expect(shouldReload(rules, signal)).toBe(expected);
  });
});
