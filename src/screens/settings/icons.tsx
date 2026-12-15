// Line icons the Settings and Onboarding screens need that `src/components/icons` lacks yet.
// Paths are the design's `wi-*` symbols (design/WalletsApp.dc.html): 24 grid, 1.5 stroke,
// round caps and joins. Move them into `src/components/icons` when that file next changes.
import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { IconProps } from '@/components/icons';

function Line({ color, size, children }: IconProps & { children: ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}

export const ContrastIcon = (p: IconProps) => (
  <Line {...p}>
    <Circle cx={12} cy={12} r={10} />
    <Path d="M12 18a6 6 0 0 0 0-12v12z" />
  </Line>
);

export const WalletIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
    <Path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
  </Line>
);

export const VibrateIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="m2 8 2 2-2 2 2 2-2 2M22 8l-2 2 2 2-2 2 2 2" />
    <Rect x={8} y={5} width={8} height={14} rx={1} />
  </Line>
);

export const ArchiveIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={2} y={3} width={20} height={5} rx={1} />
    <Path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" />
  </Line>
);

export const PhoneIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={5} y={2} width={14} height={20} rx={2} />
    <Path d="M12 18h.01" />
  </Line>
);

/** Bank email: an envelope. */
export const MailIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={3} y={5} width={18} height={14} rx={2} />
    <Path d="m3 7 9 6 9-6" />
  </Line>
);

export const MessageIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Line>
);

/** Payment cards: a small card over a screen. */
export const CardIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={5} y={2} width={14} height={20} rx={2} />
    <Rect x={7} y={12} width={10} height={6} rx={1.5} />
  </Line>
);

export const CameraIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
    <Circle cx={12} cy={13} r={3} />
  </Line>
);

export const DownloadIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
  </Line>
);

export const BellIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Line>
);

/** The wallet card over another app (design `wi-layers`). */
export const LayersIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={3} y={9} width={18} height={12} rx={3} />
    <Path d="M7 5h10" />
  </Line>
);

export const SunIcon = (p: IconProps) => (
  <Line {...p}>
    <Circle cx={12} cy={12} r={4} />
    <Path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </Line>
);

export const MoonIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
  </Line>
);
