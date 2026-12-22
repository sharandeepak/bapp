// "Pay from": every active wallet as a row, for a person with more than six. A tap selects it and
// closes the sheet.
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressScale } from '@/components/press-scale';
import { Sheet } from '@/components/sheet';
import type { PayView } from '@/hooks/use-pay';
import { fontFamily, useTheme } from '@/theme';

import { WalletEmoji } from './wallet-choice';

type Props = {
  isPresented: boolean;
  view: PayView;
  onSelect: (id: string) => void;
  onDismiss: () => void;
};

/** Share of the window the rows may fill before they scroll. */
const MAX_LIST_SHARE = 0.65;
/** The rows reach past the sheet's text edge, so the emoji lines up with the title. */
const ROW_INSET = 10;

export function AllWalletsSheet({ isPresented, view, onSelect, onDismiss }: Props) {
  const { colors, radii } = useTheme();
  const { height } = useWindowDimensions();
  return (
    <Sheet isPresented={isPresented} onDismiss={onDismiss} title="Pay from" testID="pay-wallet-sheet">
      <ScrollView nestedScrollEnabled style={[styles.list, { maxHeight: height * MAX_LIST_SHARE }]}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Pay from">
          {view.wallets.map((w) => {
            const selected = w.id === view.selected?.id;
            return (
              <PressScale
                key={w.id}
                accessibilityRole="radio"
                accessibilityLabel={`${w.name}, ${w.line.text}`}
                aria-checked={selected}
                onPress={() => onSelect(w.id)}
                testID={`pay-wallet-row-${w.name}`}
                style={[styles.row, { borderRadius: radii.tile, borderColor: selected ? colors.ink : 'transparent' }]}
              >
                <WalletEmoji wallet={w} selected={selected} surface={colors.sheet} />
                {/* A long name or a large font size moves the balance under the name instead of cutting either off. */}
                <View style={styles.text}>
                  <AppText variant="body" style={[styles.name, { fontFamily: fontFamily.medium, color: colors.text }]} numberOfLines={1}>
                    {w.name}
                  </AppText>
                  <AppText variant="body" style={{ color: w.line.isShort ? colors.dangerInk : colors.textDetail }} numberOfLines={1}>
                    {w.line.text}
                  </AppText>
                </View>
              </PressScale>
            );
          })}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, marginHorizontal: -ROW_INSET - 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: ROW_INSET, paddingVertical: 6, borderWidth: 2 },
  text: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  name: { flexShrink: 1 },
});
