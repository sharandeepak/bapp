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
    assertEquals(false, state.haptics)
    assertNotNull(state.resetsAtMs)
    assertEquals(listOf("food", "other"), state.wallets.map { it.id })
    assertEquals(true, state.wallets[1].isOther)
    assertEquals(-2000L, state.wallets[1].left)
    assertEquals(mapOf("tea@okaxis" to "food"), state.memory)
    assertEquals(mapOf("sharma tea stall" to "food"), state.nameMemory)
    assertEquals(listOf("instamart" to null, "swiggy" to "food"), state.brands)
    assertEquals(listOf(20000L to isoToMs("2026-12-20T04:00:00.000Z")), state.holds)
    assertEquals(CardRules(600_000L, 1_800_000L, 60_000L, 5, mapOf("gpay" to "GPay", "phonepe" to "PhonePe", "paytm" to "Paytm", "cred" to "CRED", "bhim" to "BHIM")), state.rules)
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
  fun payeeNameKey() {
    for (row in rows("payeeNameKey")) {
      assertEquals(row.getString("case"), text(row, "expected"), OutsideCard.payeeNameKey(text(row, "name")))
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
        (0 until array.length()).map { array.getJSONObject(it).let { h -> h.getLong("amount") to isoToMs(h.getString("startedAt")) } }
      }
      assertEquals(row.getString("case"), row.getBoolean("expected"), OutsideCard.nearHold(state.copy(holds = holds), isoToMs(row.getString("signalAt"))))
    }
  }

  @Test
  fun brandWallet() {
    for (row in rows("brandWallet")) {
      val brands = row.getJSONArray("brands").let { array ->
        (0 until array.length()).map { array.getJSONObject(it).let { b -> b.getString("word") to text(b, "walletId") } }
      }
      val found = OutsideCard.brandWallet(brands, state.rules.brandPrefixMin, text(row, "payeeName"), text(row, "payeeUpiId"))
      assertEquals(row.getString("case"), text(row, "expected"), found)
    }
  }
}
