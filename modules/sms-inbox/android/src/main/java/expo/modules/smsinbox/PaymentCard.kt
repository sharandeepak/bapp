package expo.modules.smsinbox

import android.content.Context
import android.content.Intent
import android.provider.Settings
import java.util.UUID

/**
 * One debit to put on the card: the debit, its signal, where it was seen, the account it names, and
 * `sourceEnabled`, an extra gate from the caller (the source's own setting comes from the card state).
 */
data class CardAsk(
  val debit: DebitSms,
  val signal: CardSignal,
  val sourceLabel: String?,
  val account: SignalAccount = SignalAccount.NONE,
  val sourceEnabled: Boolean = true,
)

/**
 * SPEC.md section 5, payments made outside bapp: whether a debit signal joins the wallet card
 * queue, and the launch. Shared by OutsidePaymentReceiver (bank SMS), PaymentNotificationListener
 * (UPI app notifications) and SmsInboxModule's `showCardsAsync` (signals the app finds, such as
 * bank email), so all follow one rule, including the duplicate rule: one payment asks once
 * (RecentCards). Design pass 1: the card shows the queue one debit at a time, oldest first; a debit
 * that arrives while it is open joins the end.
 */
object PaymentCard {
  /** A card started this recently may not have reached onCreate yet, so `showing` is still false. */
  private const val LAUNCH_GRACE_MS = 5_000L

  /** When the card was last started. A debit that arrives before the card shows joins its queue. */
  @Volatile private var launchedAtMs = 0L

  /**
   * `sourceEnabled`: an extra gate from the caller. The source's own setting comes from the card
   * state (`sourceOn`), so a caller that passes true still respects it.
   * `sourceLabel`: where the card says the payment was seen ("GPay"); null keeps the card's "Bank SMS".
   * `account`: the bank and account the signal names, for rule 6 (tracked accounts).
   * Returns true when the debit joined the queue and the card was asked to show. With no published
   * state (the app has not run since install or update) nothing queues and nothing is recorded:
   * the next scan finds the signal.
   */
  fun handle(
    context: Context,
    debit: DebitSms,
    signal: CardSignal,
    sourceEnabled: Boolean,
    sourceLabel: String?,
    account: SignalAccount = SignalAccount.NONE,
  ): Boolean = handleAll(context, listOf(CardAsk(debit, signal, sourceLabel, account, sourceEnabled))) == 1

  /**
   * Queues every debit in `asks` that may open a card, in the order given (the app sends them
   * oldest first), then shows the card once. Returns how many joined the queue.
   */
  fun handleAll(context: Context, asks: List<CardAsk>): Int {
    val state = OutsideCardStore.readState(context) ?: return 0
    val nowMs = System.currentTimeMillis()
    var queued = 0
    // No card on screen or starting: anything left in the queue is from a card that died without
    // closing, so the first debit of this batch starts a fresh queue. The rest of the batch joins
    // after it.
    var fresh = !OutsideCardActivity.showing && nowMs - launchedAtMs > LAUNCH_GRACE_MS
    for (ask in asks) {
      if (enqueue(context, state, ask, nowMs, fresh)) {
        queued += 1
        fresh = false
      }
    }
    if (queued > 0 && !launch(context)) {
      // Some phones block background starts (for example MIUI's pop-up permission). The signals
      // still reach the app's next scan: a known shop's debit is added, anything else goes to To review.
      if (!OutsideCardActivity.showing) OutsideCardStore.clearQueue(context)
      return 0
    }
    return queued
  }

  /** The card rules for one debit, then the queue. True when it joined the queue. */
  private fun enqueue(context: Context, state: CardState, ask: CardAsk, nowMs: Long, fresh: Boolean): Boolean {
    val (debit, signal, sourceLabel, account, sourceEnabled) = ask
    val rules = state.rules
    // The app's own scan handles it. Recorded, so the other source's signal for it asks nothing later.
    if (AppVisibility.foreground) {
      RecentCards.decide(context, signal, nowMs, eligible = true, windowMs = rules.samePaymentMs, keepMs = rules.keepCardedMs)
      return false
    }
    val block = CardDecision.block(signal, account, state, nowMs)
    val eligible = sourceEnabled && block == null && state.wallets.isNotEmpty() && Settings.canDrawOverlays(context)
    // Always decide, so a second signal pairs with the first even when this one asks nothing. A
    // signal held back for a bapp payment is kept, so that payment's next signal asks nothing either.
    val remember = block != null && CardDecision.remembers(block)
    if (!RecentCards.decide(context, signal, nowMs, eligible, rules.samePaymentMs, rules.keepCardedMs, remember)) return false

    val suggested = OutsideCard.suggest(state, debit)
    val known = suggested?.takeIf { it.sure }?.walletId
    val choiceId = UUID.randomUUID().toString()
    // A known shop's debit is added even if the card is closed before it shows; Add or Not a spend
    // replaces this choice. Its time is the signal time, so the scan matches it to the signal it
    // saves. A guess records nothing, so closing the card leaves it for To review.
    if (known != null) {
      OutsideCardStore.putChoice(context, CardChoice(choiceId, debit.amount, debit.upiRef, debit.payeeUpiId, signal.atMs, known, "auto", nowMs))
    }
    val card = QueuedCard(
      choiceId = choiceId,
      signalId = signal.id,
      amount = debit.amount,
      upiRef = debit.upiRef,
      payeeUpiId = debit.payeeUpiId,
      payeeName = debit.payeeName,
      receivedAtMs = signal.atMs,
      sourceLabel = sourceLabel,
      knownWalletId = known,
      guessedWalletId = suggested?.takeIf { !it.sure }?.walletId,
    )
    OutsideCardStore.enqueue(context, card, fresh)
    return true
  }

  /** Starts the card, or tells the open one (singleTop, so `onNewIntent`) that the queue grew. */
  private fun launch(context: Context): Boolean {
    val intent = Intent(context, OutsideCardActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    return try {
      context.startActivity(intent)
      launchedAtMs = System.currentTimeMillis()
      true
    } catch (e: Exception) {
      false
    }
  }
}
