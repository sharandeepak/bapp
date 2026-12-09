import type { PermissionState } from '@/types/device';
import type { CardAccess, CardChoice, CardState, InboxSms } from '@/types/payments';

/** Reads the phone's SMS inbox (SPEC.md section 5). Real on the Android custom build, a fake elsewhere. */
export interface SmsInboxRepository {
  permission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  /** Messages received at or after `iso`, oldest first. */
  readSince(iso: string): Promise<InboxSms[]>;
  /** Fake readers only (web, Expo Go): the "Simulate bank SMS" dev panel pushes a message here. */
  simulate?(sms: InboxSms): void;

  // SPEC.md section 5, payments made outside bapp. The card runs in the same native module.

  /** Whether the card can show. `unavailable` outside the Android custom build. */
  cardAccess(): Promise<CardAccess>;
  /** Asks for SMS receive permission, then opens the "Display over other apps" page if still needed. Returns the access before that page. */
  requestCardAccess(): Promise<CardAccess>;
  /** Replaces the copy the card reads. */
  publishCardState(state: CardState): Promise<void>;
  /** Choices made on the card that no scan has used yet. */
  listCardChoices(): Promise<CardChoice[]>;
  /** Removes used or stale choices. Unknown ids are skipped. */
  removeCardChoices(ids: string[]): Promise<void>;
}
