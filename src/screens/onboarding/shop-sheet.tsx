// What is inside a bubble. Each shop can go to another category, or be left out as "Not spending".
// It changes this picture only.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { ChevronDownIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { Sheet, SheetScroll } from '@/components/sheet';
import { type BubbleView, SHOP_MOVES, type ShopMove } from '@/hooks/use-onboarding';
import { useTheme } from '@/theme';

type Props = { bubble: BubbleView | null; onMove: (shop: string, move: ShopMove) => void; onClose: () => void };

export function ShopSheet({ bubble, onMove, onClose }: Props) {
  const { colors, size } = useTheme();
  // Keeps the shops up while the sheet slides away.
  const [last, setLast] = useState<BubbleView | null>(null);
  if (bubble !== null && bubble !== last) setLast(bubble);
  const shown = bubble ?? last;
  const [picked, setPicked] = useState<string | null>(null);
  const shops = shown?.shops ?? [];
  // One shop: there is nothing to choose first.
  const open = shops.length === 1 ? shops[0].key : picked;

  return (
    <Sheet isPresented={bubble !== null} onDismiss={onClose} title={shown ? `${shown.label}, ${shown.amountLabel}` : undefined} subtitle="Wrong place, or not spending at all? Tap the shop." testID="shop-sheet">
      <SheetScroll>
        {shops.map((shop) => (
          <View key={shop.key}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`${shop.label}, ${shop.amountLabel}. Say what it is`}
              aria-expanded={open === shop.key}
              onPress={() => setPicked(picked === shop.key ? null : shop.key)}
              testID={`shop-${shop.key}`}
              style={[styles.shop, { minHeight: size.minTouch }]}
            >
              <AppText variant="body" style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                {shop.label}
              </AppText>
              <AppText variant="body" style={{ color: colors.textDetail }}>
                {shop.amountLabel}
              </AppText>
              <ChevronDownIcon color={colors.textMuted} size={18} />
            </PressScale>
            {open === shop.key ? (
              <View style={styles.moves} testID="shop-moves">
                {SHOP_MOVES.map(({ move, label, icon }) => (
                  <WalletChip
                    key={move}
                    emoji={icon}
                    name={label}
                    surface="card"
                    selected={shop.tag === move}
                    onPress={() => {
                      setPicked(null);
                      if (shop.tag !== move) onMove(shop.key, move);
                    }}
                    testID={`move-${move}`}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </SheetScroll>
      <PrimaryPill label="Done" onPress={onClose} testID="shop-done" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  shop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, minWidth: 0 },
  moves: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 8 },
});
