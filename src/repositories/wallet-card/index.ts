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
   * Asks the card to queue one payment per request, in the order given (oldest first), in one call,
   * for a source the native side does not read itself (bank email). The card applies every card
   * rule from the published state to each, shows the head of its queue, and adds the rest behind
   * it. Resolves how many it queued: 0 when every rule kept it shut, which includes any call while
   * bapp itself is in front (the app's own screens handle the payments then). An empty list sends
   * nothing. Throws, before sending anything, when a `signalAt` is not a valid time.
   */
  show(requests: CardRequest[]): Promise<number>;
}
