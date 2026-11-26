// Scan-only line icons from design/WalletsApp.dc.html (`wi-torch`, `wi-image`, `wi-link`,
// `wi-camera`): 24 grid, 1.5 stroke, round caps and joins, as in src/components/icons.
// TODO(components): move these into src/components/icons when that file next changes.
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

export const TorchIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z" />
    <Path d="M6 6h12M12 12v.01" />
  </Line>
);

export const ImageIcon = (p: IconProps) => (
  <Line {...p}>
    <Rect x={3} y={3} width={18} height={18} rx={2} />
    <Circle cx={9} cy={9} r={2} />
    <Path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
  </Line>
);

export const LinkIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <Path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Line>
);

export const ArrowRightIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M5 12h14M13 6l6 6-6 6" />
  </Line>
);

export const CameraIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
    <Circle cx={12} cy={13} r={3} />
  </Line>
);

export const MessageIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Line>
);

/** Switch between the back and front camera: a camera body split by two turn arrows. */
export const SwitchCameraIcon = (p: IconProps) => (
  <Line {...p}>
    <Path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
    <Path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" />
    <Circle cx={12} cy={12} r={3} />
    <Path d="m18 22-3-3 3-3" />
    <Path d="m6 2 3 3-3 3" />
  </Line>
);
