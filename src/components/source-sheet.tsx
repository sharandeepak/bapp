// What bapp reads, keeps and never reads, shown before Android or Google asks (SPEC.md section 7, F1).
// Google Play needs it before the SMS dialog.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { CheckLine } from '@/components/card-parts';
import { Sheet, SheetScroll } from '@/components/sheet';
import { useTheme } from '@/theme';

export type AskedSource = 'sms' | 'email';

const LAST_MONTH = 'First it adds up your last 30 days, to show you the real number.';

const WORDS: Record<AskedSource, { title: string; lead: string; does: string[]; never: string[]; note: string }> = {
  sms: {
    title: 'Read your bank SMS?',
    lead: 'bapp adds a payment when your bank texts you about it.',
    does: ['Reads bank messages about money leaving your account', 'Keeps the amount, shop, time and reference'],
    never: ['Never keeps the message itself', 'Never uses OTPs, chats or personal messages'],
    note: 'Everything stays on this phone. You can turn it off in Settings.',
  },
  email: {
    title: 'Read your bank emails?',
    lead: 'bapp adds a payment when your bank emails you about it.',
    does: ['Opens only emails sent by your bank', 'Keeps the amount, shop, time and reference'],
    never: ['Never keeps the email itself', 'Never sends, changes or deletes email'],
    note: 'Everything stays on this phone. Google asks you next. You can disconnect in Settings.',
  },
};

type Props = {
  /** The source to ask about, or null while closed. */
  source: AskedSource | null;
  /** Onboarding also adds up the last 30 days. */
  addsUp?: boolean;
  onAgree: (source: AskedSource) => void;
  onClose: () => void;
};

export function SourceSheet({ source, addsUp, onAgree, onClose }: Props) {
  const { colors } = useTheme();
  // Keeps the words up while the sheet slides away.
  const [last, setLast] = useState<AskedSource>('sms');
  if (source !== null && source !== last) setLast(source);
  const words = WORDS[source ?? last];

  return (
    <Sheet isPresented={source !== null} onDismiss={onClose} title={words.title} testID="source-sheet">
      <SheetScroll>
        <AppText variant="body" style={{ color: colors.textDetail }}>
          {addsUp ? `${words.lead} ${LAST_MONTH}` : words.lead}
        </AppText>
        {words.does.map((text) => (
          <CheckLine key={text} ok text={text} />
        ))}
        {words.never.map((text) => (
          <CheckLine key={text} ok={false} text={text} />
        ))}
        <AppText variant="label" style={{ color: colors.textDetail }}>
          {words.note}
        </AppText>
      </SheetScroll>
      <View style={styles.actions}>
        <PrimaryPill label="Agree and allow" onPress={() => source && onAgree(source)} testID="source-agree" />
        <View style={styles.center}>
          <TextLink label="Not now" onPress={onClose} testID="source-not-now" />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 4 },
  center: { alignItems: 'center' },
});
