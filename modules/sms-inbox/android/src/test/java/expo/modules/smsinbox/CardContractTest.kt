package expo.modules.smsinbox

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

/**
 * Runs modules/sms-inbox/contract/card-rules.json, the rows src/services/card-contract.test.ts runs
 * against the TypeScript rules, against the card's Kotlin copies. Each failure names the row.
 */
class CardContractTest {
  private val contract: JSONObject = JSONObject(
    javaClass.classLoader!!.getResourceAsStream("card-rules.json")!!.bufferedReader(Charsets.UTF_8).use { it.readText() },
  )

  /** The contract's sample state, read by the same parser the card uses. */
  private val state: CardState = CardStateJson.parse(contract.getJSONObject("state").toString())!!

  private fun rows(name: String): List<JSONObject> {
    val array: JSONArray = contract.getJSONArray(name)
    return (0 until array.length()).map { array.getJSONObject(it) }
  }

  private fun text(o: JSONObject, key: String): String? = if (o.isNull(key)) null else o.getString(key)

  private fun debit(o: JSONObject): DebitSms? =
    if (o.isNull("expected")) null
    else o.getJSONObject("expected").let { DebitSms(it.getLong("amount"), text(it, "payeeUpiId"), text(it, "payeeName"), text(it, "upiRef")) }

  private fun isoToMs(iso: String): Long {
    val format = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US)
    format.timeZone = java.util.TimeZone.getTimeZone("UTC")
    return format.parse(iso)!!.time
  }

  @Test
  fun publishedStateParses() {
    assertEquals(true, state.enabled)
    assertEquals("dark", state.theme)
    assertNotNull(state.resetsAtMs)
    assertEquals(listOf("food", "other"), state.wallets.map { it.id })
    assertEquals(true, state.wallets[1].isOther)
    assertEquals(-2000L, state.wallets[1].left)
    assertEquals(listOf(CardShops("food", listOf("swiggy"), listOf("empire"), listOf("tea")), CardShops(null, listOf("instamart"), emptyList(), emptyList())), state.shops)
    assertEquals(listOf(CardHold(20000L, isoToMs("2026-12-20T04:00:00.000Z"), true, null, null)), state.holds)
    assertEquals(CardRules(600_000L, 1_800_000L, 60_000L, 5, mapOf("gpay" to "GPay", "phonepe" to "PhonePe", "paytm" to "Paytm", "cred" to "CRED", "bhim" to "BHIM"), 600_000L, 86_400_000L, 7_200_000L, listOf("pvt", "private", "ltd", "limited", "llp", "india", "inc", "co")), state.rules)
    assertEquals(86_400_000L, state.rules.freshMsFor("email"))
    assertEquals(600_000L, state.rules.freshMsFor("sms"))
    assertEquals(86_400_000L + 600_000L, state.rules.keepCardedMs)
    assertEquals(
      CardAccounts(true, listOf(CardAccount("hdfc", "4321", "tracked"), CardAccount("hdfc", "9876", "ignored"), CardAccount("sbi", "1111", "undecided"))),
      state.accounts,
    )
    assertEquals("hdfc", state.smsBanks["HDFCBK"])
  }

  @Test
  fun stateWithoutFreshnessOpensNoCard() {
    val old = JSONObject(contract.getJSONObject("state").toString()).apply { getJSONObject("rules").remove("freshMs") }
    assertEquals(null, CardStateJson.parse(old.toString()))
  }

  /** A copy published before design pass 1 has no email window: a bank email keeps the 10-minute one. */
  @Test
  fun stateWithoutEmailWindowUsesTheSmsWindow() {
    val old = JSONObject(contract.getJSONObject("state").toString()).apply { getJSONObject("rules").remove("emailFreshMs") }
    assertEquals(600_000L, CardStateJson.parse(old.toString())!!.rules.freshMsFor("email"))
  }

  /** A copy published before the email hold window: a bank email keeps the 30-minute one. */
  @Test
  fun stateWithoutEmailHoldWindowUsesTheHoldWindow() {
    val old = JSONObject(contract.getJSONObject("state").toString()).apply { getJSONObject("rules").remove("emailHoldBeforeMs") }
    assertEquals(1_800_000L, CardStateJson.parse(old.toString())!!.rules.emailHoldBeforeMs)
  }

  /** A copy published before confirmed payments were holds: each hold is pending, with no reference or UPI ID. */
  @Test
  fun holdWithoutStatusIsPending() {
    val old = JSONObject(contract.getJSONObject("state").toString()).apply {
      put("holds", JSONArray().put(JSONObject().put("amount", 20000L).put("startedAt", "2026-12-20T04:00:00.000Z")))
    }
    assertEquals(listOf(CardHold(20000L, isoToMs("2026-12-20T04:00:00.000Z"), true, null, null)), CardStateJson.parse(old.toString())!!.holds)
  }

  @Test
  fun stateWithoutRulesOpensNoCard() {
    val old = contract.getJSONObject("state").toString().let { JSONObject(it) }.apply { remove("rules") }
    assertEquals(null, CardStateJson.parse(old.toString()))
  }

  @Test
  fun smsParse() {
    for (row in rows("smsParse")) {
      assertEquals(row.getString("case"), debit(row), DebitSmsParser.parse(row.getString("sender"), row.getString("body")))
    }
  }

  @Test
  fun notificationParse() {
    for (row in rows("notificationParse")) {
      assertEquals(row.getString("case"), debit(row), UpiNotificationParser.parse(row.getString("title"), row.getString("body")))
    }
  }

  @Test
  fun samePayment() {
    fun signal(id: String, o: JSONObject) = CardSignal(id, o.getString("source"), o.getLong("amount"), text(o, "upiRef"), text(o, "payeeUpiId"), isoToMs(o.getString("at")))
    for (row in rows("samePayment")) {
      val a = signal("a", row.getJSONObject("a"))
      val b = signal("b", row.getJSONObject("b"))
      val expected = row.getBoolean("expected")
      assertEquals(row.getString("case"), expected, SignalDedup.samePayment(a, b, state.rules.samePaymentMs))
      assertEquals(row.getString("case") + " (reversed)", expected, SignalDedup.samePayment(b, a, state.rules.samePaymentMs))
    }
  }

  @Test
  fun nearHold() {
    for (row in rows("nearHold")) {
      val holds = row.getJSONArray("holds").let { array ->
        (0 until array.length()).map {
          array.getJSONObject(it).let { h -> CardHold(h.getLong("amount"), isoToMs(h.getString("startedAt")), h.getBoolean("pending"), text(h, "upiRef"), text(h, "payeeUpiId")) }
        }
      }
      val s = row.getJSONObject("signal")
      val signal = CardSignal("s", s.getString("source"), s.getLong("amount"), text(s, "upiRef"), text(s, "payeeUpiId"), isoToMs(s.getString("at")))
      assertEquals(row.getString("case"), row.getBoolean("expected"), OutsideCard.nearHold(state.copy(holds = holds), signal))
    }
  }

  @Test
  fun cardRemembers() {
    for (row in rows("cardRemembers")) {
      assertEquals(row.getString("case"), row.getBoolean("expected"), CardDecision.remembers(row.getString("verdict")))
    }
  }

  @Test
  fun shopMatch() {
    val contractRows = contract.getJSONObject("shopMatch")
    // The shops go through the state parser, as the app's published list does.
    val shops = CardStateJson.parse(JSONObject(contract.getJSONObject("state").toString()).put("shops", contractRows.getJSONArray("shops")).toString())!!.shops
    val rows = contractRows.getJSONArray("rows")
    for (i in 0 until rows.length()) {
      val row = rows.getJSONObject(i)
      val expected = if (row.isNull("expected")) null else row.getJSONObject("expected").let { ShopMatch(text(it, "walletId"), it.getString("level") == "sure") }
      assertEquals(row.getString("case"), expected, ShopMatcher.match(shops, text(row, "payeeName"), text(row, "payeeUpiId"), state.rules))
    }
  }

  @Test
  fun cardDecision() {
    for (row in rows("cardDecision")) {
      val merged = JSONObject(contract.getJSONObject("state").toString())
      row.optJSONObject("state")?.let { over -> over.keys().forEach { key -> merged.put(key, over.get(key)) } }
      val rowState = CardStateJson.parse(merged.toString())!!
      val s = row.getJSONObject("signal")
      val signal = CardSignal(s.getString("id"), s.getString("source"), s.getLong("amount"), text(s, "upiRef"), text(s, "payeeUpiId"), isoToMs(s.getString("at")))
      val account = SignalAccount(text(s, "bankId"), text(s, "accountLast4"))
      val recent = row.getJSONArray("recent").let { array ->
        (0 until array.length()).map { i ->
          val c = array.getJSONObject(i)
          val joined = c.getJSONArray("pairedWith")
          CardedSignal(
            CardSignal(c.getString("id"), c.getString("source"), c.getLong("amount"), text(c, "upiRef"), text(c, "payeeUpiId"), isoToMs(c.getString("at"))),
            (0 until joined.length()).map { joined.getString(it) }.toSet(),
          )
        }
      }
      assertEquals(row.getString("case"), row.getString("expected"), CardDecision.decide(signal, account, rowState, recent, isoToMs(row.getString("now"))))
    }
  }

  @Test
  fun smsAccount() {
    for (row in rows("smsAccount")) {
      val expected = row.getJSONObject("expected").let { SignalAccount(text(it, "bankId"), text(it, "accountLast4")) }
      assertEquals(row.getString("case"), expected, SmsAccountParser.parse(row.getString("sender"), row.getString("body"), state.smsBanks))
    }
  }

  @Test
  fun cardHeader() {
    for (row in rows("cardHeader")) {
      val found = OutsideCard.header(text(row, "sourceLabel"), isoToMs(row.getString("signalAt")), isoToMs(row.getString("now")))
      assertEquals(row.getString("case"), row.getString("expected"), found)
    }
  }
}
