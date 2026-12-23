// Line icons from design/WalletsApp.dc.html (the `wi-*` symbols): 24 grid, 1.5 stroke,
// round caps and joins. Icons are decorative; the control around them carries the label.
import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconProps = { color: string; size: number };

function LineIcon({ color, size, strokeWidth = 1.5, children }: IconProps & { strokeWidth?: number; children: ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

/** Dot icons (kebab, grip) are filled circles, not strokes. */
function DotIcon({ color, size, dots }: IconProps & { dots: [number, number][] }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {dots.map(([cx, cy]) => (
        <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.5} fill={color} />
      ))}
    </Svg>
  );
}

export const HomeIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    <Path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </LineIcon>
);

export const InboxIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M22 12h-6l-2 3h-4l-2-3H2" />
    <Path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
  </LineIcon>
);

export const ListIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M3 6h.01M3 12h.01M3 18h.01M8 6h13M8 12h13M8 18h13" />
  </LineIcon>
);

export const GearIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <Circle cx={12} cy={12} r={3} />
  </LineIcon>
);

export const QrIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Rect x={3} y={3} width={6} height={6} rx={1.5} />
    <Rect x={15} y={3} width={6} height={6} rx={1.5} />
    <Rect x={3} y={15} width={6} height={6} rx={1.5} />
    <Path d="M15 15h2.5v2.5M21 15v.01M15 21h.01M18 21h3v-3M12 3v4M12 11v1h-1M3 12h4M12 16v5M16 12h5" />
  </LineIcon>
);

export const BackIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="m15 18-6-6 6-6" />
  </LineIcon>
);

export const ChevronRightIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="m9 18 6-6-6-6" />
  </LineIcon>
);

export const ChevronDownIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="m6 9 6 6 6-6" />
  </LineIcon>
);

export const KebabIcon = (p: IconProps) => (
  <DotIcon
    {...p}
    dots={[
      [12, 5],
      [12, 12],
      [12, 19],
    ]}
  />
);

export const GripIcon = (p: IconProps) => (
  <DotIcon
    {...p}
    dots={[
      [9, 6],
      [9, 12],
      [9, 18],
      [15, 6],
      [15, 12],
      [15, 18],
    ]}
  />
);

export const CloseIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M18 6 6 18M6 6l12 12" />
  </LineIcon>
);

export const ScanIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10" />
  </LineIcon>
);

export const PlusIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M5 12h14M12 5v14" />
  </LineIcon>
);

export const MinusIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M5 12h14" />
  </LineIcon>
);

export const CheckIcon = (p: IconProps) => (
  <LineIcon {...p} strokeWidth={2}>
    <Path d="M20 6 9 17l-5-5" />
  </LineIcon>
);

/** The keypad's delete key. */
export const DeleteIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
    <Path d="m12 9 6 6M18 9l-6 6" />
  </LineIcon>
);

export const LockIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Rect x={3} y={11} width={18} height={11} rx={2} />
    <Path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </LineIcon>
);

export const SmileIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Circle cx={12} cy={12} r={10} />
    <Path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />
  </LineIcon>
);

export const SearchIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Circle cx={11} cy={11} r={8} />
    <Path d="m21 21-4.3-4.3" />
  </LineIcon>
);

export const AlertIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
    <Path d="M12 9v4M12 17h.01" />
  </LineIcon>
);

export const ResetIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <Path d="M3 3v5h5" />
  </LineIcon>
);

/** Two circling arrows: Refresh. */
export const RefreshIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <Path d="M21 3v5h-5" />
    <Path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <Path d="M8 16H3v5" />
  </LineIcon>
);

export const PencilIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
  </LineIcon>
);

export const CalendarIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Rect x={3} y={4} width={18} height={18} rx={2} />
    <Path d="M16 2v4M8 2v4M3 10h18" />
  </LineIcon>
);

export const InfoIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Circle cx={12} cy={12} r={10} />
    <Path d="M12 16v-4M12 8h.01" />
  </LineIcon>
);

export const ClockIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Circle cx={12} cy={12} r={10} />
    <Path d="M12 6v6l4 2" />
  </LineIcon>
);

export const ShieldIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <Path d="m9 12 2 2 4-4" />
  </LineIcon>
);

export const ArrowInIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M17 7 7 17M17 17H7V7" />
  </LineIcon>
);

export const RepeatIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="m17 2 4 4-4 4" />
    <Path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <Path d="m7 22-4-4 4-4" />
    <Path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </LineIcon>
);

export const RunwayIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M12 3v6" />
    <Circle cx={12} cy={12} r={3} />
    <Path d="M12 15v6" />
  </LineIcon>
);

export const ChartIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M3 3v16a2 2 0 0 0 2 2h16" />
    <Path d="M18 17V9M13 17V5M8 17v-3" />
  </LineIcon>
);

export const WalletIcon = (p: IconProps) => (
  <LineIcon {...p}>
    <Path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
    <Path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
  </LineIcon>
);
