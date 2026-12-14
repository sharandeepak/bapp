package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** SPEC.md section 5, payments made outside bapp: the copy the card reads, written by the app. */
data class CardState(
  val enabled: Boolean, // "Read bank SMS": a bank SMS opens a card
  val notificationsEnabled: Boolean, // "Read payment notifications": a UPI app notification opens a card
  val askNewMerchants: Boolean,
  val theme: String, // "system", "light" or "dark": the app's theme setting
  val haptics: Boolean, // the app's Haptics setting
  val resetsAtMs: Long?, // when the period ends and wallets reset
  val wallets: List<CardWallet>,
  val memory: Map<String, String>,
  val nameMemory: Map<String, String>, // OutsideCard.payeeNameKey of the payee name to wallet id
  val brands: List<Pair<String, String?>>, // word to wallet id; null when its tag has no wallet, so the word still wins
  val holds: List<Pair<Long, Long>>, // amount in paise, start time in epoch ms
  val rules: CardRules,
  val accounts: CardAccounts = CardAccounts(picked = false, list = emptyList()), // rule 6, tracked accounts
  val smsBanks: Map<String, String> = emptyMap(), // bank SMS header ("HDFCBK") to bank id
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
  val brandPrefixMin: Int, // brand words this long or longer also match the start of a longer word
  val appNames: Map<String, String>, // UPI app id to the name the card shows ("GPay")
  val freshMs: Long, // rule 5: the signal time is within this of now, either way (inclusive)
)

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

  /** Remembers `upiId` for `walletId` in the card's copy, so the next card knows the merchant before the app runs. */
  @Synchronized
  fun learn(context: Context, upiId: String, walletId: String) {
    val raw = prefs(context).getString(STATE, null) ?: return
    try {
      val state = JSONObject(raw)
      val memory = state.optJSONObject("memory") ?: JSONObject().also { state.put("memory", it) }
      memory.put(upiId.lowercase(), walletId)
      prefs(context).edit().putString(STATE, state.toString()).commit()
    } catch (e: Exception) {
      // A broken copy is replaced on the app's next publish.
    }
  }

  /** Remembers the normalised payee name `nameKey` for `walletId` in the card's copy, for a payee with no UPI ID. */
  @Synchronized
  fun learnName(context: Context, nameKey: String, walletId: String) {
    val raw = prefs(context).getString(STATE, null) ?: return
    try {
      val state = JSONObject(raw)
      val names = state.optJSONObject("nameMemory") ?: JSONObject().also { state.put("nameMemory", it) }
      names.put(nameKey, walletId)
      prefs(context).edit().putString(STATE, state.toString()).commit()
    } catch (e: Exception) {
      // A broken copy is replaced on the app's next publish.
    }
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
    val memory = o.optJSONObject("memory") ?: JSONObject()
    val nameMemory = o.optJSONObject("nameMemory") ?: JSONObject()
    val brands = o.optJSONArray("brands") ?: JSONArray()
    val holds = o.optJSONArray("holds") ?: JSONArray()
    val accounts = o.optJSONObject("accounts") ?: JSONObject()
    val accountList = accounts.optJSONArray("list") ?: JSONArray()
    val smsBanks = o.optJSONObject("smsBanks") ?: JSONObject()
    return CardState(
      enabled = o.optBoolean("enabled", false),
      // A copy from an app that predates notification reading has no key: no notification cards.
      notificationsEnabled = o.optBoolean("notificationsEnabled", false),
      askNewMerchants = o.optBoolean("askNewMerchants", true),
      theme = o.optString("theme", "system"),
      haptics = o.optBoolean("haptics", true),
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
      memory = memory.keys().asSequence().mapNotNull { key -> textOrNull(memory, key)?.let { key to it } }.toMap(),
      nameMemory = nameMemory.keys().asSequence().mapNotNull { key -> textOrNull(nameMemory, key)?.let { key to it } }.toMap(),
      brands = (0 until brands.length()).mapNotNull { i ->
        val b = brands.optJSONObject(i) ?: return@mapNotNull null
        val word = textOrNull(b, "word") ?: return@mapNotNull null
        word to textOrNull(b, "walletId")
      },
      holds = (0 until holds.length()).mapNotNull { i ->
        val h = holds.optJSONObject(i) ?: return@mapNotNull null
        isoToMs(h.optString("startedAt"))?.let { h.optLong("amount", 0L) to it }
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
    if (samePaymentMs <= 0L || holdBeforeMs <= 0L || holdAfterMs <= 0L || brandPrefixMin <= 0 || freshMs <= 0L) return null
    val names = o.optJSONObject("appNames") ?: JSONObject()
    return CardRules(
      samePaymentMs = samePaymentMs,
      holdBeforeMs = holdBeforeMs,
      holdAfterMs = holdAfterMs,
      brandPrefixMin = brandPrefixMin,
      appNames = names.keys().asSequence().mapNotNull { key -> textOrNull(names, key)?.let { key to it } }.toMap(),
      freshMs = freshMs,
    )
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
