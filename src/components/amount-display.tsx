// The big centred amount on Pay. The keypad (`Keypad`) types into it, so there is no text field and
// no system keyboard. Empty shows a muted "₹" and the caret. Locked (the shop's QR sets the amount)
// shows a lock circle and no caret. The digits stay on one line and shrink to fit, down to 70%.
import { StyleSheet, View } from 'react-native';

import { Caret } from '@/components/amount-input';
import { DISPLAY_MIN_SCALE } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { displayINR, typedAmountLabel } from '@/components/format';
import { LockIcon } from '@/components/icons';
import type { Paise } from '@/types/ledger';
import { useTheme } from '@/theme';

type Props = ({ locked?: false; /** Keypad text, such as "200.5". */ text: string } | { locked: true; amount: Paise }) & {
  /** Smaller digits for a short window. */
  compact?: boolean;
  testID?: string;
};

const RUPEE = '₹';
const LOCK_CIRCLE = 32;

export function AmountDisplay(props: Props) {
  const { colors, type } = useTheme();
  const { compact, testID } = props;
  const variant = compact ? 'display' : 'amountEntry';
  const empty = !props.locked && props.text === '';
  const shown = props.locked ? displayINR(props.amount) : empty ? RUPEE : typedAmountLabel(props.text);
  const spoken = props.locked ? `Amount, ${shown}, set by the shop` : empty ? 'Amount, empty' : `Amount, ${shown}`;

  return (
    <View accessible accessibilityLabel={spoken} accessibilityLiveRegion="polite" style={styles.row}>
      <AppText
        variant={variant}
        style={[styles.digits, { color: empty ? colors.textDetail : colors.text }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={DISPLAY_MIN_SCALE}
        testID={testID}
      >
        {shown}
      </AppText>
      {props.locked ? (
        <View style={[styles.lock, { backgroundColor: colors.card }]}>
          <LockIcon color={colors.textDetail} size={16} />
        </View>
      ) : (
        <Caret height={type[variant].fontSize * 0.8} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', maxWidth: '100%' },
  // Lets the digits shrink inside the row instead of pushing the caret or lock off screen.
  digits: { flexShrink: 1 },
  lock: { width: LOCK_CIRCLE, height: LOCK_CIRCLE, borderRadius: LOCK_CIRCLE / 2, alignItems: 'center', justifyContent: 'center', marginLeft: 12 },
});
