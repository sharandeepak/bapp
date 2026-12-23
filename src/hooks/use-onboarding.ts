import { useEffect, useReducer, useRef, useState } from 'react';

import { formatINR } from '@/lib/money';
import { monthYear } from '@/lib/labels';
import { nextPeriodKey, periodKeyOf } from '@/lib/period';
import { CATEGORY_LOOK, REST_KEY } from '@/services/spending';
import type { SpendingSourceId } from '@/services/spending-sources';
import { CATEGORY_LABELS } from '@/services/wallet-setup';
import { currentStep, enoughRead, type Flow, flowBubbles, flowPicture, flowPlan, flowProgress, flowReducer, isShort, leftOut, readsAgain, sourceWords, splitTotal, START } from '@/services/set-free-flow';
import {
  biggest, canSqueeze, coinCount, type Cuts, cutOf, GOALS, goalMonth, goalTimes, GUESS, guessLine, type GuessTag, monthsToGoal, pictureBubbles, type PlanBubble, setFree, type ShopMove,
} from '@/services/set-free-plan';
import { CATEGORY_TAGS, type CategoryTag, type Paise, type WalletColorKey } from '@/types/ledger';
import { GOAL_KINDS, type GoalKind } from '@/types/goal';

import { useAction } from './use-action';
import { useServiceQuery, toError } from './use-service-query';
import { useServices } from './use-services';

export type { FlowStep } from '@/services/set-free-flow';
export type { ShopMove } from '@/services/set-free-plan';
export type { SpendingSourceId } from '@/services/spending-sources';

/** Where a shop can be moved. */
export const SHOP_MOVES: { move: ShopMove; label: string; icon?: string }[] = [
  ...CATEGORY_TAGS.map((tag) => ({ move: tag, label: CATEGORY_LABELS[tag], icon: CATEGORY_LOOK[tag].icon })),
  { move: 'not-spending', label: 'Not spending' },
];

/** Stand in for a name too long for its bubble. */
const REST_ICON = '📦';
const SHOP_ICON = '🏪';

const DOUBLE_TAP_MS = 350;

const SOURCE_BUTTON: Record<SpendingSourceId, string> = { sms: 'Read my bank SMS', email: 'Read my bank emails' };
const SOURCE_PLACE: Record<SpendingSourceId, string> = { sms: 'bank SMS', email: 'bank email' };

export type BubbleView = {
  key: string;
  label: string;
  icon: string;
  /** Null for a shop bapp does not recognise and for "Everything else". */
  colorKey: WalletColorKey | null;
  amount: Paise;
  amountLabel: string;
  shops: { key: string; label: string; amountLabel: string; tag: CategoryTag | null }[];
};

const bubbleView = (b: PlanBubble, cuts: Cuts = {}): BubbleView => {
  const amount = b.amount - cutOf(cuts, b);
  return {
    key: b.key,
    label: b.label,
    icon: b.tag ? CATEGORY_LOOK[b.tag].icon : b.key === REST_KEY ? REST_ICON : SHOP_ICON,
    colorKey: b.tag && CATEGORY_LOOK[b.tag].colorKey,
    amount,
    amountLabel: formatINR(amount),
    shops: b.shops.map((s) => ({ key: s.key, label: s.label, amountLabel: formatINR(s.amount), tag: s.tag })),
  };
};

/** The seven screens' words and numbers for this flow. `firstMonth` is the first that counts towards the goal. */
function viewOf(flow: Flow, firstMonth: string) {
  const bubbles = flowBubbles(flow);
  const spent = bubbles.reduce((sum, b) => sum + b.amount, 0);
  const top = biggest(bubbles);
  const yearly = (top?.amount ?? 0) * 12;
  const goal = GOALS[flow.goal];
  const monthly = setFree(flow.cuts);
  const months = monthsToGoal(flow.price, monthly);
  const plan = flowPlan(flow);

  const picture = flowPicture(flow);
  const shown = picture && pictureBubbles(picture);
  const words = flow.read ? sourceWords(flow.read.sources) : '';
  const failed = flow.read?.failed.map((id) => ` Couldn't read your ${SOURCE_PLACE[id]}.`).join('') ?? '';
  const out = leftOut(flow);

  return {
    guess: { value: flow.guess, label: formatINR(flow.guess), coins: coinCount(flow.guess), min: GUESS.min, max: GUESS.max, step: GUESS.step },
    real: {
      status: flow.error !== null ? ('error' as const) : picture ? ('ready' as const) : ('reading' as const),
      error: flow.error,
      reading: flow.reading,
      total: formatINR(picture?.amount ?? 0),
      line: flow.reading ? 'Still adding up…' : guessLine(flow.guess, picture?.amount ?? 0),
      caption: `UPI payments in your bank ${words}. Card payments aren't counted.${failed}${isShort(flow) ? " Some emails weren't read, so this may be low." : ''}`,
      hint: shown?.by === 'shop' ? 'Tap a shop to say what it is.' : 'Tap a bubble to see its shops.',
      bubbles: shown?.bubbles.map((b) => bubbleView(b)) ?? [],
      leftOut: out === 0 ? null : `${out} left out. Bring ${out === 1 ? 'it' : 'them'} back`,
      cta: enoughRead(flow) ? 'Give the biggest one a year' : 'Next',
    },
    split: {
      total: formatINR(splitTotal(flow)),
      isGuess: splitTotal(flow) === flow.guess && !picture?.amount,
      note: flow.note,
      bubbles: bubbles.map((b) => bubbleView(b)),
    },
    year: top && { bubble: bubbleView(top), yearly: formatINR(yearly), sum: `${formatINR(top.amount)} × 12 months` },
    goal: {
      kind: flow.goal,
      title: `${formatINR(yearly)} could also be`,
      options: GOAL_KINDS.map((kind) => ({ kind, selected: kind === flow.goal, ...goalTimes(yearly, kind, kind === flow.goal ? flow.price : GOALS[kind].price) })),
      name: goal.name,
      price: formatINR(flow.price),
    },
    squeeze: {
      bubbles: bubbles.map((b) => ({ ...bubbleView(b, flow.cuts), canSqueeze: canSqueeze(flow.cuts, b) })),
      spent,
      free: formatINR(monthly),
      /** How much of the goal a year pays for, 0 to 1. */
      share: Math.min(1, (monthly * 12) / flow.price),
      when: monthly > 0 ? `${goal.name}, ${monthYear(goalMonth(firstMonth, months))}` : `${goal.name} is waiting`,
      cta: monthly > 0 ? `Free ${formatINR(monthly)} every month` : "I'll decide later",
      canPutBack: monthly > 0,
    },
    time: {
      months,
      summary: `${months} ${months === 1 ? 'month' : 'months'}, ${formatINR(monthly)} at a time`,
      price: formatINR(flow.price),
      /** What the ring says `at` months in. */
      at: (at: number) => ({ month: monthYear(goalMonth(firstMonth, at)), saved: formatINR(Math.min(at * monthly, flow.price)) }),
    },
    done: {
      title: flow.skipped ? "You're in." : 'Same life. Lighter.',
      line: flow.skipped ? 'Two wallets to start. Change them any time.' : monthly > 0 ? `${formatINR(monthly)} a month now belongs to ${goal.inText}.` : 'Your wallets are ready. Squeeze them whenever you like.',
      wallets: plan.wallets.map((w) => ({ key: w.name, label: w.name, icon: w.icon, colorKey: w.colorKey, amount: w.monthlyAmount, amountLabel: formatINR(w.monthlyAmount) })),
      goal: plan.goal && { kind: plan.goal.kind, amount: monthly, amountLabel: formatINR(monthly), name: goal.name },
    },
  };
}

/**
 * Onboarding, "Set free" (SPEC.md section 7, F1): the step on screen, what each step shows, and what a
 * person can do. Nothing is saved until `finish`; closing the app starts it again.
 */
export function useOnboarding() {
  const { spending, paymentDetection, onboarding, haptics } = useServices();
  const [flow, dispatch] = useReducer(flowReducer, START);
  /** Android no longer shows the SMS dialog, so App info opened instead. */
  const [isBlocked, setBlocked] = useState(false);
  /** Asking a source, or reading it. Leaving the step aborts it, so an answer that comes late changes nothing. */
  const reading = useRef<AbortController | null>(null);
  /** Everything is saved and Home is on its way, so another tap has nothing to do. */
  const isSaved = useRef(false);
  // Read again on return, because SMS may have been allowed in App info.
  const sources = useServiceQuery('onboarding-sources', (s) => Promise.all(s.spending.sources.map(async ({ id, state }) => ({ id, state: await state() }))), { foreground: true });
  const usable = sources.state.status === 'ready' ? sources.state.data.filter((s) => s.state !== 'unavailable') : [];

  const stopReading = () => reading.current?.abort();
  useEffect(() => () => reading.current?.abort(), []);

  const startReading = () => {
    stopReading();
    const stop = new AbortController();
    reading.current = stop;
    return stop;
  };

  const read = async () => {
    const stop = startReading();
    dispatch({ type: 'read-start' });
    try {
      const result = await spending.lastMonth({ stop: stop.signal, onUpdate: (r) => r.status === 'ready' && dispatch({ type: 'read-more', read: r }) });
      if (stop.signal.aborted) return;
      dispatch(result.status === 'ready' ? { type: 'read-done', read: result } : { type: 'use-guess' });
    } catch (error) {
      if (!stop.signal.aborted) dispatch({ type: 'read-failed', message: toError(error).message });
    }
  };

  const allowing = useAction(async (id: SpendingSourceId) => {
    const asking = startReading();
    const result = await spending.sources.find((s) => s.id === id)?.turnOn();
    // Google's page can answer long after "Go with my guess", Back or Skip.
    if (asking.signal.aborted) return;
    setBlocked(result === 'blocked');
    if (result === 'ready') void read();
    // Android asks only twice. After that, App info is the one place left to allow it.
    else if (result === 'blocked') await paymentDetection.openAppInfo();
    else if (result === 'denied') dispatch({ type: 'use-guess' });
  });

  const finishing = useAction(async () => {
    if (isSaved.current) return;
    try {
      await onboarding.finish(flowPlan(flow));
      isSaved.current = true;
      void haptics.notify('success');
    } catch (error) {
      void haptics.notify('error');
      throw error;
    }
  });

  const step = currentStep(flow);
  /** When this step came up. The main button sits in one place, so the second tap of a double tap would press the next step's. */
  const cameUp = useRef({ step, at: 0 });
  useEffect(() => {
    // The first step came from no tap, so its button works at once.
    if (cameUp.current.step !== step) cameUp.current = { step, at: Date.now() };
  }, [step]);
  const isDoubleTap = () => {
    const since = Date.now() - cameUp.current.at;
    // Below zero the phone's clock moved back, and the button must not stay dead until it catches up.
    return since >= 0 && since < DOUBLE_TAP_MS;
  };
  const tap = () => void haptics.impact('light');
  const view = viewOf(flow, nextPeriodKey(periodKeyOf(new Date().toISOString())));

  return {
    step,
    progress: flowProgress(step),
    canGoBack: flow.trail.length > 1,
    ...view,
    source: {
      status: sources.state.status,
      options: usable.map((s) => ({ id: s.id, label: SOURCE_BUTTON[s.id], isOn: s.state === 'ready' })),
      state: allowing.state,
      isBlocked,
      retry: sources.retry,
    },
    finishState: finishing.state,

    next: () => {
      if (isDoubleTap()) return;
      tap();
      stopReading();
      // Not known yet counts as yes: the source step says so while it checks.
      dispatch({ type: 'next', from: step, hasSource: sources.state.status !== 'ready' || usable.length > 0 });
    },
    back: () => {
      // What is being saved is the plan on screen.
      if (finishing.isRunning() || isSaved.current) return;
      stopReading();
      // While Google's page is still open the button stays busy: a second ask would be ignored.
      if (!allowing.isRunning()) allowing.reset();
      finishing.reset();
      dispatch({ type: 'back', from: step });
      if (readsAgain(flowReducer(flow, { type: 'back', from: step }))) void read();
    },
    skip: () => {
      tap();
      stopReading();
      dispatch({ type: 'skip' });
    },
    setGuess: (guess: Paise) => {
      void haptics.selection();
      dispatch({ type: 'guess', guess });
    },
    useGuess: () => {
      // On the source step it sits where "That's my guess" was.
      if (isDoubleTap()) return;
      tap();
      stopReading();
      dispatch({ type: 'use-guess' });
    },
    /** Asks for the source if it is off, then reads the month. */
    allow: (id: SpendingSourceId) => {
      tap();
      void allowing.run(id);
    },
    readAgain: () => {
      tap();
      void read();
    },
    moveShop: (key: string, move: ShopMove) => {
      void haptics.selection();
      dispatch({ type: 'move-shop', key, move });
    },
    bringBack: () => {
      void haptics.selection();
      dispatch({ type: 'bring-back' });
    },
    weigh: (key: string) => {
      void haptics.selection();
      dispatch({ type: 'weigh', tag: key as GuessTag });
    },
    pickGoal: (kind: GoalKind) => {
      void haptics.selection();
      dispatch({ type: 'goal', kind });
    },
    movePrice: (direction: 1 | -1) => {
      void haptics.selection();
      dispatch({ type: 'price', direction });
    },
    /** ₹100 out of a bubble. False when it cannot give any more. */
    squeezeSome: (key: string): boolean => {
      const bubble = view.squeeze.bubbles.find((b) => b.key === key);
      if (!bubble?.canSqueeze) return false;
      tap();
      dispatch({ type: 'squeeze', key });
      return true;
    },
    putBack: () => {
      void haptics.selection();
      dispatch({ type: 'put-back' });
    },
    /** The goal's ring is full. */
    paid: () => void haptics.notify('success'),
    /** Saves everything. The root layout then swaps to Home, because `onboardedAt` is set. */
    finish: () => {
      if (!isDoubleTap()) void finishing.run();
    },
  };
}

export type Onboarding = ReturnType<typeof useOnboarding>;
