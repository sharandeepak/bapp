package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** SPEC.md section 5, payments made outside bapp: the copy the card reads, written by the app. */
data class CardState(
  val enabled: Boolean, // "Read bank SMS": a bank SMS opens a card
  val notificationsEnabled: Boolean, // "Read payment notifications": a UPI app notification opens a card
  val theme: String, // "system", "light" or "dark": the app's theme setting
  val resetsAtMs: Long?, // when the period ends and wallets reset
  val wallets: List<CardWallet>,
  val shops: List<CardShops>, // the shop list, one group per category with its wallet
  val holds: List<CardHold>, // rule 4: bapp payments, pending or confirmed by the Pay flow
  val rules: CardRules,
  val accounts: CardAccounts = CardAccounts(picked = false, list = emptyList()), // rule 6, tracked accounts
  val smsBanks: Map<String, String> = emptyMap(), // bank SMS header ("HDFCBK") to bank id
)

/**
 * A payment made in bapp, as rule 4 sees it (`CardHold` in src/types/payments.ts). `pending` false:
 * a Pay flow payment already confirmed. `upiRef` and `payeeUpiId` rule out a signal that names another.
 */
data class CardHold(
  val amount: Long,
  val startedAtMs: Long,
  val pending: Boolean = true,
  val upiRef: String? = null,
  val payeeUpiId: String? = null,
)

/** Rule 6: the tracked accounts and whether the first pick is done. Before it, every account counts. */
data class CardAccounts(val picked: Boolean, val list: List<CardAccount>)

/** A bank account bapp has seen. `state` is "tracked", "ignored" or "undecided". */
data class CardAccount(val bankId: String, val last4: String, val state: String)

/**
 * The rule numbers the card applies (`CardRules` in src/types/payments.ts). The app publishes them
 * with the state, so no window or brand length is copied into Kotlin source.
 */
data class CardRules(
  val samePaymentMs: Long, // duplicate rule window, inclusive
  val holdBeforeMs: Long, // rule 4: a bapp payment started up to this long before the signal hides the card
  val holdAfterMs: Long, // or up to this long after it
  val brandPrefixMin: Int, // shop names this long or longer also match the start of a longer word
  val appNames: Map<String, String>, // UPI app id to the name the card shows ("GPay")
  val freshMs: Long, // rule 5: a bank SMS or UPI notification at most this old opens a card; every source allows this much ahead of the clock
  val emailFreshMs: Long = freshMs, // rule 5 for a bank email (a day), inclusive
  val emailHoldBeforeMs: Long = holdBeforeMs, // rule 4 for a bank email of the same amount: a bapp payment started up to this long before it
  val companyWords: List<String> = emptyList(), // dropped from the end of a payee name before it is compared whole
) {
  /** Rule 5's window for `source` (`cardFreshMs` in src/services/outside-card.ts). */
  fun freshMsFor(source: String): Long = if (source == "email") emailFreshMs else freshMs

  /** How long the duplicate list keeps a carded signal (`cardedKeepMs`): the longest rule 5 window plus the duplicate window. */
  val keepCardedMs: Long get() = Math.max(freshMs, emailFreshMs) + samePaymentMs
}

/**
 * One wallet as published by the app (`CardWallet` in src/types/payments.ts). Amounts in paise.
 * `left` and `spent` count entries only; subtract `OutsideCardStore.waitingSpend` for choices the
 * app has not scanned yet. `limit` 0 means no limit ("Other"). `rank` 0 is the most used.
 */
data class CardWallet(
  val id: String,
  val name: String,
  val icon: String,
  val accent: String,
  val left: Long,
  val limit: Long,
  val spent: Long,
  val rank: Int,
  val isOther: Boolean,
)

/** A choice made on the card. `walletId` null means Skip. `by` is "auto" or "user". */
data class CardChoice(
  val id: String,
  val amount: Long,
  val upiRef: String?,
  val payeeUpiId: String?,
  val receivedAtMs: Long,
  val walletId: String?,
  val by: String,
  val decidedAtMs: Long,
)

/**
 * Shared preferences shared by the card (receiver and activity, main thread) and the JavaScript
 * side (module functions, background thread). Every method is synchronized and writes with commit.
 */
object OutsideCardStore {
  private const val FILE = "bapp_outside_card"
  private const val STATE = "state"
  private const val CHOICES = "choices"
  private const val QUEUE = "queue"
  /** If the app is never opened, the oldest choices go first. */
  private const val MAX_CHOICES = 200

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  @Synchronized
  fun writeState(context: Context, json: String) {
    prefs(context).edit().putString(STATE, json).commit()
  }

  @Synchronized
  fun readState(context: Context): CardState? {
    val raw = prefs(context).getString(STATE, null) ?: return null
    return CardStateJson.parse(raw)
  }

  /** The card queue as stored, or an empty one. */
  @Synchronized
  fun readQueue(context: Context): QueueState = CardQueue.fromJson(prefs(context).getString(QUEUE, null))

  /**
   * Adds `card` at the end of the queue, unless a card for its signal is queued already. `fresh`:
   * no card is on screen, so anything left in the queue is from a card that died without closing
   * and is dropped first. Returns the queue after.
   */
  @Synchronized
  fun enqueue(context: Context, card: QueuedCard, fresh: Boolean): QueueState {
    val before = if (fresh) QueueState.EMPTY else readQueue(context)
    return writeQueue(context, CardQueue.append(before, card))
  }

  /** Drops the card `choiceId` after Add or Not a spend. Returns the queue after; its head is the next card. */
  @Synchronized
  fun advanceQueue(context: Context, choiceId: String): QueueState = writeQueue(context, CardQueue.drop(readQueue(context), choiceId))

  /** Closing the card empties the queue. A brand card keeps its auto choice; the rest go to To review at the next scan. */
  @Synchronized
  fun clearQueue(context: Context) {
    writeQueue(context, CardQueue.clear())
  }

  private fun writeQueue(context: Context, queue: QueueState): QueueState {
    prefs(context).edit().putString(QUEUE, CardQueue.toJson(queue)).commit()
    return queue
  }

  /** Adds `choice`, replacing one with the same id (Change after an auto add). */
  @Synchronized
  fun putChoice(context: Context, choice: CardChoice) {
    val kept = readChoices(context).filter { it.optString("id") != choice.id }.takeLast(MAX_CHOICES - 1)
    val list = JSONArray()
    kept.forEach { list.put(it) }
    list.put(toJson(choice))
    prefs(context).edit().putString(CHOICES, list.toString()).commit()
  }

  @Synchronized
  fun choicesJson(context: Context): String = prefs(context).getString(CHOICES, "[]") ?: "[]"

  /**
   * Paise per wallet from choices no scan has applied yet, leaving out `exceptId` (this card's own
   * choice). Skips count nothing. The app's balances do not include these, so a second card in a
   * row subtracts them to show what is really left.
   */
  @Synchronized
  fun waitingSpend(context: Context, exceptId: String?): Map<String, Long> {
    val sums = HashMap<String, Long>()
    for (c in readChoices(context)) {
      if (c.optString("id") == exceptId || c.isNull("walletId")) continue
      val walletId = c.optString("walletId")
      sums[walletId] = (sums[walletId] ?: 0L) + c.optLong("amount", 0L)
    }
    return sums
  }

  @Synchronized
  fun removeChoices(context: Context, ids: List<String>) {
    val drop = ids.toSet()
    val list = JSONArray()
    readChoices(context).filter { it.optString("id") !in drop }.forEach { list.put(it) }
    prefs(context).edit().putString(CHOICES, list.toString()).commit()
  }

  private fun readChoices(context: Context): List<JSONObject> {
    val raw = prefs(context).getString(CHOICES, "[]") ?: "[]"
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    } catch (e: Exception) {
      emptyList()
    }
  }

  private fun toJson(c: CardChoice) = JSONObject().apply {
    put("id", c.id)
    put("amount", c.amount)
    put("upiRef", c.upiRef ?: JSONObject.NULL)
    put("payeeUpiId", c.payeeUpiId ?: JSONObject.NULL)
    put("receivedAtMs", c.receivedAtMs)
    put("walletId", c.walletId ?: JSONObject.NULL)
    put("by", c.by)
    put("decidedAtMs", c.decidedAtMs)
  }
}

/**
 * Reads the state JSON the app publishes (`CardState` in src/types/payments.ts). No Android
 * calls, so CardContractTest.kt runs it on the JVM against the contract's sample state.
 */
object CardStateJson {
  /** The state, or null when the JSON is broken or has no rules. */
  fun parse(raw: String): CardState? =
    try {
      parseState(JSONObject(raw))
    } catch (e: Exception) {
      null
    }

  private fun parseState(o: JSONObject): CardState? {
    // A copy written before the rules were published opens no card until the app publishes again.
    val rules = parseRules(o.optJSONObject("rules") ?: return null) ?: return null
    val wallets = o.optJSONArray("wallets") ?: JSONArray()
    // A copy written before the shop list was published names no wallet: the card asks for every debit.
    val shops = o.optJSONArray("shops") ?: JSONArray()
    val holds = o.optJSONArray("holds") ?: JSONArray()
    val accounts = o.optJSONObject("accounts") ?: JSONObject()
    val accountList = accounts.optJSONArray("list") ?: JSONArray()
    val smsBanks = o.optJSONObject("smsBanks") ?: JSONObject()
    return CardState(
      enabled = o.optBoolean("enabled", false),
      // A copy from an app that predates notification reading has no key: no notification cards.
      notificationsEnabled = o.optBoolean("notificationsEnabled", false),
      theme = o.optString("theme", "system"),
      resetsAtMs = isoToMs(o.optString("resetsAt")),
      // A copy written by an older app has no amounts: limit 0 reads as "no limit", so nothing shows as overspent.
      // One malformed row is skipped rather than failing the whole state, which would stop every card.
      wallets = (0 until wallets.length()).mapNotNull { i ->
        val w = wallets.optJSONObject(i) ?: return@mapNotNull null
        val id = textOrNull(w, "id") ?: return@mapNotNull null
        CardWallet(
          id = id,
          name = w.optString("name"),
          icon = w.optString("icon"),
          accent = w.optString("accent", "sand"),
          left = w.optLong("left", 0L),
          limit = w.optLong("limit", 0L),
          spent = w.optLong("spent", 0L),
          rank = w.optInt("rank", i),
          isOther = w.optBoolean("isOther", false),
        )
      },
      shops = (0 until shops.length()).mapNotNull { i ->
        val s = shops.optJSONObject(i) ?: return@mapNotNull null
        CardShops(textOrNull(s, "walletId"), strings(s, "brands"), strings(s, "names"), strings(s, "words"))
      },
      // A copy written before confirmed payments were published has no `pending` key: every hold is pending.
      holds = (0 until holds.length()).mapNotNull { i ->
        val h = holds.optJSONObject(i) ?: return@mapNotNull null
        isoToMs(h.optString("startedAt"))?.let {
          CardHold(h.optLong("amount", 0L), it, h.optBoolean("pending", true), textOrNull(h, "upiRef"), textOrNull(h, "payeeUpiId"))
        }
      },
      rules = rules,
      accounts = CardAccounts(
        picked = accounts.optBoolean("picked", false),
        list = (0 until accountList.length()).mapNotNull { i ->
          val a = accountList.optJSONObject(i) ?: return@mapNotNull null
          val bankId = textOrNull(a, "bankId") ?: return@mapNotNull null
          val last4 = textOrNull(a, "last4") ?: return@mapNotNull null
          CardAccount(bankId, last4, a.optString("state", "undecided"))
        },
      ),
      smsBanks = smsBanks.keys().asSequence().mapNotNull { key -> textOrNull(smsBanks, key)?.let { key to it } }.toMap(),
    )
  }

  /** Null when a number is missing or not positive: a card with no rules would decide wrongly. */
  private fun parseRules(o: JSONObject): CardRules? {
    val samePaymentMs = o.optLong("samePaymentMs", 0L)
    val holdBeforeMs = o.optLong("holdBeforeMs", 0L)
    val holdAfterMs = o.optLong("holdAfterMs", 0L)
    val brandPrefixMin = o.optInt("brandPrefixMin", 0)
    // A copy written before ticket 16 has no freshness window: no card until the app publishes again.
    val freshMs = o.optLong("freshMs", 0L)
    // A copy written before design pass 1 has no email window: a bank email keeps the 10-minute one.
    val emailFreshMs = o.optLong("emailFreshMs", freshMs).takeIf { it > 0L } ?: freshMs
    // A copy written before the email hold window: a bank email keeps the 30-minute one.
    val emailHoldBeforeMs = o.optLong("emailHoldBeforeMs", holdBeforeMs).takeIf { it > 0L } ?: holdBeforeMs
    if (samePaymentMs <= 0L || holdBeforeMs <= 0L || holdAfterMs <= 0L || brandPrefixMin <= 0 || freshMs <= 0L) return null
    val names = o.optJSONObject("appNames") ?: JSONObject()
    return CardRules(
      samePaymentMs = samePaymentMs,
      holdBeforeMs = holdBeforeMs,
      holdAfterMs = holdAfterMs,
      brandPrefixMin = brandPrefixMin,
      appNames = names.keys().asSequence().mapNotNull { key -> textOrNull(names, key)?.let { key to it } }.toMap(),
      freshMs = freshMs,
      emailFreshMs = emailFreshMs,
      emailHoldBeforeMs = emailHoldBeforeMs,
      companyWords = strings(o, "companyWords"),
    )
  }

  /** The strings of an array field; empty when it is missing. */
  private fun strings(o: JSONObject, key: String): List<String> {
    val array = o.optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).mapNotNull { array.optString(it).takeIf { text -> text.isNotEmpty() } }
  }

  /** A non-empty string field, or null when missing or JSON null (optString would return "null"). */
  private fun textOrNull(o: JSONObject, key: String): String? =
    if (o.isNull(key)) null else o.optString(key).takeIf { it.isNotEmpty() }

  /** ISO 8601 UTC from `Date.toISOString()` to epoch ms. java.time needs API 26, so this uses SimpleDateFormat. */
  private fun isoToMs(iso: String): Long? =
    try {
      val format = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US)
      format.timeZone = java.util.TimeZone.getTimeZone("UTC")
      format.parse(iso)?.time
    } catch (e: Exception) {
      null
    }
}

/**
 * One payment waiting on the card (design pass 1, wallet card queue). `choiceId` is the id its
 * choice is recorded under, so Add on a known shop's card replaces the auto choice. `knownWalletId` is the
 * known shop's wallet, preselected and already recorded as an auto choice. `guessedWalletId` is the
 * wallet of a shop-type word: preselected, and recorded only when you tap Add.
 */
data class QueuedCard(
  val choiceId: String,
  val signalId: String,
  val amount: Long,
  val upiRef: String?,
  val payeeUpiId: String?,
  val payeeName: String?,
  val receivedAtMs: Long,
  val sourceLabel: String?,
  val knownWalletId: String?,
  val guessedWalletId: String? = null,
) {
  /** What the card shows for the payee: the name, else the UPI ID. */
  val payeeLabel: String? get() = payeeName ?: payeeUpiId
}

/**
 * The queue: `cards` oldest first, the head on screen. `done` counts the cards decided since the
 * card opened, so the header reads "N of M" with N = done + 1 and M = done + cards.size.
 */
data class QueueState(val done: Int, val cards: List<QueuedCard>) {
  val head: QueuedCard? get() = cards.firstOrNull()
  val position: Int get() = done + 1
  val total: Int get() = done + cards.size

  companion object {
    val EMPTY = QueueState(0, emptyList())
  }
}

/** The queue rules, with no Android calls, so CardQueueTest.kt runs them on the JVM. */
object CardQueue {
  /** `card` joins the end, unless a card for the same signal is queued already (the duplicate rule asks once). */
  fun append(queue: QueueState, card: QueuedCard): QueueState =
    if (queue.cards.any { it.signalId == card.signalId }) queue else queue.copy(cards = queue.cards + card)

  /** The card `choiceId` is decided and leaves the queue, counting towards N. Unknown ids change nothing. */
  fun drop(queue: QueueState, choiceId: String): QueueState =
    if (queue.cards.none { it.choiceId == choiceId }) queue else QueueState(queue.done + 1, queue.cards.filter { it.choiceId != choiceId })

  fun clear(): QueueState = QueueState.EMPTY

  fun toJson(queue: QueueState): String {
    val cards = JSONArray()
    for (c in queue.cards) {
      cards.put(
        JSONObject().apply {
          put("choiceId", c.choiceId)
          put("signalId", c.signalId)
          put("amount", c.amount)
          put("upiRef", c.upiRef ?: JSONObject.NULL)
          put("payeeUpiId", c.payeeUpiId ?: JSONObject.NULL)
          put("payeeName", c.payeeName ?: JSONObject.NULL)
          put("receivedAtMs", c.receivedAtMs)
          put("sourceLabel", c.sourceLabel ?: JSONObject.NULL)
          put("knownWalletId", c.knownWalletId ?: JSONObject.NULL)
          put("guessedWalletId", c.guessedWalletId ?: JSONObject.NULL)
        },
      )
    }
    return JSONObject().apply {
      put("done", queue.done)
      put("cards", cards)
    }.toString()
  }

  /** The stored queue, or an empty one when there is none or it is broken. A malformed card is skipped. */
  fun fromJson(raw: String?): QueueState {
    if (raw == null) return QueueState.EMPTY
    return try {
      val o = JSONObject(raw)
      val array = o.optJSONArray("cards") ?: JSONArray()
      val cards = (0 until array.length()).mapNotNull { i ->
        val c = array.optJSONObject(i) ?: return@mapNotNull null
        val choiceId = text(c, "choiceId") ?: return@mapNotNull null
        val signalId = text(c, "signalId") ?: return@mapNotNull null
        val amount = c.optLong("amount", 0L).takeIf { it > 0L } ?: return@mapNotNull null
        QueuedCard(
          choiceId = choiceId,
          signalId = signalId,
          amount = amount,
          upiRef = text(c, "upiRef"),
          payeeUpiId = text(c, "payeeUpiId"),
          payeeName = text(c, "payeeName"),
          receivedAtMs = c.optLong("receivedAtMs", 0L),
          sourceLabel = text(c, "sourceLabel"),
          knownWalletId = text(c, "knownWalletId"),
          guessedWalletId = text(c, "guessedWalletId"),
        )
      }
      if (cards.isEmpty()) QueueState.EMPTY else QueueState(o.optInt("done", 0).coerceAtLeast(0), cards)
    } catch (e: Exception) {
      QueueState.EMPTY
    }
  }

  private fun text(o: JSONObject, key: String): String? = if (o.isNull(key)) null else o.optString(key).takeIf { it.isNotEmpty() }
}
