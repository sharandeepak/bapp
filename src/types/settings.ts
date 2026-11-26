// Setting keys and value types from SPEC.md section 3.

export type ThemePreference = 'system' | 'light' | 'dark';

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'cred' | 'bhim';

export type Settings = {
  theme: ThemePreference;
  haptics: boolean;
  upiApps: UpiAppId[];
  preferredUpiApp: UpiAppId | null;
  onboardedAt: string | null;
  lastCycleKey: string | null;
  smsEnabled: boolean;
  lastSmsScanAt: string | null;
};

export type SettingKey = keyof Settings;
