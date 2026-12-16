package expo.modules.smsinbox

/** The bank and account a signal names, for rule 6. Null when it names none (a UPI notification). */
data class SignalAccount(val bankId: String?, val last4: String?) {
  companion object {
    val NONE = SignalAccount(null, null)
  }
}

/**
 * Kotlin copy of `cardBlock` and `cardDecision` in src/services/outside-card.ts (SPEC.md section 5,
 * payments made outside bapp, rules 1 and 4 to 6, and the duplicate rule). The numbers come from
 * the published state; modules/sms-inbox/contract/card-rules.json (cardDecision) runs the same rows
 * on both sides. Access and "Display over other apps" stay in PaymentCard.
 */
object CardDecision {
  /**
   * The first rule `signal` fails, or null: "source-off" (its setting; a bank email's gate is its
   * connected mailbox, so it has none here), "stale" (signal time older than its source's window,
   * `CardRules.freshMsFor`, or more than `freshMs` ahead of the clock), "pending" (a bapp payment
   * it may belong to, `OutsideCard.nearHold`), "account" (its account does not count).
   */
  fun block(signal: CardSignal, account: SignalAccount, state: CardState, nowMs: Long): String? {
    if ((signal.source == "sms" && !state.enabled) || (signal.source == "notification" && !state.notificationsEnabled)) return "source-off"
    val ageMs = nowMs - signal.atMs
    if (ageMs > state.rules.freshMsFor(signal.source) || -ageMs > state.rules.freshMs) return "stale"
    if (OutsideCard.nearHold(state, signal)) return "pending"
    if (!accountCounts(account, state.accounts)) return "account"
    return null
  }

  /**
   * Whether the duplicate list keeps a signal with this verdict (`cardRemembers` in
   * src/services/outside-card.ts): one that opened a card, and one held back for a bapp payment, so
   * the payment's next signal pairs with it once the payment is confirmed and its hold changes.
   */
  fun remembers(verdict: String): Boolean = verdict == "open" || verdict == "pending"

  /** "open", "carded" (the payment opened a card already), or the rule `block` names. */
  fun decide(signal: CardSignal, account: SignalAccount, state: CardState, recent: List<CardedSignal>, nowMs: Long): String =
    block(signal, account, state, nowMs)
      ?: if (SignalDedup.shouldOpenCard(signal, recent, nowMs, state.rules.samePaymentMs, state.rules.keepCardedMs)) "open" else "carded"

  /**
   * `accountVerdict` in src/services/tracked-accounts.ts, "count" only: no bank, or before the
   * pick, counts; a named account counts when tracked; no account counts when exactly one account
   * at that bank is tracked.
   */
  private fun accountCounts(account: SignalAccount, accounts: CardAccounts): Boolean {
    val bankId = account.bankId ?: return true
    if (!accounts.picked) return true
    val last4 = account.last4 ?: return accounts.list.count { it.bankId == bankId && it.state == "tracked" } == 1
    return accounts.list.any { it.bankId == bankId && it.last4 == last4 && it.state == "tracked" }
  }
}
