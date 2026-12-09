// "Are <app> notifications on now?" (design `sh.appnotif`), shown on return from a UPI app's
// Android notification page. Used by onboarding step 6 and Settings > Payment detection.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryPill, SecondaryPill, TextLink } from '@/components/button';
import { Sheet } from '@/components/sheet';
import { UpiAppLogo, type UpiAppDisplay } from '@/components/upi-app';
import { useTheme } from '@/theme';

type Props = {
  /** The app being asked about, or null when the sheet is closed. */
  app: UpiAppDisplay | null;
  onYes: () => void;
  onNotYet: () => void;
  onAgain: () => void;
  onDismiss: () => void;
  /** A failed save, shown over the buttons. */
  error: string | null;
};

export function AppNotifSheet({ app, onYes, onNotYet, onAgain, onDismiss, error }: Props) {
  const { colors, type } = useTheme();
  // The last app stays in the sheet while it slides away.
  const [shown, setShown] = useState(app);
  if (app && app.id !== shown?.id) setShown(app);
  const name = shown?.name ?? '';

  return (
    <Sheet isPresented={app !== null} onDismiss={onDismiss} testID="app-notif-sheet">
      <View style={styles.body}>
        {shown ? <UpiAppLogo app={shown} size={64} /> : null}
        <Text accessibilityRole="header" style={[type.screenTitle, styles.center, { color: colors.text }]}>
          {`Are ${name} notifications on now?`}
        </Text>
        <Text style={[type.body, styles.center, styles.line, { color: colors.textMuted }]}>
          {`You just came back from ${name}'s notification settings. bapp takes your word until it sees a payment.`}
        </Text>
      </View>
      <View style={styles.actions}>
        {error ? (
          <Text style={[type.label, styles.center, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {`Couldn't save. ${error}`}
          </Text>
        ) : null}
        <PrimaryPill label="Yes, they're on" onPress={onYes} testID="app-notif-yes" />
        <SecondaryPill label="Not yet" onPress={onNotYet} surface="card" style={styles.stretch} testID="app-notif-not-yet" />
        <View style={styles.centerItems}>
          <TextLink label="Open settings again" onPress={onAgain} testID="app-notif-again" />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', gap: 8, paddingTop: 8 },
  center: { textAlign: 'center' },
  line: { maxWidth: 300 },
  actions: { gap: 8 },
  stretch: { alignSelf: 'stretch' },
  centerItems: { alignItems: 'center' },
});
