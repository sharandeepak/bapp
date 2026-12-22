package expo.modules.smsinbox

/**
 * One group of the shop list as published by the app (`CardShops` in src/types/payments.ts).
 * `walletId` is null when the group's category has no wallet: its shops still match, and name no wallet.
 */
data class CardShops(val walletId: String?, val brands: List<String>, val names: List<String>, val words: List<String>)

/** `sure`: a shop bapp knows by name. False: a guess from a shop-type word, which is only preselected. */
data class ShopMatch(val walletId: String?, val sure: Boolean)

/**
 * SPEC.md section 5, "Which kind of shop". Mirrors `matchShop` in src/services/payee/match.ts step
 * by step; card-rules.json (shopMatch) checks both. The shop list itself comes from the published state.
 */
object ShopMatcher {
  private val APOSTROPHE = Regex("['’]")
  private val SPLIT = Regex("[^a-z0-9]+")

  /** The longest shop name in the payee, else the one group whose shop-type words it carries, else null. */
  fun match(shops: List<CardShops>, payeeName: String?, payeeUpiId: String?, rules: CardRules): ShopMatch? {
    val name = words(payeeName ?: "")
    val handle = words(payeeUpiId?.substringBefore('@') ?: "")
    val bare = bareName(name, rules.companyWords)

    var best: CardShops? = null
    var bestLength = 0
    fun offer(group: CardShops, term: String) {
      val length = letters(term).length
      if (length > bestLength) {
        best = group
        bestLength = length
      }
    }
    for (group in shops) {
      for (brand in group.brands) if (hasBrand(name, brand, rules.brandPrefixMin) || hasBrand(handle, brand, rules.brandPrefixMin)) offer(group, brand)
      for (whole in group.names) if (spells(bare, whole)) offer(group, whole)
    }
    best?.let { return ShopMatch(it.walletId, sure = true) }

    val said = (name + handle).toSet()
    val guesses = shops.filter { group -> group.words.any { it in said } }
    return if (guesses.size == 1) ShopMatch(guesses[0].walletId, sure = false) else null
  }

  /** `payee`, joined, is exactly `term`: split as the list writes it, or with no letter on its own (an initial). */
  private fun spells(payee: List<String>, term: String): Boolean =
    payee.joinToString("") == letters(term) && (payee.size == term.split(' ').size || payee.all { it.length > 1 })

  /** `brand` starts at some word: word for word, or when it has `prefixMin` letters or more, inside that word or split into others. */
  private fun hasBrand(payee: List<String>, brand: String, prefixMin: Int): Boolean {
    val wanted = letters(brand)
    val count = brand.split(' ').size
    if (wanted.length < prefixMin) {
      return payee.indices.any { start -> start + count <= payee.size && payee.subList(start, start + count).joinToString("") == wanted }
    }
    return payee.indices.any { start -> payee[start].startsWith(wanted) || spells(payee.subList(start, endOf(payee, start, wanted.length)), brand) }
  }

  /** Where the words from `start` first hold `length` letters, or the end of the payee. */
  private fun endOf(payee: List<String>, start: Int, length: Int): Int {
    var end = start
    var held = 0
    while (end < payee.size && held < length) {
      held += payee[end].length
      end += 1
    }
    return end
  }

  /** The words of the payee name with the company words at its end dropped. */
  private fun bareName(payee: List<String>, companyWords: List<String>): List<String> {
    var end = payee.size
    while (end > 1 && payee[end - 1] in companyWords) end -= 1
    return payee.subList(0, end)
  }

  private fun letters(term: String) = term.replace(" ", "")

  private fun words(text: String): List<String> = text.lowercase().replace(APOSTROPHE, "").split(SPLIT).filter { it.isNotEmpty() }
}
