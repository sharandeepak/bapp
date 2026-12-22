// The quick-add list (design `subs-add`): search, tiles of the eight common services, and "Something
// else", which takes the typed name along. The other services follow below.
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AccentFill } from '@/components/accent-fill';
import { AppText } from '@/components/app-text';
import { PlusIcon, SearchIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import { CirclePressable } from '@/components/press-scale';
import { TextPillInput } from '@/components/text-pill-input';
import { useHaptics } from '@/hooks/use-haptics';
import { findServices, type QuickAddService } from '@/hooks/use-subscription-editor';
import { fontScaleCap, radii, type, useLayout, useTheme } from '@/theme';

const GAP = 8;
const TILE_PADDING = 12;
/** The longest single word on a tile, "JioHotstar", at font scale 1. */
const WORD = 68;

type Props = { onPick: (service: QuickAddService) => void; onCustom: (name: string) => void };

export function ServiceGrid({ onPick, onCustom }: Props) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const { windowWidth, columnInset } = useLayout();
  const { fontScale } = useWindowDimensions();
  const tile = 2 * TILE_PADDING + WORD * fontScaleCap(type.subsDetailStrong.maxScale, fontScale);
  // Two to a row when a word would break inside a third.
  const cell = windowWidth - 2 * columnInset + GAP >= 3 * (tile + GAP) ? styles.third : styles.half;

  const { first, more } = findServices(query);
  const tileOf = (service: QuickAddService) => (
    <CirclePressable
      key={service.key}
      accessibilityRole="button"
      accessibilityLabel={service.name}
      onPress={() => {
        haptics.impact('light');
        onPick(service);
      }}
      testID={`service-${service.key}`}
      containerStyle={cell}
      style={styles.tile}
    >
      <AccentFill color={colors.wallet[service.accent]} from={0.52} to={0.2} />
      <InitialsBadge square onPanel initials={service.initials} accent={service.accent} />
      <AppText variant="subsDetailStrong" style={[styles.name, { color: colors.text }]} numberOfLines={2}>
        {service.name}
      </AppText>
    </CirclePressable>
  );

  return (
    <View style={styles.root}>
      <AppText variant="sheetTitle" accessibilityRole="header" style={{ color: colors.text }}>
        What do you pay for?
      </AppText>
      <TextPillInput large icon={SearchIcon} value={query} onChangeText={setQuery} placeholder="Search services" accessibilityLabel="Search services" maxLength={40} testID="service-search" />
      <View style={styles.grid}>
        {first.map(tileOf)}
        <CirclePressable
          accessibilityRole="button"
          accessibilityLabel={typed ? `Add ${typed}` : 'Something else'}
          onPress={() => {
            haptics.impact('light');
            onCustom(typed);
          }}
          testID="service-custom"
          containerStyle={cell}
          style={[styles.tile, styles.custom, { borderColor: colors.dash }]}
        >
          <View style={[styles.plus, { backgroundColor: colors.cardAlt }]}>
            <PlusIcon color={colors.text} size={20} />
          </View>
          <AppText variant="subsDetailStrong" style={[styles.name, { color: colors.text }]} numberOfLines={2}>
            {typed ? `Add “${typed}”` : 'Something else'}
          </AppText>
        </CirclePressable>
      </View>
      {more.length > 0 ? (
        <>
          <AppText variant="subsDetail" accessibilityRole="header" style={[styles.more, { color: colors.textMuted }]}>
            More services
          </AppText>
          <View style={styles.grid}>{more.map(tileOf)}</View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -GAP / 2 },
  // Shares of the row with the gap as padding, so any width fits exactly.
  third: { width: '33.333%', padding: GAP / 2 },
  half: { width: '50%', padding: GAP / 2 },
  tile: { flexGrow: 1, minHeight: 112, padding: TILE_PADDING, justifyContent: 'space-between', gap: 10, borderRadius: radii.card, overflow: 'hidden' },
  // The border takes its width out of the padding, so the words line up with the other tiles.
  custom: { borderWidth: 1.5, borderStyle: 'dashed' },
  plus: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  name: { lineHeight: 16 },
  more: { paddingLeft: 4 },
});
