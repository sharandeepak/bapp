// Setting keys and value types from SPEC.md section 3.

export type ThemePreference = 'system' | 'light' | 'dark';

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'cred' | 'bhim';
export const UPI_APP_IDS: readonly UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'cred', 'bhim'];

/** design/README.md: Settings "Wallet cards" style. */
export type TileStyle = 'soft' | 'vivid' | 'plain';

export type Settings = {
  theme: ThemePreference;
  tileStyle: TileStyle;
  haptics: boolean;
  upiApps: UpiAppId[];
  preferredUpiApp: UpiAppId | null;
  onboardedAt: string | null;
  lastCycleKey: string | null;
  smsEnabled: boolean;
  lastSmsScanAt: string | null;
};

export type SettingKey = keyof Settings;
