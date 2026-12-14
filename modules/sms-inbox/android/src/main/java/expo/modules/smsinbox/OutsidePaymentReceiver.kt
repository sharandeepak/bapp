package expo.modules.smsinbox

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/** True while bapp's own screen is resumed. Set by SmsInboxModule's activity lifecycle hooks. */
object AppVisibility {
  @Volatile var foreground: Boolean = false
}

/**
 * SPEC.md section 5, payments made outside bapp. Runs for every incoming SMS, even when bapp is
 * closed, and shows OutsideCardActivity for a UPI debit that no bapp payment is waiting for and
 * that no card already showed for (a UPI app notification for the same payment, duplicate rule).
 * Android allows the background start because the app holds "Display over other apps".
 */
class OutsidePaymentReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    if (parts.isEmpty()) return
    val sender = parts[0].originatingAddress ?: return
    val body = parts.joinToString("") { it.messageBody ?: "" }
    val sms = DebitSmsParser.parse(sender, body) ?: return

    // The same broadcast delivered twice gives the same id, so it shows one card.
    val id = "sms-${parts[0].timestampMillis}-${(sender + body).hashCode()}"
    val signal = CardSignal(id, "sms", sms.amount, sms.upiRef, sms.payeeUpiId, System.currentTimeMillis())
    val state = OutsideCardStore.readState(context)
    // Rule 6: the account the SMS names, with the bank from its header (the app's published `smsBanks`).
    val account = state?.let { SmsAccountParser.parse(sender, body, it.smsBanks) } ?: SignalAccount.NONE
    PaymentCard.handle(context, sms, signal, sourceEnabled = state?.enabled == true, sourceLabel = null, account = account)
  }
}
