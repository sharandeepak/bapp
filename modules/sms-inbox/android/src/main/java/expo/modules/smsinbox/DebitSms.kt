package expo.modules.smsinbox

import java.math.BigDecimal

/**
 * Kotlin copy of `parseSmsAccount` in src/services/sms-parse.ts (card-rules.json, smsAccount): the
 * bank from the sender header, through the app's published `smsBanks`, and the account's last four
 * digits. Either is null when the SMS does not say. Fewer than four digits names no account.
 */
object SmsAccountParser {
  private val ACCOUNT = Regex("\\b(?:a/c|ac|acct|account)(?:\\s*(?:no\\.?|number))?(?:\\s*ending(?:\\s*with)?)?\\s*[:.]?\\s*[x*]*(\\d{3,})(?!\\d)", RegexOption.IGNORE_CASE)

  fun parse(sender: String, body: String, smsBanks: Map<String, String>): SignalAccount {
    val header = sender.trim().uppercase().split('-').getOrNull(1)?.takeIf { it.isNotEmpty() }
    val digits = ACCOUNT.find(body)?.groupValues?.get(1)
    return SignalAccount(header?.let { smsBanks[it] }, digits?.takeIf { it.length >= 4 }?.takeLast(4))
  }
}

/** What the card needs from a bank debit SMS. Amount in paise. */
data class DebitSms(val amount: Long, val payeeUpiId: String?, val payeeName: String?, val upiRef: String?)

/**
 * Kotlin copy of `parseBankSms` in src/services/sms-parse.ts (SPEC.md section 5, parsing). The card
 * runs before the JavaScript app starts, so it cannot call the TypeScript parser. Keep the two in
 * step: change a pattern in both, and add the sample to modules/sms-inbox/contract/card-rules.json,
 * which both run. The TypeScript parser still decides what is saved; a mismatch here shows one card
 * too many or too few.
 */
object DebitSmsParser {
  private val I = RegexOption.IGNORE_CASE

  private val BANK_SENDER = Regex("^[A-Z]{2}-[A-Z0-9]{3,9}(-[A-Z])?$", I)
  private val DEBIT_WORD = Regex("\\b(debited|sent|paid|dr)\\b", I)
  private val CREDIT_WORD = Regex("\\b(credited|received|cr)\\b", I)
  private val NOT_YET = Regex("\\b(?:will|to) be debited\\b|\\bOTP\\b|\\bfailed\\b|\\bdeclined\\b|\\breversed\\b", I)
  private val UPI_WORD = Regex("\\bUPI\\b|\\bVPA\\b", I)

  private val AMOUNT_PATTERNS = listOf(
    Regex("(?:\\bRs\\.?|\\bINR|₹)\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)", I),
    Regex("\\bdebited by\\s+(\\d[\\d,]*(?:\\.\\d{1,2})?)", I),
  )
  private val UPI_ID = Regex("([a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63})(?![a-z0-9.@])", I)
  private val REF_PATTERNS = listOf(
    Regex("\\b(?:UPI\\s*)?Ref(?:erence)?(?:\\s*No\\.?|no)?\\s*[:.]?\\s*(\\d{12})(?!\\d)", I),
    Regex("\\bUPI[:/](?:P2[AM]/)?(\\d{12})(?!\\d)", I),
    Regex("\\bRRN\\s*[:.]?\\s*(\\d{12})(?!\\d)", I),
  )
  private val NAME_PATTERNS = listOf(
    Regex("(?:^|\\n)To ([^\\n]+)"),
    Regex(";\\s*([^;.\\n]+?)\\s+credited\\b", I),
    Regex("\\btrf to\\s+(.+?)\\s+Ref", I),
    Regex("\\bUPI/P2[AM]/\\d{12}/([^\\n/]+)", I),
  )
  private val HAS_LETTER = Regex("[a-z]", I)

  fun parse(sender: String, body: String): DebitSms? {
    if (!BANK_SENDER.matches(sender.trim()) || !isDebit(body)) return null
    val amount = firstMatch(body, AMOUNT_PATTERNS)?.let(::toPaise) ?: return null
    if (amount <= 0) return null
    return DebitSms(
      amount = amount,
      payeeUpiId = UPI_ID.find(body)?.groupValues?.get(1),
      payeeName = payeeName(body),
      upiRef = firstMatch(body, REF_PATTERNS),
    )
  }

  private fun isDebit(body: String): Boolean {
    if (NOT_YET.containsMatchIn(body) || !UPI_WORD.containsMatchIn(body)) return false
    val debitAt = DEBIT_WORD.find(body)?.range?.first ?: return false
    val creditAt = CREDIT_WORD.find(body)?.range?.first ?: return true
    return debitAt < creditAt
  }

  private fun firstMatch(body: String, patterns: List<Regex>): String? {
    for (pattern in patterns) {
      val value = pattern.find(body)?.groupValues?.get(1)?.trim()
      if (!value.isNullOrEmpty()) return value
    }
    return null
  }

  private fun payeeName(body: String): String? {
    for (pattern in NAME_PATTERNS) {
      val name = pattern.find(body)?.groupValues?.get(1)?.trim()
      if (!name.isNullOrEmpty() && !name.contains('@') && HAS_LETTER.containsMatchIn(name)) return name
    }
    return null
  }

  /** "1,234.50" to 123450. Null for anything that is not whole paise. */
  private fun toPaise(text: String): Long? =
    try {
      BigDecimal(text.replace(",", "")).movePointRight(2).longValueExact()
    } catch (e: ArithmeticException) {
      null
    } catch (e: NumberFormatException) {
      null
    }
}
