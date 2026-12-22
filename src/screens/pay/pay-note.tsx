// "Add a note" under the amount: a small link until it is tapped, then a text field. It closes again
// when left empty, because most payments have no note.
import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressScale } from '@/components/press-scale';
import { TextPillInput } from '@/components/text-pill-input';
import { size, useTheme } from '@/theme';

const MAX_LENGTH = 80;

export function PayNote({ note, onChange }: { note: string; onChange: (note: string) => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(note !== '');

  // Android's back button hides the keyboard but leaves the field focused, so an empty note would stay
  // open and the keyboard would come back when a sheet closes. Hiding the keyboard ends the edit.
  useEffect(() => {
    if (!open) return;
    const subscription = Keyboard.addListener('keyboardDidHide', () => Keyboard.dismiss());
    return () => subscription.remove();
  }, [open]);

  if (!open) {
    return (
      <PressScale accessibilityRole="button" onPress={() => setOpen(true)} testID="pay-add-note" style={[styles.link, { minHeight: size.minTouch }]}>
        <AppText variant="secondaryPill" style={{ color: colors.textDetail }}>
          Add a note
        </AppText>
      </PressScale>
    );
  }
  return (
    <View style={styles.field}>
      <TextPillInput
        value={note}
        onChangeText={onChange}
        placeholder="Add a note"
        accessibilityLabel="Note"
        surface="canvas"
        maxLength={MAX_LENGTH}
        autoFocus
        onBlur={() => setOpen(note !== '')}
        testID="pay-note"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  link: { justifyContent: 'center', paddingHorizontal: 16 },
  field: { width: '100%', maxWidth: 280, paddingVertical: 4 },
});
