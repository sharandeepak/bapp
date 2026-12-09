// Dev-only seed (/dev/seed): finishes onboarding with the design's sample wallets so Home and the
// wallet screens can be used on web and in E2E without the onboarding UI. Safe to open twice:
// once onboarded it only goes Home. Production builds redirect home.
import { Redirect, router } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ErrorState } from '@/components/states';
import { useSetting } from '@/hooks/use-setting';
import { useCompleteOnboarding } from '@/hooks/use-wallets';
import { useLayout, useTheme } from '@/theme';
import type { WalletInput } from '@/types/ledger';
import type { UpiAppId } from '@/types/settings';

// design/WalletsApp.dc.html sample wallets, in paise.
const WALLETS: WalletInput[] = [
  { name: 'Food', icon: '🍜', colorKey: 'lavender', categoryTag: 'food', monthlyAmount: 1000_00, unusedMoney: 'expire' },
  { name: 'Entertainment', icon: '🎬', colorKey: 'apricot', categoryTag: 'entertainment', monthlyAmount: 500_00, unusedMoney: 'expire' },
  { name: 'Groceries', icon: '🛒', colorKey: 'teal', categoryTag: 'groceries', monthlyAmount: 3000_00, unusedMoney: 'expire' },
  { name: 'Travel', icon: '🚕', colorKey: 'sky', categoryTag: 'travel', monthlyAmount: 800_00, unusedMoney: 'expire' },
];
const UPI_APPS: UpiAppId[] = ['gpay', 'phonepe'];

export function DevSeed() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Seed />;
}

function Seed() {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const onboarded = useSetting('onboardedAt');
  const onboarding = useCompleteOnboarding();
  const status = onboarded.state.status;
  const alreadyOnboarded = onboarded.state.status === 'ready' && onboarded.state.value !== null;
  // One seed per visit: `run` is a new function each render, and a second concurrent run could
  // insert the wallets twice.
  const started = useRef(false);

  const seed = useEffectEvent(() => {
    if (started.current) return;
    started.current = true;
    onboarding.run(WALLETS, UPI_APPS).then((created) => created && router.replace('/'));
  });

  useEffect(() => {
    if (status !== 'ready') return;
    if (alreadyOnboarded) router.replace('/');
    else seed();
  }, [status, alreadyOnboarded]);

  const failed = onboarded.state.status === 'error' || onboarding.state.status === 'error';
  return (
    <View testID="dev-seed-screen" style={[styles.fill, { backgroundColor: colors.canvas, padding: gutter }]}>
      {failed ? (
        <ErrorState title="Couldn't seed" line={onboarding.state.status === 'error' ? onboarding.state.error.message : 'Settings did not load.'} onRetry={() => onboarding.run(WALLETS, UPI_APPS).then((created) => created && router.replace('/'))} />
      ) : (
        <AppText variant="body" style={{ color: colors.textMuted }}>
          Setting up sample wallets…
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
