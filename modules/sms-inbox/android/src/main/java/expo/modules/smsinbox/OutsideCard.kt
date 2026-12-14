package expo.modules.smsinbox

/**
 * SPEC.md section 5, payments made outside bapp: when the card shows and which wallet it names.
 * Mirrors `knownWallet` and `brandWallet` in src/services/categories.ts; the app resolves brand
 * words to wallets before it publishes, so this only matches words. The rule numbers come from the
 * published state (`CardRules`), and modules/sms-inbox/contract/card-rules.json checks both sides.
 */
object OutsideCard {
  private const val MAX_TILES = 4
  private val SPLIT = Regex("[^a-z0-9]+")
  private val SPLIT_KEEP_CASE = Regex("[^A-Za-z0-9]+")

  /** Rule 4: a bapp payment started between `holdBeforeMs` before and `holdAfterMs` after the signal. */
  fun nearHold(state: CardState, signalAtMs: Long): Boolean =
    state.holds.any { (_, startedAt) -> signalAtMs - startedAt <= state.rules.holdBeforeMs && startedAt - signalAtMs <= state.rules.holdAfterMs }

  /**
   * Merchant memory (`memoryWallet`), then the first brand word that matches. Null when neither
   * does, or when the first matching word's tag has no wallet (its wallet id is null).
   */
  fun knownWallet(state: CardState, sms: DebitSms): String? {
    val active = state.wallets.map { it.id }.toSet()
    memoryWallet(state, sms.payeeUpiId, sms.payeeName)?.let { return it }
    return brandWallet(state.brands, state.rules.brandPrefixMin, sms.payeeName, sms.payeeUpiId)?.takeIf { it in active }
  }

  /** The wallet of the first brand word in `brands` order that matches the payee, or null (`brandWallet` in categories.ts). */
  fun brandWallet(brands: List<Pair<String, String?>>, prefixMin: Int, payeeName: String?, payeeUpiId: String?): String? {
    val words = payeeWords(payeeName, payeeUpiId)
    if (words.isEmpty()) return null
    return brands.firstOrNull { (word, _) -> words.any { wordMatches(word, it, prefixMin) } }?.second
  }

  /**
   * Merchant memory alone, as `memoryFor` in src/services/sms-service.ts: by payee UPI ID when there
   * is one, otherwise by normalised payee name. A hit skips the pick: the card opens on "added" with Undo.
   */
  fun memoryWallet(state: CardState, payeeUpiId: String?, payeeName: String?): String? {
    val id = if (payeeUpiId != null) state.memory[payeeUpiId.lowercase()] else payeeNameKey(payeeName)?.let { state.nameMemory[it] }
    return id?.takeIf { walletId -> state.wallets.any { it.id == walletId } }
  }

  /**
   * Mirrors `payeeNameKey` in src/services/notification-parse.ts (card-rules.json checks both):
   * lower-case, each run of anything but a-z and 0-9 to one space, trimmed. Null without a letter.
   */
  fun payeeNameKey(name: String?): String? {
    if (name == null) return null
    val key = name.lowercase().replace(NAME_SPLIT, " ").trim()
    return if (NAME_LETTER.containsMatchIn(key)) key else null
  }

  private val NAME_SPLIT = Regex("[^a-z0-9]+")
  private val NAME_LETTER = Regex("[a-z]")

  /**
   * The 2x2 grid, at most 4 wallets: `suggestedId`, then the most used others by rank, then Other
   * last. `extraId` (a wallet picked from All wallets) takes the third tile when it is not already
   * shown. With 4 wallets or fewer every wallet has a tile.
   */
  fun tiles(wallets: List<CardWallet>, suggestedId: String?, extraId: String?): List<CardWallet> {
    val other = wallets.firstOrNull { it.isOther }
    // Other keeps the last tile even when it is the suggestion.
    val suggested = wallets.firstOrNull { it.id == suggestedId && !it.isOther }
    val shown = ArrayList<CardWallet>()
    if (suggested != null) shown.add(suggested)
    val room = if (other != null) MAX_TILES - 1 else MAX_TILES
    for (w in wallets.filter { !it.isOther }.sortedBy { it.rank }) {
      if (shown.size >= room) break
      if (w != suggested) shown.add(w)
    }
    if (other != null) shown.add(other)
    val extra = wallets.firstOrNull { it.id == extraId }
    if (extra != null && extra !in shown && shown.size >= 3) shown[2] = extra
    return shown
  }

  /**
   * The header line, `cardHeader` in src/services/outside-card.ts (card-rules.json, cardHeader):
   * where the payment was seen ("Bank SMS" when unnamed), then "just now" under a minute (or ahead
   * of the clock), else "3 min ago".
   */
  fun header(sourceLabel: String?, signalAtMs: Long, nowMs: Long): String {
    val source = sourceLabel?.takeIf { it.isNotBlank() } ?: "Bank SMS"
    // Integer division: a time ahead of the clock reads 0 or less, which is "just now".
    val minutes = (nowMs - signalAtMs) / 60_000L
    return if (minutes < 1) "$source · just now" else "$source · $minutes min ago"
  }

  /** Whole days until the wallets reset, or null when unknown or already past (the app has not run since). */
  fun daysLeft(resetsAtMs: Long?, nowMs: Long): Int? {
    if (resetsAtMs == null || resetsAtMs <= nowMs) return null
    return ((resetsAtMs - nowMs) / 86_400_000L).toInt()
  }

  /** Up to 2 letters for the payee circle: "Chai Point" to "CP", "q123456@ybl" to "Q1". */
  fun initials(label: String?): String {
    val words = (label ?: "").substringBefore('@').split(SPLIT_KEEP_CASE).filter { it.isNotEmpty() }
    return when {
      words.isEmpty() -> "₹"
      words.size == 1 -> words[0].take(2).uppercase()
      else -> (words[0].take(1) + words[1].take(1)).uppercase()
    }
  }

  private fun wordMatches(brand: String, word: String, prefixMin: Int) = word == brand || (brand.length >= prefixMin && word.startsWith(brand))

  private fun payeeWords(name: String?, upiId: String?): List<String> {
    val handle = upiId?.substringBefore('@') ?: ""
    return "${name ?: ""} $handle".lowercase().split(SPLIT).filter { it.isNotEmpty() }
  }
}
