// Wallet tile for the 2-column Home grid, from design/WalletsApp.dc.html (`tiles`): emoji
// circle, count chip, name, amount left with a Low or Overspent tag, and a thin accent
// progress bar. "Other" has no limit: it shows the amount spent and "No monthly limit".
// Styles follow the Settings "Wallet cards" choice:
// - soft: a 150° accent gradient over the card (38% to 8% accent), translucent card circles.
// - vivid: solid accent, text in the accent's on-colour, white 30% circles.
// - plain: the card surface, accent only in the bar.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { CountChip } from '@/components/chips';
import { AmountText } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { displayINR, fixedWhite } from '@/components/format';
import { PressScale } from '@/components/press-scale';
import { ProgressBar } from '@/components/progress-bar';
import { Notch } from '@/components/shapes';
import { StatusTag } from '@/components/status-tag';
import type { Paise } from '@/types/ledger';
import type { TileStyle } from '@/types/settings';
import { size, type ThemeColors, tint, tintAlpha, useTheme, type WalletAccent } from '@/theme';

/** From the hook: under 25% left is `low`, below zero is `overspent`, "Other" is `noLimit`. */
export type WalletTileStatus = 'normal' | 'low' | 'overspent' | 'noLimit';

type Props = {
  emoji: string;
  name: string;
  accent: WalletAccent;
  /** "9 spends". */
  countLabel: string;
  /** Amount left, or the amount spent for a `noLimit` wallet. */
  amount: Paise;
  /** Share left, 0 to 1. Ignored for `noLimit`. */
  progress: number;
  status: WalletTileStatus;
  tileStyle: TileStyle;
  /** True for the 2nd row and later: a notch cut at the top centre. */
  notch?: boolean;
  onPress: () => void;
  testID?: string;
};

const CIRCLE = 44;
const SOFT_FROM = tintAlpha.softTile + 0.16;
const SOFT_TO = Math.max(0.04, tintAlpha.softTile - 0.14);

type Look = { fg: string; muted: string; circle: string; chip: string; fill: string; track: string; amount: string };

function tileLook(tileStyle: TileStyle, accent: WalletAccent, overspent: boolean, colors: ThemeColors): Look {
  const accentColor = colors.wallet[accent];
  const dangerTrack = tint(colors.danger, tintAlpha.overspentTrack);
  if (tileStyle === 'vivid') {
    const fg = colors.onWallet[accent];
    const glass = tint(fixedWhite(colors), 0.3);
    return { fg, muted: tint(fg, 0.72), circle: glass, chip: glass, fill: fg, track: tint(fg, 0.2), amount: fg };
  }
  if (tileStyle === 'plain') {
    return {
      fg: colors.text,
      muted: colors.textMuted,
      circle: colors.cardAlt,
      chip: colors.cardAlt,
      fill: accentColor,
      track: overspent ? dangerTrack : colors.hairline,
      amount: overspent ? colors.dangerInk : colors.text,
    };
  }
  const glass = tint(colors.card, 0.7);
  return {
    fg: colors.text,
    muted: tint(colors.text, 0.62),
    circle: glass,
    chip: glass,
    fill: accentColor,
    track: overspent ? dangerTrack : tint(colors.text, 0.1),
    amount: overspent ? colors.dangerInk : colors.text,
  };
}

export function WalletTile({ emoji, name, accent, countLabel, amount, progress, status, tileStyle, notch, onPress, testID }: Props) {
  const { colors, radii } = useTheme();
  const overspent = status === 'overspent';
  const noLimit = status === 'noLimit';
  const look = tileLook(tileStyle, accent, overspent, colors);
  const bg = tileStyle === 'vivid' ? colors.wallet[accent] : colors.card;
  const tagLabel = status === 'low' ? ', Low' : overspent ? ', Overspent' : '';
  const shown = overspent ? Math.abs(amount) : amount;
  const label = noLimit
    ? `${name}, ${displayINR(amount)} spent, no monthly limit`
    : overspent
      ? `${name}, ${displayINR(shown)} over${tagLabel}`
      : `${name}, ${displayINR(amount)} left${tagLabel}`;

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${countLabel}`}
      onPress={onPress}
      testID={testID}
      containerStyle={styles.container}
      style={[styles.tile, { borderRadius: radii.tile, backgroundColor: bg }]}
    >
      {tileStyle === 'soft' ? <SoftGradient color={colors.wallet[accent]} radius={radii.tile} /> : null}
      {notch ? <Notch /> : null}
      <View style={styles.top}>
        <View style={[styles.circle, { backgroundColor: look.circle }]}>
          {/* The circle keeps its size at any font scale, so the emoji does too. */}
          <AppText variant="body" style={size.emoji.md} maxFontSizeMultiplier={1}>
            {emoji}
          </AppText>
        </View>
        <CountChip label={countLabel} backgroundColor={look.chip} color={look.fg} />
      </View>
      <AppText variant="label" style={[styles.name, { color: look.muted }]} numberOfLines={1}>
        {name}
      </AppText>
      <View style={styles.amountRow}>
        <AmountText amount={shown} variant="amount" style={[styles.amount, { color: look.amount }]} />
        {status === 'low' || overspent ? (
          <StatusTag
            kind={overspent ? 'overspent' : 'low'}
            // On a solid accent the tint tags lose contrast: use the tile's glass and text.
            backgroundColor={tileStyle === 'vivid' ? look.chip : undefined}
            color={tileStyle === 'vivid' ? look.fg : undefined}
          />
        ) : null}
        <AppText variant="label" style={{ color: look.muted }}>
          {noLimit ? 'spent' : overspent ? 'over' : 'left'}
        </AppText>
      </View>
      {noLimit ? (
        <AppText variant="micro" style={[styles.noLimit, { color: look.muted }]}>
          No monthly limit
        </AppText>
      ) : (
        <ProgressBar progress={overspent ? 0 : progress} fillColor={look.fill} trackColor={look.track} style={styles.bar} />
      )}
    </PressScale>
  );
}

/** The soft style's 150° gradient: accent 38% at the top left to 8% at the bottom right. */
function SoftGradient({ color, radius }: { color: string; radius: number }) {
  // Each tile needs its own gradient id: on web every inline SVG shares one id space.
  const id = `soft${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0.25" y1="0" x2="0.75" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={SOFT_FROM} />
            <Stop offset="1" stopColor={color} stopOpacity={SOFT_TO} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" rx={radius} ry={radius} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tile: { padding: 16, position: 'relative' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  name: { marginTop: 18 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, minHeight: 22 },
  amount: { flexShrink: 1 },
  bar: { marginTop: 12 },
  noLimit: { marginTop: 8 },
});
