// Bubbles or coins that drop in, push each other and come to rest (SPEC.md section 7, F1). The
// physics (src/lib/bubble-physics.ts) runs on the UI thread and moves transforms only. One gesture
// covers the whole field and finds the bubble under the finger, so a bubble that moves away from the
// finger stays held. With Reduce Motion everything is at rest from the start.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, PointerType, usePanGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { amountSize, type Body, dropIn, labelSize, settle, STILL, stepBodies, WALL } from '@/lib/bubble-physics';
import { useTheme } from '@/theme';

export type FieldBubble = {
  id: string;
  fill: string;
  ink: string;
  /** Shown over the amount when there is room, else `icon` is. */
  label?: string;
  icon?: string;
  amount: string;
  /** Fills the bubble in place of its text. */
  picture?: ReactNode;
  accessibilityLabel: string;
};

type Props = {
  bubbles: FieldBubble[];
  /** The radius of each bubble in a field this big. */
  radii: (width: number, height: number) => number[];
  /** `toss`: drag and throw, and tap with `onTap`. `squeeze`: hold, and `onSqueeze` runs again and again. */
  mode: 'toss' | 'squeeze';
  /** Coins: they roll, land close together, and are one picture to a screen reader. */
  coins?: { accessibilityLabel: string };
  onTap?: (id: string) => void;
  /** Returns whether anything came out, which sends a drop to `dropTo`. */
  onSqueeze?: (id: string) => boolean;
  /** Where drops fly, in the field's points. */
  dropTo?: { x: number; y: number };
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

type Target = { id: string; r: number };
type Drop = { q: number; x: number; y: number; n: number; fill: string };
/** Finger to bubble centre, how far the finger went, whether it moved at all, and when it last did. */
type Grab = { dx: number; dy: number; travel: number; moved: boolean; at: number };

/** The circle is drawn at this radius and scaled, so only a transform animates. */
const BASE = 100;
const STEP_MS = 1000 / 60;
const MAX_STEPS = 3;
/** Still for this many frames: stop working until something changes. */
const REST_FRAMES = 24;
const SQUEEZE_EVERY_MS = 110;
/** Slack around a bubble for a finger. */
const REACH = 6;
/** On web the gesture also turns Enter into a touch in the middle of the field. The bubble in focus has answered already. */
const KEYBOARD = PointerType.KEY;
const TAP_MS = 400;
const TAP_TRAVEL = 10;
/** A finger still for this long lets go of a bubble without throwing it. */
const THROW_MS = 60;
/** Reduce Motion settles a pile in one go, a few hundred steps, so it waits for the slider to rest. */
const PILE_AFTER_MS = 150;
const DROPS = 6;
const DROP_SIZE = 14;
const DROP_STEP = 0.045;
const HELD_SCALE = 0.95;
const MAX_FONT_SCALE = 1.2;

/** Bodies keep the order of the bubbles, so the index finds one without a search. */
function bodyOf(bodies: Body[], id: string, index: number): Body | undefined {
  'worklet';
  return bodies[index]?.id === id ? bodies[index] : bodies.find((b) => b.id === id);
}

/**
 * Adds, removes and resizes bodies to match `targets`. New ones drop in from above. When words over the
 * field wrap, its top moves and its floor does not, so the pile shifts with the floor. A floor that
 * jumped into the pile would throw it up.
 */
function sync(bodies: SharedValue<Body[]>, rest: SharedValue<number>, floor: SharedValue<number | null>, setAwake: (awake: boolean) => void, targets: Target[], width: number, height: number, rolls: boolean, atOnce: boolean) {
  'worklet';
  const before = bodies.get();
  const shift = height - (floor.get() ?? height);
  floor.set(height);
  let added = 0;
  const next = targets.map((target) => {
    const known = before.find((b) => b.id === target.id);
    if (known) return { ...known, t: target.r, y: known.y + shift, py: known.py + shift };
    return dropIn(target.id, target.r, added++, width, rolls);
  });
  if (atOnce) settle(next, width, height);
  bodies.set(next);
  rest.set(0);
  scheduleOnRN(setAwake, true);
}

/** Wakes the field too: a squeeze from a screen reader holds nothing, and the smallest bubbles do not resize. */
function addDrop(bodies: SharedValue<Body[]>, drops: SharedValue<Drop[]>, rest: SharedValue<number>, setAwake: (awake: boolean) => void, id: string, fill: string) {
  'worklet';
  const from = bodies.get().find((b) => b.id === id);
  if (!from) return;
  const flying = drops.get().slice(1 - DROPS);
  drops.set([...flying, { q: 0, x: from.x, y: from.y - from.r / 2, n: (flying[flying.length - 1]?.n ?? 0) + 1, fill }]);
  rest.set(0);
  scheduleOnRN(setAwake, true);
}

export function BubbleField({ bubbles, radii, mode, coins, onTap, onSqueeze, dropTo, style, testID }: Props) {
  const { reduceMotion } = useTheme();
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [awake, setAwake] = useState(true);
  const sizes = area ? radii(area.width, area.height) : [];
  const rolls = coins !== undefined;

  const bodies = useSharedValue<Body[]>([]);
  const drops = useSharedValue<Drop[]>([]);
  const held = useSharedValue<string | null>(null);
  const grab = useSharedValue<Grab>({ dx: 0, dy: 0, travel: 0, moved: false, at: 0 });
  const heldMs = useSharedValue(0);
  const sinceSqueeze = useSharedValue(0);
  const rest = useSharedValue(0);
  const carry = useSharedValue(0);
  /** The field's height at the last `sync`. */
  const floor = useSharedValue<number | null>(null);

  // Any change to the ids, sizes or field: tell the UI thread.
  const targetsKey = JSON.stringify(bubbles.map((b, i) => ({ id: b.id, r: Math.round((sizes[i] ?? 0) * 10) / 10 })));
  useEffect(() => {
    if (!area) return;
    const send = () => scheduleOnUI(sync, bodies, rest, floor, setAwake, JSON.parse(targetsKey) as Target[], area.width, area.height, rolls, reduceMotion);
    if (!rolls || !reduceMotion) return send();
    const timer = setTimeout(send, PILE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [bodies, rest, floor, targetsKey, area, rolls, reduceMotion]);

  const squeeze = (id: string) => {
    if (!onSqueeze?.(id)) return;
    const fill = bubbles.find((b) => b.id === id)?.fill;
    if (fill && dropTo && !reduceMotion) scheduleOnUI(addDrop, bodies, drops, rest, setAwake, id, fill);
  };
  const press = (id: string) => (mode === 'squeeze' ? squeeze(id) : onTap?.(id));
  // The worklets below keep one function for good and it calls the newest `press`. A squeeze renders
  // nine times a second, and new worklets each time would swap the gesture's handler under the finger.
  const newest = useRef(press);
  useEffect(() => {
    newest.current = press;
  });
  const activate = (id: string) => newest.current(id);
  const canTap = mode === 'toss' && onTap !== undefined;

  const frames = useFrameCallback((frame) => {
    'worklet';
    if (!area || (rest.get() >= REST_FRAMES && held.get() === null)) return;
    const dt = frame.timeSincePreviousFrame ?? STEP_MS;
    const id = held.get();
    if (id !== null) {
      heldMs.set(heldMs.get() + dt);
      sinceSqueeze.set(sinceSqueeze.get() + dt);
      if (mode === 'squeeze' && sinceSqueeze.get() >= SQUEEZE_EVERY_MS) {
        sinceSqueeze.set(0);
        scheduleOnRN(activate, id);
      }
    }
    // The physics counts in 60ths of a second. A 60 Hz frame is one step; a 120 Hz one is a half.
    carry.set(carry.get() + dt / STEP_MS);
    const steps = Math.min(MAX_STEPS, dt > STEP_MS * 0.75 ? Math.max(1, Math.round(carry.get())) : Math.floor(carry.get() + 0.01));
    if (steps === 0) return;
    carry.set(Math.max(-1, Math.min(1, carry.get() - steps)));
    let moved = 0;
    const list = bodies.get();
    for (let i = 0; i < steps; i += 1) moved = Math.max(moved, stepBodies(list, area.width, area.height, id));
    bodies.set([...list]);
    if (drops.get().length > 0) drops.set(drops.get().map((d) => ({ ...d, q: d.q + DROP_STEP * steps })).filter((d) => d.q < 1));
    rest.set(moved < STILL && id === null && drops.get().length === 0 ? rest.get() + 1 : 0);
    if (rest.get() === REST_FRAMES) scheduleOnRN(setAwake, false);
  });
  // At rest the callback is off, so the phone draws no frames for a still field. Only the UI thread
  // sends `setAwake`, so a wake that follows a sleep always arrives after it.
  useEffect(() => frames.setActive(awake), [frames, awake]);

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    onBegin: (event) => {
      'worklet';
      if (event.pointerType === KEYBOARD) return;
      const hit = bodies.get().find((b) => Math.hypot(b.x - event.x, b.y - event.y) <= b.r + REACH);
      if (!hit) return;
      held.set(hit.id);
      grab.set({ dx: hit.x - event.x, dy: hit.y - event.y, travel: 0, moved: false, at: 0 });
      heldMs.set(0);
      sinceSqueeze.set(0);
      // The first one comes out at once.
      if (mode === 'squeeze') scheduleOnRN(activate, hit.id);
      scheduleOnRN(setAwake, true);
    },
    onActivate: () => {
      'worklet';
      grab.set({ ...grab.get(), moved: true });
    },
    onUpdate: (event) => {
      'worklet';
      const id = held.get();
      if (id === null || !area) return;
      grab.set({ ...grab.get(), at: heldMs.get(), travel: Math.max(grab.get().travel, Math.hypot(event.translationX, event.translationY)) });
      if (mode === 'squeeze') return;
      const { dx, dy } = grab.get();
      bodies.set(
        bodies.get().map((b) =>
          b.id === id ? { ...b, px: b.x, py: b.y, x: Math.max(b.r + WALL, Math.min(area.width - b.r - WALL, event.x + dx)), y: Math.min(area.height - b.r, event.y + dy) } : b,
        ),
      );
    },
    onFinalize: (event) => {
      'worklet';
      const id = held.get();
      if (id === null) return;
      held.set(null);
      rest.set(0);
      const { travel, moved, at } = grab.get();
      if (moved && heldMs.get() - at > THROW_MS) bodies.set(bodies.get().map((b) => (b.id === id ? { ...b, px: b.x, py: b.y } : b)));
      // Android's back swipe takes the finger away after it moves a little: cancelled, not a tap. A tap
      // that never moved ends as cancelled too.
      if (canTap && heldMs.get() < TAP_MS && travel < TAP_TRAVEL && !(event.canceled && moved)) scheduleOnRN(activate, id);
    },
  });

  const measure = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0 && (area?.width !== width || area.height !== height)) setArea({ width, height });
  };

  return (
    <GestureHandlerRootView style={style} testID={testID} accessible={rolls} accessibilityRole={rolls ? 'image' : undefined} accessibilityLabel={coins?.accessibilityLabel}>
      <GestureDetector gesture={pan}>
        <View style={styles.field} onLayout={measure}>
          {bubbles.map((bubble, i) =>
            sizes[i] === undefined ? null : (
              <Bubble key={bubble.id} index={i} bubble={bubble} radius={sizes[i]} bodies={bodies} held={held} squeezes={mode === 'squeeze'} hidden={rolls} onActivate={rolls || (mode === 'toss' && !onTap) ? undefined : activate} />
            ),
          )}
          {dropTo && !reduceMotion ? Array.from({ length: DROPS }, (_, i) => <FlyingDrop key={i} index={i} drops={drops} to={dropTo} />) : null}
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

type BubbleProps = {
  bubble: FieldBubble;
  index: number;
  /** Where the size is heading. The text and the accessibility box use it. */
  radius: number;
  bodies: SharedValue<Body[]>;
  held: SharedValue<string | null>;
  squeezes: boolean;
  hidden: boolean;
  onActivate?: (id: string) => void;
};

function Bubble({ bubble, index, radius, bodies, held, squeezes, hidden, onActivate }: BubbleProps) {
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE);
  const { id, label, icon, amount, ink, picture } = bubble;

  const place = useAnimatedStyle(() => {
    const body = bodyOf(bodies.get(), id, index);
    return body ? { opacity: 1, transform: [{ translateX: body.x }, { translateY: body.y }, { rotate: `${body.rot}deg` }] } : { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: '0deg' }] };
  });
  const grow = useAnimatedStyle(() => {
    const body = bodyOf(bodies.get(), id, index);
    return { transform: [{ scale: body ? (body.r / BASE) * (squeezes && held.get() === id ? HELD_SCALE : 1) : 0 }] };
  });

  const nameSize = label ? labelSize(radius, label, scale) : 0;
  const act = onActivate && (() => onActivate(id));
  return (
    // As big as the bubble: TalkBack's touch exploration skips what lies outside its parent.
    <Animated.View style={[styles.anchor, { width: radius * 2, height: radius * 2, left: -radius, top: -radius }, place]}>
      <Animated.View style={[styles.circle, { left: radius - BASE, top: radius - BASE, backgroundColor: bubble.fill }, grow]}>{picture}</Animated.View>
      <View
        accessible={!hidden}
        accessibilityRole={act ? 'button' : 'text'}
        accessibilityLabel={bubble.accessibilityLabel}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'yes'}
        // A double tap in TalkBack or VoiceOver. The gesture above does not see it.
        accessibilityActions={act ? [{ name: 'activate' }] : undefined}
        onAccessibilityAction={act}
        {...(Platform.OS === 'web' && act ? { tabIndex: 0 as const, onKeyDown: (event) => ['Enter', ' '].includes(event.nativeEvent.key) && act() } : null)}
        style={[styles.content, { borderRadius: radius }]}
        testID={hidden ? undefined : `bubble-${id}`}
      >
        {picture ? null : (
          <>
            {nameSize > 0 ? (
              <AppText variant="label" numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.centre, { color: ink, fontSize: nameSize, lineHeight: nameSize * 1.35 }]}>
                {label}
              </AppText>
            ) : icon ? (
              <AppText variant="label" maxFontSizeMultiplier={1} style={styles.centre}>
                {icon}
              </AppText>
            ) : null}
            <AmountLabel text={amount} radius={radius} scale={scale} ink={ink} />
          </>
        )}
      </View>
    </Animated.View>
  );
}

function AmountLabel({ text, radius, scale, ink }: { text: string; radius: number; scale: number; ink: string }) {
  const fontSize = amountSize(radius, text, scale);
  return (
    <AppText variant="amount" numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.centre, { color: ink, fontSize, lineHeight: fontSize * 1.3 }]}>
      {text}
    </AppText>
  );
}

function FlyingDrop({ index, drops, to }: { index: number; drops: SharedValue<Drop[]>; to: { x: number; y: number } }) {
  const style = useAnimatedStyle(() => {
    const drop = drops.get()[index];
    if (!drop) return { opacity: 0, backgroundColor: 'transparent', transform: [{ translateX: 0 }, { translateY: 0 }] };
    const eased = drop.q * drop.q * (3 - 2 * drop.q);
    return {
      opacity: 1,
      backgroundColor: drop.fill,
      transform: [{ translateX: drop.x + (to.x - drop.x) * eased + ((drop.n % 5) * 14 - 28) * Math.sin(drop.q * Math.PI) }, { translateY: drop.y + (to.y - drop.y) * eased }],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.drop, style]} />;
}

const styles = StyleSheet.create({
  // Bubbles start above the field, so it does not clip.
  field: { flex: 1 },
  anchor: { position: 'absolute' },
  circle: { position: 'absolute', width: BASE * 2, height: BASE * 2, borderRadius: BASE, overflow: 'hidden' },
  content: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  centre: { textAlign: 'center' },
  drop: { position: 'absolute', left: -DROP_SIZE / 2, top: -DROP_SIZE / 2, width: DROP_SIZE, height: DROP_SIZE, borderRadius: DROP_SIZE / 2 },
});
