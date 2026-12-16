package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * A payment signal as the card sees it. `source` is "sms", "notification", or a source the app
 * sends through `showCardAsync` (bank email); `atMs` is the signal time.
 */
data class CardSignal(
  val id: String,
  val source: String,
  val amount: Long,
  val upiRef: String?,
  val payeeUpiId: String?,
  val atMs: Long,
)

/**
 * A signal the card opened for. `pairedWith`: the sources whose signal for the same payment already
 * joined it (one signal per source, ticket 11), so a third source still finds it.
 */
data class CardedSignal(val signal: CardSignal, val pairedWith: Set<String>)

/**
 * Kotlin copy of src/services/signal-dedup.ts (.scratch/payment-signals/spec.md, duplicate rule):
 * one payment opens the card once. `windowMs` is `CardRules.samePaymentMs` from the published
 * state, and `keepMs` (`CardRules.keepCardedMs`) how long a carded signal is kept, so a bank email
 * read hours after its SMS still pairs with it. modules/sms-inbox/contract/card-rules.json runs the
 * same rows on both sides.
 */
object SignalDedup {
  /** Rules 1 to 3, for two signals from different sources. */
  fun samePayment(a: CardSignal, b: CardSignal, windowMs: Long): Boolean {
    if (a.source == b.source || a.amount != b.amount) return false
    if (a.upiRef != null && b.upiRef != null) {
      if (a.upiRef != b.upiRef) return false
    } else if (Math.abs(a.atMs - b.atMs) > windowMs) {
      return false
    }
    if (a.payeeUpiId != null && b.payeeUpiId != null) return a.payeeUpiId.equals(b.payeeUpiId, ignoreCase = true)
    return true
  }

  /** Rule 4: the oldest carded signal that is the same payment and that no signal from `signal`'s source joined yet. */
  fun pairFor(signal: CardSignal, recent: List<CardedSignal>, windowMs: Long): CardedSignal? =
    recent
      .sortedWith(compareBy<CardedSignal> { it.signal.atMs }.thenBy { it.signal.id })
      .firstOrNull { it.signal.id != signal.id && signal.source !in it.pairedWith && samePayment(signal, it.signal, windowMs) }

  private fun fresh(recent: List<CardedSignal>, nowMs: Long, keepMs: Long) = recent.filter { nowMs - it.signal.atMs <= keepMs }

  fun shouldOpenCard(signal: CardSignal, recent: List<CardedSignal>, nowMs: Long, windowMs: Long, keepMs: Long = windowMs): Boolean {
    val kept = fresh(recent, nowMs, keepMs)
    if (kept.any { it.signal.id == signal.id }) return false
    return pairFor(signal, kept, windowMs) == null
  }

  fun recordCardDecision(signal: CardSignal, recent: List<CardedSignal>, nowMs: Long, opened: Boolean, windowMs: Long, keepMs: Long = windowMs): List<CardedSignal> {
    val kept = fresh(recent, nowMs, keepMs)
    if (kept.any { it.signal.id == signal.id }) return kept
    val partner = pairFor(signal, kept, windowMs)
    if (partner != null) return kept.map { if (it.signal.id == partner.signal.id) it.copy(pairedWith = it.pairedWith + signal.source) else it }
    return if (opened) kept + CardedSignal(signal, emptySet()) else kept
  }
}

/**
 * The signals the card opened for within `CardRules.keepCardedMs`, shared by OutsidePaymentReceiver
 * (SMS), PaymentNotificationListener and bank email requests. Kept apart from OutsideCardStore.
 * Synchronized: an SMS and a notification can arrive at the same moment.
 */
object RecentCards {
  private const val FILE = "bapp_recent_cards"
  private const val LIST = "carded"

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  /**
   * Decides and records in one step. `eligible` is every other card rule (CardDecision.block and
   * access). `remember`: keep the signal even when no card opens (`CardDecision.remembers`).
   * `nowMs` is the phone clock. `windowMs` is the published duplicate window and `keepMs` how long
   * a carded signal is kept. Returns true when the card should open.
   */
  @Synchronized
  fun decide(context: Context, signal: CardSignal, nowMs: Long, eligible: Boolean, windowMs: Long, keepMs: Long, remember: Boolean = false): Boolean {
    val recent = read(context)
    val open = eligible && SignalDedup.shouldOpenCard(signal, recent, nowMs, windowMs, keepMs)
    write(context, SignalDedup.recordCardDecision(signal, recent, nowMs, open || remember, windowMs, keepMs))
    return open
  }

  private fun read(context: Context): List<CardedSignal> {
    val raw = prefs(context).getString(LIST, "[]") ?: "[]"
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).mapNotNull { i ->
        val o = array.optJSONObject(i) ?: return@mapNotNull null
        val source = o.optString("source")
        val joined = o.optJSONArray("pairedWith")
        val pairedWith = when {
          joined != null -> (0 until joined.length()).map { joined.optString(it) }.toSet()
          // Written by a build before ticket 16: only SMS and notifications carded, so the other one joined.
          o.optBoolean("paired", false) -> setOf(if (source == "sms") "notification" else "sms")
          else -> emptySet()
        }
        CardedSignal(
          CardSignal(
            id = o.optString("id"),
            source = source,
            amount = o.optLong("amount", 0L),
            upiRef = if (o.isNull("upiRef")) null else o.optString("upiRef"),
            payeeUpiId = if (o.isNull("payeeUpiId")) null else o.optString("payeeUpiId"),
            atMs = o.optLong("atMs", 0L),
          ),
          pairedWith,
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
          put("pairedWith", JSONArray(c.pairedWith.sorted()))
        },
      )
    }
    prefs(context).edit().putString(LIST, array.toString()).commit()
  }
}
