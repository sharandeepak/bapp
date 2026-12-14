package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** A payment signal as the card sees it. `source` is "sms" or "notification"; `atMs` is when it arrived. */
data class CardSignal(
  val id: String,
  val source: String,
  val amount: Long,
  val upiRef: String?,
  val payeeUpiId: String?,
  val atMs: Long,
)

/** A signal the card opened for. `paired`: a signal from the other source already matched it. */
data class CardedSignal(val signal: CardSignal, val paired: Boolean)

/**
 * Kotlin copy of src/services/signal-dedup.ts (.scratch/payment-signals/spec.md, duplicate rule):
 * one payment opens the card once. notification-parse-kotlin.test.ts checks the window and the rule
 * lines; the case table in signal-dedup.test.ts is the behaviour both follow.
 */
object SignalDedup {
  const val SAME_PAYMENT_MS = 10 * 60_000L

  /** Rules 1 to 3, for two signals from different sources. */
  fun samePayment(a: CardSignal, b: CardSignal): Boolean {
    if (a.source == b.source || a.amount != b.amount) return false
    if (a.upiRef != null && b.upiRef != null) {
      if (a.upiRef != b.upiRef) return false
    } else if (Math.abs(a.atMs - b.atMs) > SAME_PAYMENT_MS) {
      return false
    }
    if (a.payeeUpiId != null && b.payeeUpiId != null) return a.payeeUpiId.equals(b.payeeUpiId, ignoreCase = true)
    return true
  }

  /** Rule 4: the oldest unpaired carded signal that is the same payment. */
  fun pairFor(signal: CardSignal, recent: List<CardedSignal>): CardedSignal? =
    recent
      .sortedWith(compareBy<CardedSignal> { it.signal.atMs }.thenBy { it.signal.id })
      .firstOrNull { it.signal.id != signal.id && !it.paired && samePayment(signal, it.signal) }

  private fun fresh(recent: List<CardedSignal>, nowMs: Long) = recent.filter { nowMs - it.signal.atMs <= SAME_PAYMENT_MS }

  fun shouldOpenCard(signal: CardSignal, recent: List<CardedSignal>, nowMs: Long): Boolean {
    val kept = fresh(recent, nowMs)
    if (kept.any { it.signal.id == signal.id }) return false
    return pairFor(signal, kept) == null
  }

  fun recordCardDecision(signal: CardSignal, recent: List<CardedSignal>, nowMs: Long, opened: Boolean): List<CardedSignal> {
    val kept = fresh(recent, nowMs)
    if (kept.any { it.signal.id == signal.id }) return kept
    val partner = pairFor(signal, kept)
    if (partner != null) return kept.map { if (it.signal.id == partner.signal.id) it.copy(paired = true) else it }
    return if (opened) kept + CardedSignal(signal, false) else kept
  }
}

/**
 * The signals the card opened for in the last 10 minutes, shared by OutsidePaymentReceiver (SMS)
 * and PaymentNotificationListener. Kept apart from OutsideCardStore. Synchronized: an SMS and a
 * notification can arrive at the same moment.
 */
object RecentCards {
  private const val FILE = "bapp_recent_cards"
  private const val LIST = "carded"

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  /**
   * Decides and records in one step. `eligible` is every other card rule (access, setting,
   * pending bapp payment, "Ask about new merchants"). Returns true when the card should open.
   */
  @Synchronized
  fun decide(context: Context, signal: CardSignal, nowMs: Long, eligible: Boolean): Boolean {
    val recent = read(context)
    val open = eligible && SignalDedup.shouldOpenCard(signal, recent, nowMs)
    write(context, SignalDedup.recordCardDecision(signal, recent, nowMs, open))
    return open
  }

  private fun read(context: Context): List<CardedSignal> {
    val raw = prefs(context).getString(LIST, "[]") ?: "[]"
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).mapNotNull { i ->
        val o = array.optJSONObject(i) ?: return@mapNotNull null
        CardedSignal(
          CardSignal(
            id = o.optString("id"),
            source = o.optString("source"),
            amount = o.optLong("amount", 0L),
            upiRef = if (o.isNull("upiRef")) null else o.optString("upiRef"),
            payeeUpiId = if (o.isNull("payeeUpiId")) null else o.optString("payeeUpiId"),
            atMs = o.optLong("atMs", 0L),
          ),
          o.optBoolean("paired", false),
        )
      }
    } catch (e: Exception) {
      emptyList()
    }
  }

  private fun write(context: Context, list: List<CardedSignal>) {
    val array = JSONArray()
    for (c in list) {
      array.put(
        JSONObject().apply {
          put("id", c.signal.id)
          put("source", c.signal.source)
          put("amount", c.signal.amount)
          put("upiRef", c.signal.upiRef ?: JSONObject.NULL)
          put("payeeUpiId", c.signal.payeeUpiId ?: JSONObject.NULL)
          put("atMs", c.signal.atMs)
          put("paired", c.paired)
        },
      )
    }
    prefs(context).edit().putString(LIST, array.toString()).commit()
  }
}
