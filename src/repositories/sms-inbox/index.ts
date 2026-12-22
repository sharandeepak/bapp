import type { PermissionState } from '@/types/device';
import type { InboxSms } from '@/types/payments';

/**
 * Reads the phone's SMS inbox (SPEC.md section 5). Real on the Android custom build, a fake elsewhere.
 * The wallet card has its own repository (`wallet-card`).
 */
export interface SmsInboxRepository {
  permission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  /** Messages received at or after `iso`, oldest first. */
  readSince(iso: string): Promise<InboxSms[]>;
  /** Fake readers only (web, Expo Go): the "Simulate bank SMS" dev panel pushes a message here. */
  simulate?(sms: InboxSms): void;
  /** Development builds on the fake reader only: made-up SMS for the screens that show the last 30 days. `readSince` never returns them. */
  sampleMonth?(now: string): InboxSms[];
}
