import type { CardAccess, CardChoice, CardRequest, CardState } from '@/types/payments';

/**
 * The wallet card (SPEC.md section 5, payments made outside bapp): the native card shown over other
 * apps, the state it reads and the choices made on it. Every signal source uses it. Real on the
 * Android custom build, a fake elsewhere.
 */
export interface WalletCardRepository {
  /** Whether the card can show. `unavailable` outside the Android custom build. */
  access(): Promise<CardAccess>;
  /** Asks for SMS receive permission, then opens the "Display over other apps" page if still needed. Returns the access before that page. */
  requestAccess(): Promise<CardAccess>;
  /** Replaces the copy the card reads. */
  publishState(state: CardState): Promise<void>;
  /** Choices made on the card that no scan has used yet. */
  listChoices(): Promise<CardChoice[]>;
  /** Removes used or stale choices. Unknown ids are skipped. */
  removeChoices(ids: string[]): Promise<void>;
  /**
   * Asks the card to open for one signal from a source the native side does not read itself (bank
   * email). The card still applies every card rule from the published state. Resolves true when it
   * opened; false when a rule kept it shut, which includes any call while bapp itself is in front
   * (the app's own screens handle the payment then). Throws when `signalAt` is not a valid time.
   */
  show(request: CardRequest): Promise<boolean>;
}
