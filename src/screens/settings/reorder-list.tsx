// Drag to reorder for short fixed lists (UPI apps, Manage wallets). Long-press a row, drag it,
// drop it: the rows between slide aside on the snappy spring while the lifted row follows the
// finger. Every row has the same height. Rows with `locked` stay put and take no drag.
// Screen reader users reorder with each row's own move actions instead.
// Rows sit at absolute slots from a UI-thread order, so a drop settles into its new slot at once
// and stays there while the caller saves; when `items` arrive in a new order, the rows spring to
// it (a screen reader move, or a save that failed and rolled back).
// Move to `src/components` with the next components change; it holds no data or hooks.
import { type ReactNode, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { motion, useTheme } from '@/theme';

const LONG_PRESS_MS = 300;
const LIFT_SCALE = 1.02;
/** How long after a drop a row press is ignored. */
const PRESS_GUARD_MS = 300;

type Props<T> = {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** Every row's height, padding included. */
  rowHeight: number;
  /**
   * `guard` wraps a row's press handler so the press that ends a drag (or a long press) does
   * not also toggle or open the row.
   */
  renderItem: (item: T, index: number, guard: <A extends unknown[]>(handler: (...args: A) => void) => (...args: A) => void) => ReactNode;
  /** Called on drop with the row's key and its new index among the movable rows. */
  onMove: (key: string, toIndex: number) => void;
  /** Fires when a drag lifts a row (impact medium). */
  onDragStart?: () => void;
  /** Locked rows sit after the movable ones and never move. */
  locked?: (item: T) => boolean;
};

/** Where the lifted row would land: its start slot plus the drag, within the movable rows. */
function targetSlot(from: number, dy: number, rowHeight: number, count: number) {
  'worklet';
  return Math.max(0, Math.min(count - 1, Math.round(from + dy / rowHeight)));
}

export function ReorderList<T>({ items, keyOf, rowHeight, renderItem, onMove, onDragStart, locked }: Props<T>) {
  const keys = items.map(keyOf);
  const orderKey = keys.join('\n');
  const movableCount = items.filter((item) => !locked?.(item)).length;
  /** Keys in slot order. The UI thread reorders it on drop, before the caller's update lands. */
  const order = useSharedValue<string[]>(keys);
  /** The key being dragged, or null. */
  const dragging = useSharedValue<string | null>(null);
  /** The last lifted key: it stays on top while it springs into its slot. */
  const lifted = useSharedValue<string | null>(null);
  const dy = useSharedValue(0);

  // Follow the caller's order whenever it changes.
  useEffect(() => {
    order.set(orderKey === '' ? [] : orderKey.split('\n'));
  }, [order, orderKey]);

  // True from the lift until shortly after the drop, while the release's press may still arrive.
  const suppressPress = useRef(false);
  const lift = () => {
    suppressPress.current = true;
    onDragStart?.();
  };
  const settle = () => {
    setTimeout(() => {
      suppressPress.current = false;
    }, PRESS_GUARD_MS);
  };
  const guard =
    <A extends unknown[]>(handler: (...args: A) => void) =>
    (...args: A) => {
      if (!suppressPress.current) handler(...args);
    };

  return (
    // A fixed height, not `flex`: react-native-web turns `flex: 0` into a zero flex basis.
    <GestureHandlerRootView style={{ height: items.length * rowHeight }}>
      {items.map((item, index) => {
        const key = keyOf(item);
        return (
          <DraggableRow
            key={key}
            rowKey={key}
            count={movableCount}
            rowHeight={rowHeight}
            order={order}
            dragging={dragging}
            lifted={lifted}
            dy={dy}
            locked={locked?.(item) ?? false}
            onDrop={(to) => onMove(key, to)}
            onLift={lift}
            onEnd={settle}
          >
            {renderItem(item, index, guard)}
          </DraggableRow>
        );
      })}
    </GestureHandlerRootView>
  );
}

type RowProps = {
  rowKey: string;
  count: number;
  rowHeight: number;
  order: SharedValue<string[]>;
  dragging: SharedValue<string | null>;
  lifted: SharedValue<string | null>;
  dy: SharedValue<number>;
  locked: boolean;
  onDrop: (toIndex: number) => void;
  onLift: () => void;
  onEnd: () => void;
  children: ReactNode;
};

function DraggableRow({ rowKey, count, rowHeight, order, dragging, lifted, dy, locked, onDrop, onLift, onEnd, children }: RowProps) {
  const { reduceMotion } = useTheme();

  const pan = usePanGesture({
    enabled: !locked,
    activateAfterLongPress: LONG_PRESS_MS,
    onActivate: () => {
      'worklet';
      dragging.set(rowKey);
      lifted.set(rowKey);
      dy.set(0);
      scheduleOnRN(onLift);
    },
    onUpdate: (event) => {
      'worklet';
      // Keep the row within the movable slots.
      const from = order.get().indexOf(rowKey);
      dy.set(Math.max(-from * rowHeight, Math.min((count - 1 - from) * rowHeight, event.translationY)));
    },
    onDeactivate: () => {
      'worklet';
      const slots = order.get();
      const from = slots.indexOf(rowKey);
      const to = targetSlot(from, dy.get(), rowHeight, count);
      if (to !== from) {
        const next = slots.filter((k) => k !== rowKey);
        next.splice(to, 0, rowKey);
        order.set(next);
      }
      dragging.set(null);
      dy.set(0);
      if (to !== from) scheduleOnRN(onDrop, to);
      scheduleOnRN(onEnd);
    },
  });

  const style = useAnimatedStyle(() => {
    const slots = order.get();
    const from = slots.indexOf(rowKey);
    const active = dragging.get();
    if (active === rowKey) {
      return {
        transform: [{ translateY: from * rowHeight + dy.get() }, { scale: reduceMotion ? 1 : LIFT_SCALE }],
        zIndex: 2,
        opacity: reduceMotion ? 0.85 : 1,
      };
    }
    let slot = from;
    if (active !== null) {
      const start = slots.indexOf(active);
      const target = targetSlot(start, dy.get(), rowHeight, count);
      if (from > start && from <= target) slot = from - 1;
      if (from < start && from >= target) slot = from + 1;
    }
    const y = slot * rowHeight;
    return {
      transform: [{ translateY: reduceMotion ? withTiming(y, motion.reducedFade) : withSpring(y, motion.spring.snappy) }, { scale: 1 }],
      zIndex: lifted.get() === rowKey ? 1 : 0,
      opacity: 1,
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.row, { height: rowHeight }, style]}>
        <View style={styles.fill}>{children}</View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', top: 0, left: 0, right: 0 },
  fill: { flex: 1, justifyContent: 'center' },
});
