// The bubbles and coins of onboarding: how big each one is, and how they fall, push and rest.
// Positions are in the field's own points: x from its left edge, y down from its top. The step
// functions are worklets, so they run on the UI thread; they change the bodies they are given.

/** Every bubble is at least 48 across. */
export const MIN_RADIUS = 24;
/** Room kept from the side walls. */
export const WALL = 4;
/** No bubble gets wider than this share of the field's shorter side. */
const MAX_SHARE = 0.42;
const COIN_RADIUS = 24;
const MAX_COINS = 40;
/** Share of the field 40 coins may cover. */
const COIN_SHARE = 0.5;

const GRAVITY = 0.75;
const DAMPING = 0.985;
const MAX_SPEED = 32;
const PASSES = 8;
const FLOOR_FRICTION = 0.12;
const GROW = 0.22;
/** Under this much movement in a step, everything is still. */
export const STILL = 0.08;
/** Where each one drops in, as a share of the width. */
const SLOTS = [0.28, 0.72, 0.5, 0.23, 0.77, 0.51, 0.33, 0.67];
const SETTLE_STEPS = 700;
const SETTLED_AFTER = 24;

/** `r` eases to `t`. `px` and `py` are the last position, so speed is the difference. */
export type Body = { id: string; x: number; y: number; px: number; py: number; r: number; t: number; rot: number; rolls: boolean };

/** Radius per value: area is the value's part of `total`, and `total` covers `share` of the field. */
export function bubbleRadii(values: readonly number[], total: number, width: number, height: number, share: number): number[] {
  const k = total > 0 ? Math.sqrt((width * height * share) / Math.PI / total) : 0;
  const max = Math.max(MIN_RADIUS, Math.min(width, height) * MAX_SHARE);
  return values.map((value) => Math.min(max, Math.max(MIN_RADIUS, k * Math.sqrt(Math.max(0, value)))));
}

/** One coin size for any count, so the pile only grows. Smaller in a small field, where 40 must fit. */
export const coinRadius = (width: number, height: number): number => Math.min(COIN_RADIUS, Math.sqrt((width * height * COIN_SHARE) / MAX_COINS / Math.PI));

/** Average width of a Poppins digit, as a share of the text size. */
const GLYPH = 0.58;
/** Text size for an amount inside a bubble of radius `r`, small enough to stay inside at `fontScale`. */
export function amountSize(r: number, text: string, fontScale: number): number {
  const wanted = r > 60 ? 20 : r > 40 ? 15 : 13;
  return Math.min(wanted, (r * 2 - 6) / (text.length * GLYPH * fontScale));
}

const MAX_LABEL = 13;
const MIN_LABEL = 10;
/** Text size for a bubble's name over its amount, or 0 when it would be too small to read. Names wrap between words only. */
export function labelSize(r: number, label: string, fontScale: number): number {
  const longest = Math.max(...label.split(' ').map((word) => word.length));
  const fits = Math.min(MAX_LABEL, (r * 2 - 10) / (longest * GLYPH * fontScale));
  return r > 33 && fits >= MIN_LABEL ? fits : 0;
}

/** A body above the field, on its way in. The `index`th one starts higher, so they land in turn. */
export function dropIn(id: string, r: number, index: number, width: number, rolls: boolean): Body {
  'worklet';
  const x = SLOTS[index % SLOTS.length] * width;
  const y = -90 - index * (rolls ? 34 : 120);
  return { id, x, y, px: x - (rolls ? (index % 3) - 1 : 0), py: y - 6, r, t: r, rot: rolls ? ((index * 53) % 50) - 25 : 0, rolls };
}

/** One 60th of a second. `held` stays under the finger. Returns the most any body moved. */
export function stepBodies(bodies: Body[], width: number, height: number, held: string | null): number {
  'worklet';
  const n = bodies.length;
  const ox: number[] = [];
  const oy: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    ox.push(b.x);
    oy.push(b.y);
    b.r += (b.t - b.r) * GROW;
    if (b.id === held) continue;
    const vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (b.x - b.px) * DAMPING));
    const vy = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (b.y - b.py) * DAMPING));
    b.px = b.x;
    b.py = b.y;
    b.x += vx;
    b.y += vy + GRAVITY;
  }
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = bodies[i];
      for (let j = i + 1; j < n; j += 1) {
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.r + b.r + 1;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        // On the same spot there is no direction to push in, so push sideways.
        const nx = d > 0.01 ? dx / d : 1;
        const ny = d > 0.01 ? dy / d : 0;
        const push = min - d;
        // The smaller one gives way more. A held one does not move.
        const shareA = a.id === held ? 0 : b.id === held ? 1 : b.r / (a.r + b.r);
        a.x -= nx * push * shareA;
        a.y -= ny * push * shareA;
        b.x += nx * push * (1 - shareA);
        b.y += ny * push * (1 - shareA);
      }
    }
    for (let i = 0; i < n; i += 1) {
      const b = bodies[i];
      if (b.id === held) continue;
      b.x = Math.max(b.r + WALL, Math.min(width - b.r - WALL, b.x));
      if (b.y > height - b.r) {
        b.y = height - b.r;
        b.px += (b.x - b.px) * FLOOR_FRICTION;
      }
    }
  }
  let moved = 0;
  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    if (b.rolls) b.rot += (b.x - ox[i]) * 1.6;
    moved = Math.max(moved, Math.abs(b.x - ox[i]) + Math.abs(b.y - oy[i]), Math.abs(b.t - b.r));
  }
  return moved;
}

/** Runs to rest at once, for Reduce Motion. */
export function settle(bodies: Body[], width: number, height: number): void {
  'worklet';
  let still = 0;
  for (let i = 0; i < SETTLE_STEPS && still < SETTLED_AFTER; i += 1) still = stepBodies(bodies, width, height, null) < STILL ? still + 1 : 0;
}
