// "Finish setup" on Home (SPEC.md section 8): bank SMS, Gmail and the wallet card, whichever are still
// off. It goes when all are on, or for good when closed.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { Card, IconCircle, Pill, rowDivider, useCrossfadeIn, useCrossfadeOut } from '@/components/card-parts';
import { ChevronRightIcon, CloseIcon, WalletIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { type AskedSource, SourceSheet } from '@/components/source-sheet';
import { type SetupTask, useSetupCard } from '@/hooks/use-setup-card';
import { useTheme } from '@/theme';

import { MailIcon, MessageIcon } from '../settings/icons';

const TASKS: Record<SetupTask, { icon: typeof MailIcon; title: string; line: string }> = {
  sms: { icon: MessageIcon, title: 'Read bank SMS', line: 'Payments add themselves when your bank texts you.' },
  email: { icon: MailIcon, title: 'Connect Gmail', line: 'Banks may skip the SMS under ₹500, but still email you.' },
  card: { icon: WalletIcon, title: 'Show the wallet card', line: 'Pick a wallet right after you pay. On Xiaomi, Oppo or Vivo, also turn on Autostart and pop-up windows for bapp.' },
};

export function useSetupSheet() {
  const setup = useSetupCard();
  const [asking, setAsking] = useState<AskedSource | null>(null);
  return { setup, asking, setAsking };
}

type Props = ReturnType<typeof useSetupSheet>;

export function SetupCard({ setup, setAsking }: Props) {
  const { colors, size } = useTheme();
  const fadeIn = useCrossfadeIn();
  const fadeOut = useCrossfadeOut();
  const { tasks, busy, error } = setup;
  if (tasks.length === 0) return null;

  return (
    <Animated.View entering={fadeIn} exiting={fadeOut}>
      <Card testID="finish-setup">
        <View style={styles.header}>
          <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
            Finish setup
          </AppText>
          <View style={styles.fill}>
            <Pill pill={{ text: `${tasks.length} left`, tone: 'muted' }} testID="setup-left" />
          </View>
          <IconButton icon={CloseIcon} accessibilityLabel="Close Finish setup" onPress={setup.hide} surface="card" compact testID="setup-close" />
        </View>
        {tasks.map((task, i) => {
          const { icon, title, line } = TASKS[task];
          return (
            <PressScale
              key={task}
              accessibilityRole="button"
              accessibilityLabel={`${title}. ${line}`}
              disabled={busy}
              // SMS and Gmail say what they read before the system asks. The wallet card reads nothing.
              onPress={() => (task === 'card' ? setup.run(task) : setAsking(task))}
              testID={`setup-${task}`}
              style={[styles.row, { minHeight: size.minTouch }, rowDivider(i === tasks.length - 1, colors.hairline)]}
            >
              <IconCircle icon={icon} />
              <View style={styles.words}>
                <AppText variant="body" style={{ color: colors.text }}>
                  {title}
                </AppText>
                <AppText variant="label" style={{ color: colors.textDetail }}>
                  {line}
                </AppText>
              </View>
              <ChevronRightIcon color={colors.textMuted} size={18} />
            </PressScale>
          );
        })}
        {setup.isBlocked && tasks.includes('sms') ? (
          <AppText variant="label" accessibilityLiveRegion="polite" style={{ color: colors.warningInk }} testID="setup-blocked">
            Turn on SMS in App info, Permissions. Then come back.
          </AppText>
        ) : null}
        {error ? (
          <AppText variant="label" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
            {error}
          </AppText>
        ) : null}
      </Card>
    </Animated.View>
  );
}

/** Rendered last on Home, so its scrim covers the whole screen. */
export function SetupSheet({ setup, asking, setAsking }: Props) {
  return (
    <SourceSheet
      source={asking}
      onAgree={(source) => {
        setAsking(null);
        setup.run(source);
      }}
      onClose={() => setAsking(null)}
    />
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 14 },
  words: { flex: 1, minWidth: 0 },
});
