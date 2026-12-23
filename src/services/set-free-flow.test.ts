import { sampleSms } from '@/repositories/sms-inbox/samples';

import { currentStep, enoughRead, type FlowAction, flowBubbles, flowPicture, flowPlan, flowReducer, isShort, leftOut, readsAgain, START, splitTotal } from './set-free-flow';
import { setFree } from './set-free-plan';
import { EMPTY_PICTURE, spendingPicture, type SpendingPicture, type SpendingRead } from './spending';
import { smsSignals } from './signal-readers';

const SAMPLE = spendingPicture(smsSignals(sampleSms('2026-12-23T05:00:00.000Z')));
const ready = (picture: SpendingPicture, over: object = {}): Extract<SpendingRead, { status: 'ready' }> => ({ status: 'ready', picture, complete: true, sources: ['sms'], failed: [], ...over });
const few: SpendingPicture = { ...SAMPLE, payments: 4 };
const friends = (n: number): SpendingPicture => spendingPicture(Array.from({ length: n }, (_, i) => ({ amount: 100_00 + i, payeeName: `Rahul ${'abcdefghijklmnop'[i]}`, payeeUpiId: null, upiRef: null })));

const NEXT: FlowAction = { type: 'next', hasSource: true };
const READ: FlowAction = { type: 'read-start' };
const done = (picture = SAMPLE, over: object = {}): FlowAction => ({ type: 'read-done', read: ready(picture, over) });
const run = (...actions: FlowAction[]) => actions.reduce(flowReducer, START);
const TO_REAL = [NEXT, READ, done()];
const TO_SQUEEZE = [...TO_REAL, NEXT, NEXT, NEXT];
const GUESS_SQUEEZE: FlowAction[] = [NEXT, { type: 'use-guess' }, NEXT, NEXT, NEXT];

// SPEC.md section 7, F1: the steps and where each one leads.
describe('flowReducer: steps', () => {
  it.each<{ case: string; actions: FlowAction[]; trail: string[] }>([
    { case: 'starts at the guess', actions: [], trail: ['guess'] },
    { case: 'a phone with a source asks for it', actions: [NEXT], trail: ['guess', 'source'] },
    { case: 'with no source it asks where most goes', actions: [{ type: 'next', hasSource: false }], trail: ['guess', 'split'] },
    { case: 'reading shows the real number', actions: [NEXT, READ], trail: ['guess', 'source', 'real'] },
    { case: 'reading again stays there', actions: [NEXT, READ, READ], trail: ['guess', 'source', 'real'] },
    { case: 'too few payments: the guess', actions: [NEXT, READ, done(few)], trail: ['guess', 'source', 'split'] },
    { case: 'too few so far, still reading', actions: [NEXT, READ, { type: 'read-more', read: ready(few, { complete: false }) }], trail: ['guess', 'source', 'real'] },
    { case: 'too few so far, and onwards anyway: the guess', actions: [NEXT, READ, { type: 'read-more', read: ready(few, { complete: false }) }, NEXT], trail: ['guess', 'source', 'split'] },
    { case: 'nothing read yet, and onwards anyway: the guess', actions: [NEXT, READ, NEXT], trail: ['guess', 'source', 'split'] },
    { case: 'read, then onwards', actions: TO_SQUEEZE, trail: ['guess', 'source', 'real', 'year', 'goal', 'squeeze'] },
    { case: 'no bubble with a category: where most goes', actions: [NEXT, READ, done(friends(12)), NEXT], trail: ['guess', 'source', 'real', 'split'] },
    { case: 'the guess', actions: GUESS_SQUEEZE, trail: ['guess', 'source', 'split', 'year', 'goal', 'squeeze'] },
    { case: 'nothing squeezed: done', actions: [...TO_SQUEEZE, NEXT], trail: ['guess', 'source', 'real', 'year', 'goal', 'squeeze', 'done'] },
    { case: 'squeezed: live through it', actions: [...TO_SQUEEZE, { type: 'squeeze', key: 'food' }, NEXT, NEXT], trail: ['guess', 'source', 'real', 'year', 'goal', 'squeeze', 'time', 'done'] },
    { case: 'skip', actions: [NEXT, { type: 'skip' }], trail: ['guess', 'source', 'done'] },
    { case: 'back', actions: [...TO_REAL, { type: 'back' }], trail: ['guess', 'source'] },
    { case: 'back from the first step stays', actions: [{ type: 'back' }], trail: ['guess'] },
    { case: 'a late read after going back is dropped', actions: [NEXT, READ, { type: 'back' }, done(few)], trail: ['guess', 'source'] },
    { case: 'a second tap on the same button is dropped', actions: [...TO_REAL, { type: 'next', hasSource: true, from: 'real' }, { type: 'next', hasSource: true, from: 'real' }], trail: ['guess', 'source', 'real', 'year'] },
    { case: 'so is a second Back', actions: [...TO_REAL, { type: 'back', from: 'real' }, { type: 'back', from: 'real' }], trail: ['guess', 'source'] },
    { case: 'SMS allowed after leaving the source step changes nothing', actions: [NEXT, { type: 'use-guess' }, NEXT, READ], trail: ['guess', 'source', 'split', 'year'] },
    { case: 'nor does SMS denied', actions: [NEXT, { type: 'skip' }, { type: 'use-guess' }], trail: ['guess', 'source', 'done'] },
    { case: 'nothing follows done', actions: [{ type: 'skip' }, NEXT, { type: 'skip' }], trail: ['guess', 'done'] },
  ])('$case', ({ actions, trail }) => expect(run(...actions).trail).toEqual(trail));

  it('says why the guess is used after all, and forgets it on another try', () => {
    const flow = run(NEXT, READ, done(few));
    expect(flow.note).toBe("Only 4 payments in your SMS, so let's use your guess.");
    expect(currentStep(flow)).toBe('split');
    expect(flowReducer(flowReducer(flow, { type: 'back' }), { type: 'use-guess' }).note).toBeNull();
  });

  it.each([
    { case: 'SMS', sources: ['sms'], expected: 'your SMS' },
    { case: 'email', sources: ['email'], expected: 'your email' },
    { case: 'both', sources: ['sms', 'email'], expected: 'your SMS and email' },
  ])('names the source: $case', ({ sources, expected }) => {
    expect(run(NEXT, READ, done(few, { sources })).note).toContain(`in ${expected}, so`);
  });

  it('names only the source that could be read', () => {
    expect(run(NEXT, READ, done(few, { sources: ['sms', 'email'], failed: ['email'], complete: false })).note).toBe("Only 4 payments in your SMS, so let's use your guess.");
  });

  it('a failed read keeps its message until the next try', () => {
    const failed = run(NEXT, READ, { type: 'read-failed', message: 'No signal.' });
    expect([failed.reading, failed.error]).toEqual([false, 'No signal.']);
    expect(flowReducer(failed, READ).error).toBeNull();
  });
});

// SPEC.md section 7, F1: Back never lands on a number that is not the whole month and no longer grows.
describe('readsAgain', () => {
  const some: FlowAction = { type: 'read-more', read: ready(SAMPLE, { complete: false }) };
  it.each<{ case: string; actions: FlowAction[]; expected: boolean }>([
    { case: 'back to a finished read', actions: [...TO_SQUEEZE, { type: 'back' }, { type: 'back' }, { type: 'back' }], expected: false },
    { case: 'skipped before anything was read', actions: [NEXT, READ, { type: 'skip' }, { type: 'back' }], expected: true },
    { case: 'went on before it ended', actions: [NEXT, READ, some, NEXT, { type: 'back' }], expected: true },
    { case: 'back to another step', actions: [NEXT, READ, some, NEXT, NEXT, { type: 'back' }], expected: false },
  ])('$case', ({ actions, expected }) => expect(readsAgain(run(...actions))).toBe(expected));

  it('keeps the shops that were moved', () => {
    const flow = run(NEXT, READ, some, { type: 'move-shop', key: 'rahul sharma', move: 'not-spending' }, NEXT, { type: 'back' }, READ);
    expect(leftOut(flow)).toBe(1);
    expect(leftOut(flowReducer(flowReducer(flow, { type: 'back' }), READ))).toBe(0);
  });
});

describe('enoughRead', () => {
  it.each<{ case: string; actions: FlowAction[]; expected: boolean }>([
    { case: 'nothing yet', actions: [NEXT, READ], expected: false },
    { case: 'nine so far', actions: [NEXT, READ, { type: 'read-more', read: ready({ ...SAMPLE, payments: 9 }) }], expected: false },
    { case: 'ten so far', actions: [NEXT, READ, { type: 'read-more', read: ready({ ...SAMPLE, payments: 10 }) }], expected: true },
    { case: 'ten with no category', actions: [NEXT, READ, done(friends(10))], expected: false },
  ])('$case', ({ actions, expected }) => expect(enoughRead(run(...actions))).toBe(expected));
});

describe('flowReducer: what is squeezed', () => {
  const squeezed = run(...TO_SQUEEZE, { type: 'squeeze', key: 'food' }, { type: 'squeeze', key: 'shopping' }, { type: 'squeeze', key: 'shopping' });

  it('adds up', () => expect(setFree(squeezed.cuts)).toBe(300_00));

  // The finger's squeezes come from the UI thread, so some land before the screen has drawn the last one.
  it('100 at once stop at 30% of the bubble, and none is lost before that', () => {
    const flow = run(...TO_SQUEEZE, ...Array(100).fill({ type: 'squeeze', key: 'food' } as FlowAction));
    expect(flow.cuts).toEqual({ food: 1_400_00 }); // 70% of ₹2,030 is ₹1,421
  });

  it.each<{ case: string; actions: FlowAction[]; expected: number }>([
    { case: 'one that lands after the step was left', actions: [NEXT, { type: 'squeeze', key: 'food' }], expected: 300 },
    { case: 'everything else cannot be', actions: [{ type: 'squeeze', key: 'REST' }], expected: 300 },
    { case: 'no such bubble', actions: [{ type: 'squeeze', key: 'nobody' }], expected: 300 },
    { case: 'put back', actions: [{ type: 'put-back' }], expected: 0 },
    { case: 'going back keeps it', actions: [{ type: 'back' }, NEXT], expected: 300 },
    { case: 'another goal keeps it', actions: [{ type: 'goal', kind: 'scooter' }, { type: 'price', direction: 1 }], expected: 300 },
    { case: 'a moved shop changes the bubbles, so it goes', actions: [{ type: 'move-shop', key: 'swiggy', move: 'groceries' }], expected: 0 },
    { case: 'a new guess goes back to nothing', actions: [{ type: 'guess', guess: 20_000_00 }], expected: 0 },
    { case: 'so does weighing', actions: [{ type: 'weigh', tag: 'bills' }], expected: 0 },
  ])('$case', ({ actions, expected }) => expect(setFree(actions.reduce(flowReducer, squeezed).cuts) / 100).toBe(expected));
});

describe('flowReducer: shops', () => {
  const moved = run(...TO_REAL, { type: 'move-shop', key: 'rahul sharma', move: 'not-spending' }, { type: 'move-shop', key: 'uber india systems', move: 'bills' });

  it('counts the shops left out', () => {
    expect(leftOut(moved)).toBe(1);
    expect(flowPicture(moved)?.amount).toBe(12_157_00);
  });

  it('brings them back and keeps the other moves', () => {
    const back = flowReducer(moved, { type: 'bring-back' });
    expect(leftOut(back)).toBe(0);
    expect(flowPicture(back)?.amount).toBe(13_657_00);
    expect(back.moves).toEqual({ 'uber india systems': 'bills' });
  });
});

describe('flowReducer: goal', () => {
  it.each<{ case: string; actions: FlowAction[]; expected: [string, number] }>([
    { case: 'starts at Goa', actions: [], expected: ['goa', 20000] },
    { case: 'another goal brings its price', actions: [{ type: 'price', direction: 1 }, { type: 'goal', kind: 'scooter' }], expected: ['scooter', 80000] },
    { case: 'the same goal again keeps the price', actions: [{ type: 'price', direction: 1 }, { type: 'goal', kind: 'goa' }], expected: ['goa', 21000] },
  ])('$case', ({ actions, expected }) => {
    const { goal, price } = run(...actions);
    expect([goal, price / 100]).toEqual(expected);
  });
});

describe('splitTotal', () => {
  it.each<{ case: string; actions: FlowAction[]; expected: number }>([
    { case: 'the guess', actions: [{ type: 'guess', guess: 40_000_00 }, NEXT, { type: 'use-guess' }], expected: 40000 },
    { case: 'too few payments: the guess', actions: [NEXT, READ, done(few)], expected: 15000 },
    { case: 'real money with no category', actions: [NEXT, READ, done(friends(12)), NEXT], expected: 1200.66 },
    { case: 'every shop left out: the guess', actions: [NEXT, READ, done(EMPTY_PICTURE)], expected: 15000 },
  ])('$case', ({ actions, expected }) => expect(splitTotal(run(...actions)) / 100).toBe(expected));
});

// SPEC.md section 7, F1 step 8: what Done saves.
describe('flowPlan', () => {
  it('the worked example', () => {
    const cuts = [...Array(5).fill('food'), ...Array(7).fill('shopping')].map((key): FlowAction => ({ type: 'squeeze', key }));
    const plan = flowPlan(run(...TO_SQUEEZE, ...cuts, NEXT, NEXT));
    expect(plan.wallets.map((w) => [w.name, w.monthlyAmount / 100])).toEqual([['Groceries', 3000], ['Bills', 2250], ['Food', 1500], ['Transport', 1950], ['Shopping', 1150], ['Health', 500]]);
    expect(plan.goal).toEqual({ kind: 'goa', price: 20_000_00, monthly: 1_200_00, usualSpend: 13_657_00 });
  });

  it.each<{ case: string; actions: FlowAction[]; wallets: [string, number][] }>([
    { case: 'skip', actions: [...TO_SQUEEZE, { type: 'squeeze', key: 'food' }, { type: 'skip' }], wallets: [['Food', 1000], ['Entertainment', 500]] },
    { case: 'the guess, nothing squeezed', actions: [...GUESS_SQUEEZE, NEXT], wallets: ['Food', 'Groceries', 'Transport', 'Shopping', 'Entertainment', 'Bills'].map((name) => [name, 2500]) },
  ])('$case: no goal', ({ actions, wallets }) => {
    const plan = flowPlan(run(...actions));
    expect(plan.wallets.map((w) => [w.name, w.monthlyAmount / 100])).toEqual(wallets);
    expect(plan.goal).toBeNull();
  });

  it('skip then back is no longer a skip', () => {
    const flow = run(...TO_SQUEEZE, { type: 'skip' }, { type: 'back' }, NEXT);
    expect(flowPlan(flow).wallets).toHaveLength(6);
  });
});

it('flowBubbles is empty until there is something to show', () => expect(flowBubbles(START)).toEqual([]));

// SPEC.md section 7, F1: a Gmail read that hit its daily limit is not the whole month.
describe('a read that stopped short', () => {
  it.each<{ case: string; action: FlowAction; expected: boolean }>([
    { case: 'whole month', action: done(), expected: false },
    { case: 'stopped early', action: done(SAMPLE, { complete: false }), expected: true },
    { case: 'a source failed, which has its own words', action: done(SAMPLE, { complete: false, failed: ['email'], sources: ['sms', 'email'] }), expected: false },
    { case: 'still reading', action: { type: 'read-more', read: ready(SAMPLE, { complete: false }) }, expected: false },
  ])('$case', ({ action, expected }) => expect(isShort(run(NEXT, READ, action))).toBe(expected));

  it('says "so far" when it found too few', () => {
    expect(run(NEXT, READ, done(few, { complete: false })).note).toBe("Only 4 payments read so far, so let's use your guess.");
  });

  it('says so when it read nothing', () => {
    expect(run(NEXT, READ, done(spendingPicture([]), { complete: false })).note).toBe("No payments read yet, so let's use your guess.");
  });
});
