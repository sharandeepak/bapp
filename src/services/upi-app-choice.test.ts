import type { UpiAppId } from '@/types/settings';

import { choiceFromSaved, makePreferred, moveUpiApp, preferredUpiApp, savedUpiApps, toggleUpiApp, type UpiAppChoice } from './upi-app-choice';

const ALL: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'cred', 'bhim'];
const choice = (order: UpiAppId[], picked: UpiAppId[]): UpiAppChoice => ({ order, picked });

// SPEC.md F1 step 3, section 8 UPI apps: saved apps show first, in their order.
describe('choiceFromSaved', () => {
  it.each<{ case: string; saved: UpiAppId[]; expected: UpiAppChoice }>([
    { case: 'nothing saved lists the default order', saved: [], expected: choice(ALL, []) },
    { case: 'saved apps come first in saved order', saved: ['bhim', 'gpay'], expected: choice(['bhim', 'gpay', 'phonepe', 'paytm', 'cred'], ['bhim', 'gpay']) },
    { case: 'all five saved keep their order', saved: ['cred', 'bhim', 'paytm', 'phonepe', 'gpay'], expected: choice(['cred', 'bhim', 'paytm', 'phonepe', 'gpay'], ['cred', 'bhim', 'paytm', 'phonepe', 'gpay']) },
    { case: 'a repeated id is kept once', saved: ['paytm', 'paytm'], expected: choice(['paytm', 'gpay', 'phonepe', 'cred', 'bhim'], ['paytm']) },
    { case: 'an unknown id is dropped', saved: ['amazonpay' as UpiAppId, 'cred'], expected: choice(['cred', 'gpay', 'phonepe', 'paytm', 'bhim'], ['cred']) },
  ])('$case', ({ saved, expected }) => {
    expect(choiceFromSaved(saved)).toEqual(expected);
  });
});

describe('toggleUpiApp', () => {
  it.each<{ case: string; start: UpiAppChoice; id: UpiAppId; expected: UpiAppId[] }>([
    { case: 'picks an app', start: choice(ALL, []), id: 'cred', expected: ['cred'] },
    { case: 'unpicks an app', start: choice(ALL, ['gpay', 'cred']), id: 'gpay', expected: ['cred'] },
    { case: 'unpicking the last leaves none', start: choice(ALL, ['bhim']), id: 'bhim', expected: [] },
  ])('$case', ({ start, id, expected }) => {
    const next = toggleUpiApp(start, id);
    expect(next.picked).toEqual(expected);
    expect(next.order).toEqual(start.order);
  });
});

// Drag to reorder: the row lands at the index it is dropped on.
describe('moveUpiApp', () => {
  it.each<{ case: string; id: UpiAppId; to: number; expected: UpiAppId[] }>([
    { case: 'down one step', id: 'gpay', to: 1, expected: ['phonepe', 'gpay', 'paytm', 'cred', 'bhim'] },
    { case: 'up one step', id: 'paytm', to: 1, expected: ['gpay', 'paytm', 'phonepe', 'cred', 'bhim'] },
    { case: 'to the top', id: 'bhim', to: 0, expected: ['bhim', 'gpay', 'phonepe', 'paytm', 'cred'] },
    { case: 'to the bottom', id: 'gpay', to: 4, expected: ['phonepe', 'paytm', 'cred', 'bhim', 'gpay'] },
    { case: 'same place changes nothing', id: 'paytm', to: 2, expected: ALL },
    { case: 'past the bottom clamps to the last place', id: 'phonepe', to: 9, expected: ['gpay', 'paytm', 'cred', 'bhim', 'phonepe'] },
    { case: 'above the top clamps to the first place', id: 'cred', to: -3, expected: ['cred', 'gpay', 'phonepe', 'paytm', 'bhim'] },
    { case: 'a fractional drop rounds to the nearest place', id: 'gpay', to: 1.6, expected: ['phonepe', 'paytm', 'gpay', 'cred', 'bhim'] },
  ])('$case', ({ id, to, expected }) => {
    expect(moveUpiApp(choice(ALL, ['gpay']), id, to)).toEqual(choice(expected, ['gpay']));
  });
});

// SPEC.md section 8: set preferred.
describe('makePreferred', () => {
  it.each<{ case: string; start: UpiAppChoice; id: UpiAppId; expected: UpiAppChoice }>([
    { case: 'a picked app moves to the top', start: choice(ALL, ['gpay', 'paytm']), id: 'paytm', expected: choice(['paytm', 'gpay', 'phonepe', 'cred', 'bhim'], ['gpay', 'paytm']) },
    { case: 'an unpicked app is picked and moved', start: choice(ALL, ['gpay']), id: 'bhim', expected: choice(['bhim', 'gpay', 'phonepe', 'paytm', 'cred'], ['gpay', 'bhim']) },
    { case: 'already preferred stays', start: choice(ALL, ['gpay']), id: 'gpay', expected: choice(ALL, ['gpay']) },
  ])('$case', ({ start, id, expected }) => {
    expect(makePreferred(start, id)).toEqual(expected);
  });
});

// SPEC.md F1 step 3: "The first is the preferred app."
describe('savedUpiApps and preferredUpiApp', () => {
  it.each<{ case: string; start: UpiAppChoice; saved: UpiAppId[]; preferred: UpiAppId | null }>([
    { case: 'picked apps in display order', start: choice(['cred', 'gpay', 'phonepe', 'paytm', 'bhim'], ['gpay', 'cred']), saved: ['cred', 'gpay'], preferred: 'cred' },
    { case: 'an unpicked first row is not the default', start: choice(ALL, ['paytm', 'bhim']), saved: ['paytm', 'bhim'], preferred: 'paytm' },
    { case: 'nothing picked saves none and has no default', start: choice(ALL, []), saved: [], preferred: null },
  ])('$case', ({ start, saved, preferred }) => {
    expect(savedUpiApps(start)).toEqual(saved);
    expect(preferredUpiApp(start)).toBe(preferred);
  });
});

// SPEC.md section 8, UPI apps: "Set default" moves a picked app to the top, and unchecking the default promotes the next picked app.
describe('set default and uncheck the default', () => {
  it.each<{ case: string; start: UpiAppChoice; run: (c: UpiAppChoice) => UpiAppChoice; preferred: UpiAppId | null }>([
    { case: 'Set default on a lower picked app', start: choice(ALL, ['gpay', 'paytm']), run: (c) => makePreferred(c, 'paytm'), preferred: 'paytm' },
    { case: 'unchecking the default promotes the next picked app', start: choice(ALL, ['gpay', 'paytm']), run: (c) => toggleUpiApp(c, 'gpay'), preferred: 'paytm' },
    { case: 'unchecking the only picked app leaves no default', start: choice(ALL, ['gpay']), run: (c) => toggleUpiApp(c, 'gpay'), preferred: null },
    { case: 'unchecking a non-default keeps the default', start: choice(ALL, ['gpay', 'paytm']), run: (c) => toggleUpiApp(c, 'paytm'), preferred: 'gpay' },
  ])('$case', ({ start, run, preferred }) => {
    expect(preferredUpiApp(run(start))).toBe(preferred);
  });
});
