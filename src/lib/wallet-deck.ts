// The wallet page hero deck (SPEC.md section 9, wallet page deck). One drag progress drives three
// cards: previous, current and next. These are pure, and marked as worklets so the card styles
// run on the UI thread every frame.
import type { WalletColorKey } from '@/types/ledger';

/** One hero card's content. The hook builds it for the current, previous and next wallet. */
export type HeroCardView = {
  id: string;
  name: string;
  emoji: string;
  accent: WalletColorKey;
  /** Left, or spent this month for a wallet with no monthly amount. */
  amount: number;
  spent: number;
  monthly: number;
  /** Share left, 0 to 1. */
  progress: number;
  noLimit: boolean;
  /** "Resets 1 Dec". */
  resetLabel: string;
  /** "₹120 left" or "₹120 spent". Shown on the peeking card. */
  amountLabel: string;
};

export type DeckRole = 'previous' | 'current' | 'next';

export type DeckCardStyle = {
  translateY: number;
  scale: number;
  /** 0.45 is the peek tint, 1 is the full accent. */
  fill: number;
  opacity: number;
  /** Opacity of the card body (amounts, bar, reset line, Add expense). */
  body: number;
  /** 0 to 1: how far a card has come forward. Grows its shadow. */
  lift: number;
  zIndex: number;
};

/** Drag distance, in dp, that is progress 1. A flick faster than SWIPE_VELOCITY also counts. */
export const SWIPE_DISTANCE = 60;
export const SWIPE_VELOCITY = 500;
/** The peek slot sits this far above the front slot. */
export const PEEK_RISE = 44;
const SINK = 24;
const PEEK_SCALE = 0.92;
const SINK_SCALE = 0.94;
export const PEEK_FILL = 0.45;
const SINK_OPACITY = 0.4;
/** Past this share of a swipe the incoming card is drawn above the current one. */
const FLIP = 0.75;

function clamp01(n: number): number {
  'worklet';
  return Math.min(1, Math.max(0, n));
}

/**
 * Progress from the drag: 0 at rest, 1 at the threshold. Down is positive (the next wallet comes
 * forward), up is negative (the previous one does).
 */
export function dragProgress(translationY: number): number {
  'worklet';
  return Math.min(1, Math.max(-1, translationY / SWIPE_DISTANCE));
}

/**
 * Where a card is for a signed progress `p`, -1 to 1. With `reduced`, nothing moves: the cards
 * crossfade at the front slot.
 */
export function deckCardStyle(role: DeckRole, p: number, reduced = false): DeckCardStyle {
  'worklet';
  const s = Math.min(1, Math.max(-1, p));
  const d = Math.max(s, 0);
  const u = Math.max(-s, 0);

  if (reduced) {
    const front = { translateY: 0, scale: 1, fill: 1, body: 1, lift: 0 };
    const peek = { translateY: -PEEK_RISE, scale: PEEK_SCALE, fill: PEEK_FILL, body: 0, lift: 0 };
    if (role === 'current') return { ...front, opacity: 1 - Math.abs(s), zIndex: 2 };
    const incoming = role === 'next' ? d : u;
    if (role === 'next') return incoming === 0 ? { ...peek, opacity: 1, zIndex: 1 } : { ...front, opacity: incoming, zIndex: 3 };
    return { ...front, opacity: incoming, zIndex: incoming === 0 ? 0 : 3 };
  }

  if (role === 'current') {
    return s >= 0
      ? { translateY: SINK * d, scale: 1 - (1 - SINK_SCALE) * d, fill: 1, opacity: 1 - (1 - SINK_OPACITY) * d, body: 1, lift: 0, zIndex: 2 }
      : { translateY: -PEEK_RISE * u, scale: 1 - (1 - PEEK_SCALE) * u, fill: 1 - (1 - PEEK_FILL) * u, opacity: 1, body: clamp01((0.5 - u) * 2), lift: 0, zIndex: 2 };
  }
  if (role === 'next') {
    return s >= 0
      ? {
          translateY: -PEEK_RISE * (1 - d),
          scale: PEEK_SCALE + (1 - PEEK_SCALE) * d,
          fill: PEEK_FILL + (1 - PEEK_FILL) * d,
          opacity: 1,
          body: clamp01((d - 0.5) * 2),
          lift: d,
          zIndex: d > FLIP ? 3 : 1,
        }
      : { translateY: -PEEK_RISE, scale: PEEK_SCALE, fill: PEEK_FILL, opacity: 1 - u, body: 0, lift: 0, zIndex: 1 };
  }
  return s <= 0
    ? {
        translateY: SINK * (1 - u),
        scale: SINK_SCALE + (1 - SINK_SCALE) * u,
        fill: 1,
        // Hidden at rest: sunk below the current card it would show past its edge and notch.
        opacity: u === 0 ? 0 : SINK_OPACITY + (1 - SINK_OPACITY) * u,
        body: 1,
        lift: u,
        zIndex: u > FLIP ? 3 : 0,
      }
    : { translateY: SINK, scale: SINK_SCALE, fill: 1, opacity: 0, body: 1, lift: 0, zIndex: 0 };
}
