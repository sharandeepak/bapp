package expo.modules.smsinbox

import android.content.Context
import android.content.Intent
import android.provider.Settings
import java.util.UUID

/**
 * SPEC.md section 5, payments made outside bapp: whether a debit signal opens OutsideCardActivity,
 * and the launch. Shared by OutsidePaymentReceiver (bank SMS), PaymentNotificationListener (UPI app
 * notifications) and SmsInboxModule's `showCardAsync` (signals the app finds, such as bank email),
 * so all follow one rule, including the duplicate rule: one payment opens the card once (RecentCards).
 */
object PaymentCard {
  /**
   * `sourceEnabled`: an extra gate from the caller. The source's own setting comes from the card
   * state (`sourceOn`), so a caller that passes true still respects it.
   * `sourceLabel`: where the card says the payment was seen ("GPay"); null keeps the card's "Bank SMS".
   * `account`: the bank and account the signal names, for rule 6 (tracked accounts).
   * `signal.atMs` is the signal time; the duplicate list and rule 5 (fresh) use the phone clock as now.
   * Returns true when the card opened. With no published state (the app has not run since install
   * or update) nothing opens and nothing is recorded: the next scan finds the signal.
   */
  fun handle(
    context: Context,
    debit: DebitSms,
    signal: CardSignal,
    sourceEnabled: Boolean,
    sourceLabel: String?,
    account: SignalAccount = SignalAccount.NONE,
  ): Boolean {
    val state = OutsideCardStore.readState(context) ?: return false
    val windowMs = state.rules.samePaymentMs
    val nowMs = System.currentTimeMillis()
    // The app's own scan handles it. Recorded, so the other source's signal for it shows no card later.
    if (AppVisibility.foreground) {
      RecentCards.decide(context, signal, nowMs, eligible = true, windowMs = windowMs)
      return false
    }
    val known = OutsideCard.knownWallet(state, debit)
    val eligible =
      sourceEnabled &&
        CardDecision.block(signal, account, state, nowMs) == null &&
        state.wallets.isNotEmpty() &&
        Settings.canDrawOverlays(context) &&
        (known != null || state.askNewMerchants)
    // Always decide, so a second signal pairs with the first even when this one shows no card.
    if (!RecentCards.decide(context, signal, nowMs, eligible, windowMs)) return false

    val choiceId = UUID.randomUUID().toString()
    // A known merchant is added even if the card is closed at once; Change replaces this choice.
    // Its time is the signal time, so the scan matches it to the signal it saves.
    if (known != null) {
      OutsideCardStore.putChoice(context, CardChoice(choiceId, debit.amount, debit.upiRef, debit.payeeUpiId, signal.atMs, known, "auto", nowMs))
    }

    val card = Intent(context, OutsideCardActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
      putExtra(OutsideCardActivity.EXTRA_CHOICE_ID, choiceId)
      putExtra(OutsideCardActivity.EXTRA_AMOUNT, debit.amount)
      putExtra(OutsideCardActivity.EXTRA_UPI_REF, debit.upiRef)
      putExtra(OutsideCardActivity.EXTRA_PAYEE_UPI, debit.payeeUpiId)
      putExtra(OutsideCardActivity.EXTRA_PAYEE_NAME, debit.payeeName)
      putExtra(OutsideCardActivity.EXTRA_PAYEE_LABEL, debit.payeeName ?: debit.payeeUpiId)
      putExtra(OutsideCardActivity.EXTRA_RECEIVED_AT, signal.atMs)
      putExtra(OutsideCardActivity.EXTRA_KNOWN_WALLET, known)
      if (sourceLabel != null) putExtra(OutsideCardActivity.EXTRA_SOURCE_LABEL, sourceLabel)
    }
    return try {
      context.startActivity(card)
      true
    } catch (e: Exception) {
      // Some phones block background starts (for example MIUI's pop-up permission). The signal
      // still reaches the app's next scan: a known merchant is added, anything else goes to To review.
      false
    }
  }
}
