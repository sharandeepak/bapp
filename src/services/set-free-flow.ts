// SPEC.md section 7, F1 "Set free": the eight steps and every answer, as one reducer. Pure. It lives
// while onboarding is open; only `flowPlan` is saved, at the end.
import type { Paise } from '@/types/ledger';
import type { GoalKind } from '@/types/goal';

import type { OnboardingPlan } from './onboarding-service';
import {
  bubblesOf, type Cuts, defaultWallets, EVEN_WEIGHTS, GOALS, GUESS, guessBubbles, type GuessTag, heavier, MIN_PAYMENTS, movedPicture, type PlanBubble, planWallets, plural, setFree, type ShopMove, type ShopMoves, squeeze, stepPrice, tooFewLine,
  type Weights,
} from './set-free-plan';
import type { SpendingPicture, SpendingRead } from './spending';
import type { SpendingSourceId } from './spending-sources';

/** `split` is "Where does most of it go?". It stands in for `real`, or follows it when no bubble has a category. */
export type FlowStep = 'guess' | 'source' | 'real' | 'split' | 'year' | 'goal' | 'squeeze' | 'time' | 'done';
const PLACE: Record<FlowStep, number> = { guess: 1, source: 2, real: 3, split: 3, year: 4, goal: 5, squeeze: 6, time: 7, done: 8 };
/** Share of the progress bar. */
export const flowProgress = (step: FlowStep): number => PLACE[step] / PLACE.done;

type ReadyRead = Extract<SpendingRead, { status: 'ready' }>;

export type Flow = {
  /** The steps walked, the current one last. Back takes it off. */
  trail: FlowStep[];
  guess: Paise;
  /** What the sources found, or null on the guess path. */
  read: ReadyRead | null;
  reading: boolean;
  /** Why the read failed. */
  error: string | null;
  /** Why the guess is used after all. */
  note: string | null;
  moves: ShopMoves;
  weights: Weights;
  goal: GoalKind;
  price: Paise;
  cuts: Cuts;
  skipped: boolean;
};

export type FlowAction =
  | { type: 'guess'; guess: Paise }
  /**
   * `hasSource`: this phone can read SMS or email. `from`: the step the button was on, so a second
   * tap that lands before the next step is drawn does not skip it.
   */
  | { type: 'next'; hasSource: boolean; from?: FlowStep }
  | { type: 'back'; from?: FlowStep }
  | { type: 'skip' }
  | { type: 'use-guess' }
  | { type: 'read-start' }
  | { type: 'read-more'; read: ReadyRead }
  | { type: 'read-done'; read: ReadyRead }
  | { type: 'read-failed'; message: string }
  | { type: 'move-shop'; key: string; move: ShopMove }
  /** Undoes every "Not spending". */
  | { type: 'bring-back' }
  | { type: 'weigh'; tag: GuessTag }
  | { type: 'goal'; kind: GoalKind }
  | { type: 'price'; direction: 1 | -1 }
  | { type: 'squeeze'; key: string }
  | { type: 'put-back' };

export const START: Flow = {
  trail: ['guess'], guess: GUESS.start, read: null, reading: false, error: null, note: null, moves: {}, weights: EVEN_WEIGHTS, goal: 'goa', price: GOALS.goa.price, cuts: {}, skipped: false,
};

export const currentStep = (flow: Flow): FlowStep => flow.trail[flow.trail.length - 1];

const SOURCE_WORDS: Record<SpendingSourceId, string> = { sms: 'SMS', email: 'email' };
/** "SMS", "email" or "SMS and email". */
export const sourceWords = (sources: readonly SpendingSourceId[]): string => sources.map((id) => SOURCE_WORDS[id]).join(' and ');

/** What was read, with the shops moved or left out. */
export const flowPicture = (flow: Flow): SpendingPicture | null => flow.read && movedPicture(flow.read.picture, flow.moves);

/** The real number says enough to go on with: ten payments and a bubble with a category. */
export function enoughRead(flow: Flow): boolean {
  const picture = flowPicture(flow);
  return (flow.read?.picture.payments ?? 0) >= MIN_PAYMENTS && picture !== null && bubblesOf(picture) !== null;
}

/** Part of the month was not read though no source failed: Gmail's limit for the day, or it is still reading. */
const stoppedShort = (read: ReadyRead): boolean => !read.complete && read.failed.length === 0;

/** The read is over and the total is short of the whole month. */
export const isShort = (flow: Flow): boolean => !flow.reading && flow.read !== null && stoppedShort(flow.read);

/** Back on a real number that was left before the whole month was read: it reads again, or it would stay short. */
export const readsAgain = (flow: Flow): boolean => currentStep(flow) === 'real' && !flow.read?.complete;

/** How many shops are marked "Not spending". */
export const leftOut = (flow: Flow): number => Object.values(flow.moves).filter((move) => move === 'not-spending').length;

/** The money "Where does most of it go?" shares out: the real total, or the guess without one. */
export const splitTotal = (flow: Flow): Paise => flowPicture(flow)?.amount || flow.guess;

/** The bubbles from step 4 on. */
export function flowBubbles(flow: Flow): PlanBubble[] {
  if (flow.trail.includes('split')) return guessBubbles(splitTotal(flow), flow.weights);
  const picture = flowPicture(flow);
  return (picture && bubblesOf(picture)) ?? [];
}

function nextStep(flow: Flow, hasSource: boolean): FlowStep | null {
  switch (currentStep(flow)) {
    case 'guess':
      return hasSource ? 'source' : 'split';
    case 'source':
      return null; // A source button or "Go with my guess" leaves it.
    case 'real': {
      const picture = flowPicture(flow);
      return picture && bubblesOf(picture) ? 'year' : 'split';
    }
    case 'split':
      return 'year';
    case 'year':
      return 'goal';
    case 'goal':
      return 'squeeze';
    case 'squeeze':
      return setFree(flow.cuts) > 0 ? 'time' : 'done';
    case 'time':
      return 'done';
    case 'done':
      return null;
  }
}

const go = (flow: Flow, step: FlowStep): Flow => (currentStep(flow) === step ? flow : { ...flow, trail: [...flow.trail, step], reading: false });
/** Swaps the current step, so Back does not land on it. */
const swap = (flow: Flow, step: FlowStep): Flow => ({ ...flow, trail: [...flow.trail.slice(0, -1), step], reading: false });

/** The guess path. `note` says why, when it was not asked for. */
const withGuess = (flow: Flow, note: string | null): Flow => (currentStep(flow) === 'real' ? swap : go)({ ...flow, read: null, note, error: null, cuts: {} }, 'split');

/** Why the read is too little to use, naming the sources that could be read. Null when it is enough. */
const tooFew = (read: ReadyRead): string | null => {
  const { picture, sources, failed } = read;
  if (!stoppedShort(read)) return tooFewLine(picture.payments, sourceWords(sources.filter((id) => !failed.includes(id))));
  return picture.payments >= MIN_PAYMENTS ? null : `${picture.payments === 0 ? 'No payments read yet' : `Only ${plural(picture.payments, 'payment')} read so far`}, so let's use your guess.`;
};

/** The steps that ask a source, or wait for one. An answer that lands anywhere else came too late. */
const asksSource = (step: FlowStep): boolean => step === 'source' || step === 'real';

export function flowReducer(flow: Flow, action: FlowAction): Flow {
  const step = currentStep(flow);
  switch (action.type) {
    case 'guess':
      return { ...flow, guess: action.guess, cuts: {} };
    case 'next': {
      if (action.from !== undefined && action.from !== step) return flow;
      // Leaving a read that found too little, or nothing yet: the guess says more.
      if (step === 'real' && (flow.read?.picture.payments ?? 0) < MIN_PAYMENTS) return withGuess(flow, flow.read && tooFew(flow.read));
      const next = nextStep(flow, action.hasSource);
      return next ? go(flow, next) : flow;
    }
    case 'back':
      return flow.trail.length === 1 || (action.from !== undefined && action.from !== step) ? flow : { ...flow, trail: flow.trail.slice(0, -1), reading: false, skipped: false };
    case 'skip':
      return step === 'done' ? flow : go({ ...flow, skipped: true }, 'done');
    case 'use-guess':
      return asksSource(step) ? withGuess(flow, null) : flow;
    case 'read-start':
      if (!asksSource(step)) return flow;
      // Reading again on the same step finds the same shops, so what was moved stays moved.
      return { ...go({ ...flow, read: null, note: null, error: null, moves: step === 'real' ? flow.moves : {}, cuts: {} }, 'real'), reading: true };
    case 'read-more':
      return step === 'real' ? { ...flow, read: action.read } : flow;
    case 'read-done': {
      if (step !== 'real') return flow;
      const note = tooFew(action.read);
      return note ? withGuess(flow, note) : { ...flow, read: action.read, reading: false };
    }
    case 'read-failed':
      return step === 'real' ? { ...flow, reading: false, error: action.message } : flow;
    case 'move-shop':
      return { ...flow, moves: { ...flow.moves, [action.key]: action.move }, cuts: {} };
    case 'bring-back':
      return { ...flow, moves: Object.fromEntries(Object.entries(flow.moves).filter(([, move]) => move !== 'not-spending')), cuts: {} };
    case 'weigh':
      return { ...flow, weights: heavier(flow.weights, action.tag), cuts: {} };
    case 'goal':
      return action.kind === flow.goal ? flow : { ...flow, goal: action.kind, price: GOALS[action.kind].price };
    case 'price':
      return { ...flow, price: stepPrice(flow.price, action.direction) };
    case 'squeeze': {
      if (step !== 'squeeze') return flow;
      const bubble = flowBubbles(flow).find((b) => b.key === action.key);
      return bubble ? { ...flow, cuts: squeeze(flow.cuts, bubble) } : flow;
    }
    case 'put-back':
      return { ...flow, cuts: {} };
  }
}

/** What Done saves. No goal after Skip, or with nothing squeezed. */
export function flowPlan(flow: Flow): OnboardingPlan {
  if (flow.skipped) return { wallets: defaultWallets(), goal: null };
  const bubbles = flowBubbles(flow);
  const monthly = setFree(flow.cuts);
  return {
    wallets: planWallets(bubbles, flow.cuts),
    goal: monthly > 0 ? { kind: flow.goal, price: flow.price, monthly, usualSpend: bubbles.reduce((sum, b) => sum + b.amount, 0) } : null,
  };
}
