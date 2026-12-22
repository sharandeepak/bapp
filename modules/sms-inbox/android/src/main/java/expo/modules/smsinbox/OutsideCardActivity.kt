package expo.modules.smsinbox

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.StateListAnimator
import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextUtils
import android.text.TextWatcher
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import android.view.animation.PathInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * SPEC.md section 5, payments made outside bapp: the wallet card over the screen you are on. Plain
 * Android views, so it opens at once without starting the JavaScript app. It only records your
 * choice in OutsideCardStore; the app writes the entry at its next scan. Design: `card-*` keys in
 * design/WalletsApp.dc.html, rules in design/README.md ("Outside payment card").
 *
 * Queue (design pass 1): the card shows the head of OutsideCardStore's queue, oldest debit first,
 * with "1 of 3" in the header when more wait. Pick: the brand's wallet is preselected in a 2x2 grid
 * (brand, 2 most used, Other) with All wallets below, then "Not a spend" or "Add to <wallet>". Each
 * records the choice and crossfades to the next debit; after the last the card closes. A debit that
 * arrives while it is open joins the end of the queue. Tapping outside, the close button or Back
 * closes it and empties the queue: brand debits keep their auto choice, the rest go to To review.
 *
 * Size: at most 440 dp wide, centred at the bottom. When the window is too short, only the middle
 * cell scrolls; the tiles and the list share it, so opening All wallets never moves the card's edges.
 */
class OutsideCardActivity : Activity() {
  companion object {
    /** Live cards, not counting one being recreated for a rotation. PaymentCard reads `showing`. */
    @Volatile private var live = 0

    /** True while a card is on screen, so a new debit joins its queue rather than starting a fresh one. */
    val showing: Boolean get() = live > 0

    private const val ENTER_MS = 360L
    private const val EXIT_MS = 240L
    private const val FADE_MS = 240L
    private const val PHASE_IN_MS = 240L
    private const val PHASE_OUT_MS = 120L
    private const val PHASE_DELAY_MS = 60L
    private const val MICRO_MS = 120L
    private const val PRESS_MS = 120L
    private const val GLINT_EVERY_MS = 4_000L
    private const val GLINT_FIRST_MS = 600L
    private const val GLINT_SWEEP_MS = 1_000L
    /** More wallets than this and All wallets gets a search field. */
    private const val SEARCH_ABOVE = 8
    private const val MAX_TILES = 4
    /** The card never grows wider than this; on a wider window it centres. */
    private const val MAX_CARD_DP = 440
    /** A window shorter than this moves the amount into the header row. */
    private const val COMPACT_BELOW_DP = 480
    /** At this font scale on a window narrower than ONE_COLUMN_BELOW_DP, tiles stack in one column. */
    private const val ONE_COLUMN_FONT_SCALE = 1.5f
    private const val ONE_COLUMN_BELOW_DP = 360
    /** The amounts shrink to fit one line, down to this share of their size. */
    private const val MIN_TEXT_SCALE = 0.7f

    // Saved across a rotation or theme change, so the card keeps its pick. `KEY_CHOICE` names the
    // debit they belong to: the pick is dropped if the queue moved on meanwhile.
    private const val KEY_CHOICE = "choice"
    private const val KEY_PICKED = "picked"
    private const val KEY_EXTRA = "extra"

    /** The design system's standard easing, cubic-bezier(.2, 0, 0, 1). */
    private val EASE = PathInterpolator(0.2f, 0f, 0f, 1f)
    private val MEDIUM: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
  }

  /** Light and dark tokens from design "Wallets Design System" (src/theme/colors.ts). */
  private class Palette(val dark: Boolean) {
    private fun c(light: String, dark: String) = Color.parseColor(if (this.dark) dark else light)
    val scrim = c("#47141418", "#8C000000")
    val sheet = c("#FFFFFF", "#1F1F24")
    val card = c("#FFFFFF", "#1A1A1E")
    val alt = c("#F4F4F5", "#25252B")
    val ink = c("#1B1B1D", "#F2F2F3")
    val onInk = c("#FFFFFF", "#111113")
    val text = c("#1B1B1D", "#F2F2F3")
    // Darker than textMuted in colors.ts, so 11 to 13 sp text keeps 4.5:1 on `alt` (4.6 light, 5.0 dark).
    val muted = c("#6E6E74", "#93939B")
    val line = c("#E6E6E8", "#2C2C33")
    val bad = c("#E5604D", "#EE7562")
    val badInk = c("#C4412D", "#F08070")
    val glint = c("#8CFFFFFF", "#B3FFFFFF")

    fun accent(key: String): Int = when (key) {
      "lavender" -> c("#8B7CF6", "#9D90FF")
      "apricot" -> c("#FFC97A", "#FFD394")
      "teal" -> c("#3BAA8B", "#4CC29F")
      "lime" -> c("#D7EE7A", "#DDF28E")
      "coral" -> c("#FF8F7A", "#FFA08D")
      "sky" -> c("#7CC4F6", "#8FCFFA")
      "rose" -> c("#F59AC0", "#F8ACCB")
      else -> c("#CDBA9A", "#D6C6AA")
    }
  }

  /** One wallet tile. Built when the set of tiles changes; a pick only fades its ring, check and chip. */
  private class Tile(val id: String, val box: View, val ring: GradientDrawable, val check: View, val chip: View?)

  private val handler = Handler(Looper.getMainLooper())
  private val animators = ArrayList<Animator>()
  private val glintLoop = object : Runnable {
    override fun run() {
      sweep(ctaGlint, GLINT_SWEEP_MS)
      handler.postDelayed(this, GLINT_EVERY_MS)
    }
  }

  private lateinit var state: CardState
  private lateinit var p: Palette
  /** The debit on screen: the head of the queue. */
  private lateinit var current: QueuedCard
  private var amount = 0L
  private var choiceId = ""
  /** "N of M": this debit's place and how many the card has had since it opened. */
  private var position = 1
  private var total = 1
  /** Paise per wallet from earlier card choices the app has not scanned yet. */
  private var waiting: Map<String, Long> = emptyMap()
  private var suggestedId: String? = null
  private var picked: CardWallet? = null
  /** A wallet picked from All wallets; it takes the third tile. */
  private var extraId: String? = null
  private var browsing = false
  private var query = ""
  /** Set while the search field is cleared in code, so the watcher does not refill the list. */
  private var ignoreQuery = false
  /** True from the first frame of the exit motion: taps and timers no longer act. */
  private var closing = false
  /** True while one debit crossfades to the next: taps wait for the new one. */
  private var advancing = false
  /** Window under COMPACT_BELOW_DP tall: the amount sits in the header row. */
  private var compact = false
  private var oneColumn = false
  private var reduceMotion = false
  /** The OnBackInvokedCallback (Android 13 and later). `Any` so older phones never load the class. */
  private var backCallback: Any? = null
  private val numbers: NumberFormat = NumberFormat.getNumberInstance(Locale.forLanguageTag("en-IN"))
  private var tiles: List<Tile> = emptyList()
  private var tileIds: List<String> = emptyList()

  private lateinit var root: FrameLayout
  private lateinit var card: LinearLayout
  private lateinit var stage: StageScroll
  private lateinit var stageCell: StackCell
  private lateinit var grid: LinearLayout
  private lateinit var statusLine: TextView
  private lateinit var tileRows: LinearLayout
  private lateinit var allButton: View
  private lateinit var browse: LinearLayout
  private lateinit var browseBack: View
  private var searchField: EditText? = null
  private lateinit var list: LinearLayout
  private lateinit var listScroll: ScrollView
  private lateinit var actions: LinearLayout
  private lateinit var cta: FrameLayout
  private lateinit var ctaLabel: TextView
  private lateinit var ctaGlint: GlintView
  private lateinit var countText: TextView

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // A card recreated for a rotation or theme change was counted already: its old instance kept
    // `live` in onDestroy. Counting it again would leave `showing` true after the card closes.
    @Suppress("DEPRECATION")
    val recreated = lastNonConfigurationInstance != null
    if (!recreated) live += 1
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // The design's 6 px blur behind the scrim. Phones without cross-window blur ignore it.
      window.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
      window.attributes = window.attributes.apply { blurBehindRadius = dp(6) }
    }
    @Suppress("DEPRECATION")
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    registerBack()
    render(savedInstanceState)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString(KEY_CHOICE, choiceId)
    outState.putString(KEY_PICKED, picked?.id)
    outState.putString(KEY_EXTRA, extraId)
  }

  /** PaymentCard added to the queue. The debit on screen stays; only "N of M" changes. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    // A new debit during the exit, or before the first build: show the queue from its head.
    if (closing || !::root.isInitialized) {
      render()
      return
    }
    val queue = OutsideCardStore.readQueue(this)
    if (queue.head == null) return
    total = max(total, queue.total)
    showCount()
  }

  /** Marks the next instance as a recreation, so onCreate does not count it twice. */
  @Suppress("OVERRIDE_DEPRECATION", "DEPRECATION")
  override fun onRetainNonConfigurationInstance(): Any = true

  override fun onDestroy() {
    stopMotion()
    // A rotation or theme change builds the next card from the same queue at once.
    if (!isChangingConfigurations) live = max(0, live - 1)
    super.onDestroy()
  }

  /** Back in All wallets returns to the grid; otherwise it closes the card with its exit motion. Android 12L and older. */
  @Deprecated("Android 13 and later use the OnBackInvokedCallback in registerBack.")
  override fun onBackPressed() {
    onBack()
  }

  /** Android 13 and later: Back goes through `onBack`, so closing plays the exit motion too. */
  private fun registerBack() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || backCallback != null) return
    val callback = OnBackInvokedCallback { onBack() }
    onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
    backCallback = callback
  }

  private fun onBack() {
    if (!::root.isInitialized) {
      finish()
      return
    }
    if (browsing) backToGrid() else exitCard()
  }

  // ---- State ----

  private fun leftOf(w: CardWallet) = w.left - (waiting[w.id] ?: 0L)

  private fun spentOf(w: CardWallet) = w.spent + (waiting[w.id] ?: 0L)

  /** A wallet with a limit that this payment would take below zero. */
  private fun goesOver(w: CardWallet) = w.limit > 0 && leftOf(w) < amount

  private fun amountText(w: CardWallet) = if (w.limit > 0) "${money(leftOf(w))} left" else "${money(spentOf(w))} spent"

  private fun isDark(theme: String) = when (theme) {
    "dark" -> true
    "light" -> false
    else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
  }

  /** Builds the card for the head of the queue. `restore` is the saved state after a rotation or theme change. */
  private fun render(restore: Bundle? = null) {
    stopMotion()
    hideKeyboard() // a new debit can arrive while the search field has the keyboard up
    closing = false
    advancing = false
    val s = OutsideCardStore.readState(this)
    val queue = OutsideCardStore.readQueue(this)
    val head = queue.head
    if (s == null || head == null || s.wallets.isEmpty()) {
      finishQuietly(force = true)
      return
    }
    state = s
    reduceMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    p = Palette(isDark(s.theme))
    // A rotation or a fold recreates the activity, so these follow the window.
    val config = resources.configuration
    compact = config.screenHeightDp in 1 until COMPACT_BELOW_DP
    oneColumn = config.fontScale >= ONE_COLUMN_FONT_SCALE && config.screenWidthDp in 1 until ONE_COLUMN_BELOW_DP

    root = FrameLayout(this).apply {
      setBackgroundColor(p.scrim)
      setOnClickListener { exitCard() }
      // Tap outside closes for touch. TalkBack closes with Back or the close button; a clickable "Close" scrim would swallow every line of the card.
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    card = CardColumn(this, dp(MAX_CARD_DP)).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(20), dp(20), dp(20))
      background = rounded(p.sheet, 28f).apply {
        // Dark mode has no shadow; a hairline keeps the card's edge on the dark scrim.
        if (p.dark) setStroke(dp(1), p.line)
      }
      elevation = if (p.dark) 0f else dp(12).toFloat()
      // Taps on the card do not reach the scrim. A touch listener rather than isClickable, so TalkBack
      // does not read the whole card as one button and still reaches each line.
      setOnTouchListener { _, _ -> true }
    }
    // Keep the pick only when the saved state belongs to the debit still at the head.
    fillCard(queue, restore?.takeIf { it.getString(KEY_CHOICE) == head.choiceId })

    root.addView(
      card,
      FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { setMargins(dp(12), dp(12), dp(12), dp(16)) },
    )
    // Keep the card above the navigation bar, cutouts and the keyboard when the window draws edge to edge.
    root.setOnApplyWindowInsetsListener { view, insets ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      } else {
        @Suppress("DEPRECATION")
        view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
      }
      insets
    }
    setContentView(root)
    enter()
    announce()
  }

  /** The card's lines for the queue's head: header, amount, tiles or list, and the buttons. */
  private fun fillCard(queue: QueueState, restore: Bundle?) {
    val head = queue.head ?: return
    current = head
    amount = head.amount
    choiceId = head.choiceId
    position = queue.position
    total = queue.total
    // Choices already made on this card (earlier debits in the queue) count against the balances.
    waiting = OutsideCardStore.waitingSpend(this, choiceId)
    val suggested = (head.knownWalletId ?: head.guessedWalletId)?.takeIf { id -> state.wallets.any { it.id == id } }
    suggestedId = suggested
    val pickedId = restore?.getString(KEY_PICKED) ?: suggested
    picked = state.wallets.firstOrNull { it.id == pickedId }
    extraId = restore?.getString(KEY_EXTRA)?.takeIf { id -> state.wallets.any { it.id == id } }
    browsing = false
    query = ""
    tiles = emptyList()
    tileIds = emptyList()
    searchField = null

    card.removeAllViews()
    card.addView(header())
    if (!compact) card.addView(amountRow(), stacked(16))

    // The middle cell: tiles and list in one place. The cell keeps the tiles' height; the list
    // fills it and never sets its height.
    stageCell = StackCell(this)
    grid = gridView()
    browse = browseView()
    stageCell.addView(grid, FrameLayout.LayoutParams(MATCH, WRAP))
    stageCell.addView(browse, FrameLayout.LayoutParams(MATCH, MATCH))
    stageCell.scrolls = grid
    stageCell.fit = browse
    stage = StageScroll(this, stageCell).apply {
      isVerticalScrollBarEnabled = false
      isNestedScrollingEnabled = true
      overScrollMode = View.OVER_SCROLL_NEVER
      addView(stageCell, FrameLayout.LayoutParams(MATCH, WRAP))
    }
    // Weight with a 0 height in a wrapping column: the stage takes its natural height, or only the
    // space left when the window is too short for the whole card.
    card.addView(stage, LinearLayout.LayoutParams(MATCH, 0, 1f).apply { topMargin = dp(16) })
    actions = actionsRow()
    card.addView(actions, stacked(16))

    refreshChoose(animate = false)
    showPhase(animate = false)
    startGlint()
    setTitle(pickTitle())
  }

  /** TalkBack reads the window title when the card opens. */
  private fun pickTitle() = "${money(amount)} ${payeeLabel()?.let { "paid to $it" } ?: "UPI payment"}. Add to which wallet?"

  /** "Payment 2 of 3. ₹240 paid to Swiggy. Add to which wallet?", or the title alone for a single debit. */
  private fun announce() {
    val said = if (total > 1) "Payment $position of $total. ${pickTitle()}" else pickTitle()
    @Suppress("DEPRECATION")
    card.announceForAccessibility(said)
  }

  private fun payeeLabel(): String? = current.payeeLabel?.takeIf { it.isNotBlank() }

  /** "2 of 3" beside the payee, shown while more than one debit is in the queue. */
  private fun showCount() {
    countText.text = "$position of $total"
    countText.contentDescription = "Payment $position of $total"
    countText.visibility = if (total > 1) View.VISIBLE else View.GONE
  }

  // ---- Choose ----

  /** Initials, payee and source, and a close button. Nothing here changes with the pick, so the header never reflows. */
  private fun header(): View {
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val avatar = text(p.text, 14f, medium = true).apply {
      text = OutsideCard.initials(payeeLabel())
      gravity = Gravity.CENTER
      background = rounded(p.alt, 999f)
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    row.addView(avatar, LinearLayout.LayoutParams(dp(44), dp(44)))
    val names = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(44)
    }
    names.addView(text(p.text, 14f, medium = true).apply { text = payeeLabel() ?: "UPI payment"; oneLine() })
    val header = OutsideCard.header(current.sourceLabel, current.receivedAtMs, System.currentTimeMillis())
    // In compact mode the "Paid outside bapp" chip has no row of its own, so its words join this line.
    val meta = if (compact) "Paid outside bapp · $header" else header
    names.addView(text(p.muted, 12f).apply { text = meta; oneLine() })
    row.addView(names, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
    countText = text(p.muted, 12f, medium = true).apply { oneLine() }
    row.addView(countText, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(8) })
    showCount()
    if (compact) {
      row.addView(
        text(p.text, 24f, medium = true).apply { text = money(amount); oneLine() },
        LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(12) },
      )
    }
    val close = FrameLayout(this).apply { background = rounded(p.alt, 999f) }
    close.addView(IconView(this, IconView.CLOSE, p.text, 1.5f).noA11y(), FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER))
    asButton(close, "Close") { exitCard() }
    row.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginStart = dp(12) })
    return row
  }

  /** The 32 sp amount, shrinking to fit before it would push the chip off the line. */
  private fun amountRow(): View {
    val digits = FitText(this, spToPx(32f), MIN_TEXT_SCALE).apply {
      setTextColor(p.text)
      typeface = MEDIUM
      letterSpacing = -0.02f
      text = money(amount)
    }
    return AmountRow(this, digits, chip("Paid outside bapp", p.alt, p.muted), dp(10))
  }

  private fun gridView(): LinearLayout {
    val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    // One line, never wraps: "Add to which wallet?" or the picked wallet's balance before and after.
    statusLine = text(p.muted, 12f).apply { oneLine() }
    column.addView(statusLine)
    tileRows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    column.addView(tileRows, stacked(10))
    val button = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(18), 0, dp(14), 0)
      background = rounded(p.alt, 999f)
    }
    val label = text(p.text, 14f, medium = true).apply { text = "All wallets (${state.wallets.size})" }
    button.addView(label, LinearLayout.LayoutParams(0, WRAP, 1f))
    button.addView(IconView(this, IconView.NEXT, p.text, 1.5f).noA11y(), LinearLayout.LayoutParams(dp(20), dp(20)))
    asButton(button, "All wallets, ${state.wallets.size}") { openAll() }
    allButton = button
    column.addView(button, LinearLayout.LayoutParams(MATCH, dp(44)).apply { topMargin = dp(10) })
    return column
  }

  /** Lays the tiles out 2 x 2, or in one column at a large font on a narrow window. */
  private fun buildTiles(shown: List<CardWallet>) {
    tileRows.removeAllViews()
    tiles = shown.map { tile(it) }
    tileIds = shown.map { it.id }
    val perRow = if (oneColumn) 1 else 2
    for (i in tiles.indices step perRow) {
      val pair = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
      // MATCH height inside the row: both tiles take the taller one's height.
      pair.addView(tiles[i].box, LinearLayout.LayoutParams(0, MATCH, 1f))
      if (perRow == 2) {
        pair.addView(tiles.getOrNull(i + 1)?.box ?: View(this), LinearLayout.LayoutParams(0, MATCH, 1f).apply { marginStart = dp(8) })
      }
      tileRows.addView(pair, if (i == 0) LinearLayout.LayoutParams(MATCH, WRAP) else stacked(8))
    }
  }

  private fun tile(w: CardWallet): Tile {
    val over = goesOver(w)
    val isSuggested = w.id == suggestedId
    // The ring is a foreground drawable that fades, so the tile's size never changes.
    val ring = GradientDrawable().apply {
      setColor(Color.TRANSPARENT)
      setStroke(dp(2), p.ink)
      cornerRadius = px(20f)
      alpha = 0
    }
    val box = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      tag = w.id
      setPadding(dp(14), dp(12), dp(14), dp(14))
      background = rounded(p.alt, 20f)
      foreground = ring
    }
    val top = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(22)
    }
    top.addView(text(p.text, 16f).apply { text = w.icon })
    top.addView(text(p.muted, 12f).apply { text = w.name; oneLine() }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(6) })
    // One slot for the check and, on the suggested tile, the "Suggested" chip. Both stay in the
    // slot and fade, so a pick never changes the tile's height or its name's width.
    val slot = FrameLayout(this).apply { minimumWidth = dp(20) }
    val chip = if (isSuggested) {
      chip("Suggested", p.card, p.text, padH = 8).also {
        slot.addView(it, FrameLayout.LayoutParams(WRAP, WRAP, Gravity.CENTER_VERTICAL or Gravity.END))
      }
    } else {
      null
    }
    val check = checkBadge().apply { alpha = 0f }
    slot.addView(check, FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER_VERTICAL or Gravity.END))
    top.addView(slot, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(6) })
    box.addView(top, LinearLayout.LayoutParams(MATCH, WRAP))
    box.addView(text(if (over) p.badInk else p.text, 15f, medium = true).apply { text = amountText(w); oneLine() }, stacked(2))
    val bar = BarView(this, if (over) tint(p.bad, 0.24f) else p.line, p.accent(w.accent)).apply { fraction = shareLeft(w) }
    box.addView(bar, LinearLayout.LayoutParams(MATCH, dp(6)).apply { topMargin = dp(8) })
    val said = buildString {
      append(w.name).append(", ").append(amountText(w))
      if (over) append(", this payment overspends it")
      if (isSuggested) append(", suggested")
    }
    asButton(box, said) { pick(w, fromList = false) }
    return Tile(w.id, box, ring, check, chip)
  }

  private fun shareLeft(w: CardWallet): Float = if (w.limit > 0) (leftOf(w).toFloat() / w.limit).coerceIn(0f, 1f) else 0f

  private fun browseView(): LinearLayout {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.INVISIBLE
    }
    val head = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val back = FrameLayout(this).apply { background = rounded(p.alt, 999f) }
    back.addView(IconView(this, IconView.BACK, p.text, 1.5f).noA11y(), FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER))
    asButton(back, "Back to suggested wallets") { backToGrid() }
    browseBack = back
    head.addView(back, LinearLayout.LayoutParams(dp(44), dp(44)))
    if (state.wallets.size > SEARCH_ABOVE) {
      val search = EditText(this).apply {
        hint = "Search wallets"
        contentDescription = "Search wallets"
        setHintTextColor(p.muted)
        setTextColor(p.text)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        setSingleLine(true)
        imeOptions = EditorInfo.IME_ACTION_SEARCH
        setPadding(dp(18), 0, dp(18), 0)
        background = rounded(p.alt, 999f)
        addTextChangedListener(object : TextWatcher {
          override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
          override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
          override fun afterTextChanged(s: Editable?) {
            if (ignoreQuery) return
            query = s?.toString() ?: ""
            fillList()
          }
        })
      }
      searchField = search
      head.addView(search, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginStart = dp(10) })
    } else {
      head.addView(text(p.text, 14f, medium = true).apply { text = "All wallets" }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
    }
    column.addView(head)
    list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    listScroll = ScrollView(this).apply {
      isVerticalScrollBarEnabled = true
      isNestedScrollingEnabled = true
      addView(list, FrameLayout.LayoutParams(MATCH, WRAP))
    }
    column.addView(listScroll, LinearLayout.LayoutParams(MATCH, 0, 1f).apply { topMargin = dp(10) })
    return column
  }

  private fun fillList() {
    list.removeAllViews()
    val q = query.trim().lowercase()
    val rows = state.wallets.filter { it.name.lowercase().contains(q) }
    if (rows.isEmpty()) {
      list.addView(text(p.muted, 12f).apply { text = "No wallet with that name."; setPadding(dp(4), dp(16), dp(4), dp(16)) })
      return
    }
    for (w in rows) list.addView(row(w), LinearLayout.LayoutParams(MATCH, WRAP))
  }

  private fun row(w: CardWallet): View {
    val on = picked?.id == w.id
    val over = goesOver(w)
    val outer = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val line = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(56)
      setPadding(dp(4), dp(6), dp(4), dp(6))
      isSelected = on
    }
    val emoji = text(p.text, 18f).apply {
      text = w.icon
      gravity = Gravity.CENTER
      background = rounded(p.alt, 999f)
    }
    line.addView(emoji, LinearLayout.LayoutParams(dp(40), dp(40)))
    line.addView(text(p.text, 14f).apply { text = w.name; oneLine() }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
    line.addView(text(if (over) p.badInk else p.text, 14f, medium = true).apply { text = amountText(w) }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(12) })
    val check = if (on) checkBadge() else View(this)
    line.addView(check, LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginStart = dp(12) })
    asButton(line, "${w.name}, ${amountText(w)}${if (over) ", this payment overspends it" else ""}") { pick(w, fromList = true) }
    outer.addView(line)
    outer.addView(View(this).apply { setBackgroundColor(p.line) }, LinearLayout.LayoutParams(MATCH, dp(1)))
    return outer
  }

  private fun actionsRow(): LinearLayout {
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val notSpend = text(p.text, 14f, medium = true).apply {
      text = "Not a spend"
      gravity = Gravity.CENTER
      setPadding(dp(20), 0, dp(20), 0)
      background = rounded(p.alt, 999f)
    }
    asButton(notSpend, "Not a spend, add nothing") { skip() }
    row.addView(notSpend, LinearLayout.LayoutParams(WRAP, dp(56)))
    cta = FrameLayout(this).apply {
      background = rounded(p.ink, 999f)
      clipToOutline = true
    }
    ctaGlint = GlintView(this, p.glint)
    cta.addView(ctaGlint, FrameLayout.LayoutParams(MATCH, MATCH))
    ctaLabel = text(p.onInk, 15f, medium = true).apply { gravity = Gravity.CENTER; oneLine() }
    cta.addView(ctaLabel, FrameLayout.LayoutParams(MATCH, MATCH).apply { setMargins(dp(16), 0, dp(16), 0) })
    asButton(cta, null) { add() }
    row.addView(cta, LinearLayout.LayoutParams(0, dp(56), 1f).apply { marginStart = dp(8) })
    return row
  }

  /** Updates the status line, the tiles and the button for the current pick. Rebuilds the tiles only when their set changes. */
  private fun refreshChoose(animate: Boolean = true) {
    val shown = OutsideCard.tiles(state.wallets, suggestedId, extraId)
    if (shown.map { it.id } != tileIds) {
      buildTiles(shown)
      applyPick(animate = false)
    } else {
      applyPick(animate)
    }
    statusLine.text = statusText()
    allButton.visibility = if (state.wallets.size > MAX_TILES) View.VISIBLE else View.GONE
    val w = picked
    ctaLabel.text = if (w != null) "Add to ${w.name}" else "Pick a wallet"
    cta.contentDescription = ctaLabel.text
    cta.isEnabled = w != null
    cta.alpha = if (w != null) 1f else 0.35f
  }

  /** "Food: ₹640 left. ₹400 after this." with the second sentence in text colour, or danger ink when it goes below zero. */
  private fun statusText(): CharSequence {
    val w = picked ?: return "Add to which wallet?"
    val lead: String
    val tail: String
    if (w.limit > 0) {
      lead = "${w.name}: ${money(leftOf(w))} left. "
      tail = "${money(leftOf(w) - amount)} after this."
    } else {
      lead = "${w.name} has no limit. "
      tail = "${money(spentOf(w))} spent so far."
    }
    return SpannableStringBuilder(lead).apply {
      val start = length
      append(tail)
      setSpan(ForegroundColorSpan(if (goesOver(w)) p.badInk else p.text), start, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
  }

  /** Fades each tile's ring, check and chip to the current pick, in place. */
  private fun applyPick(animate: Boolean) {
    for (t in tiles) {
      val on = picked?.id == t.id
      t.box.isSelected = on
      fadeTo(t.check, if (on) 1f else 0f, animate)
      t.chip?.let { fadeTo(it, if (on) 0f else 1f, animate) }
      val target = if (on) 255 else 0
      if (!animate || reduceMotion) {
        t.ring.alpha = target
      } else if (t.ring.alpha != target) {
        track(ValueAnimator.ofInt(t.ring.alpha, target).apply {
          duration = MICRO_MS
          interpolator = EASE
          addUpdateListener { t.ring.alpha = it.animatedValue as Int }
        }).start()
      }
    }
  }

  private fun pick(w: CardWallet, fromList: Boolean) {
    if (advancing || closing) return
    haptic(HapticFeedbackConstants.CLOCK_TICK)
    picked = w
    if (fromList) {
      extraId = w.id
      closeAll()
    } else {
      refreshChoose()
    }
    // Back on the grid, put TalkBack on the wallet just picked.
    a11yFocus(tiles.firstOrNull { it.id == w.id }?.box)
  }

  private fun openAll() {
    if (advancing || browsing || closing) return
    browsing = true
    fillList()
    listScroll.scrollTo(0, 0)
    showPhase(animate = true)
    a11yFocus(browseBack)
  }

  /** The list's back arrow and the Back gesture. */
  private fun backToGrid() {
    closeAll()
    a11yFocus(allButton)
  }

  private fun closeAll(animate: Boolean = true) {
    browsing = false
    hideKeyboard()
    if (query.isNotEmpty()) {
      query = ""
      ignoreQuery = true
      searchField?.setText("")
      ignoreQuery = false
    }
    refreshChoose(animate = false)
    showPhase(animate)
  }

  /**
   * Shows the tiles or the list in the middle cell. The hidden one is INVISIBLE, never GONE, so the
   * tiles still hold the card's height.
   */
  private fun showPhase(animate: Boolean) {
    val active = if (browsing) browse else grid
    for (v in listOf(grid, browse)) setShown(v, v === active, animate)
    stageCell.active = active
    stage.locked = browsing
    stage.scrollTo(0, 0)
    stageCell.requestLayout()
  }

  /** Outgoing fades over 120 ms; incoming fades in and rises 8 dp over 240 ms after 60 ms. */
  private fun setShown(view: View, on: Boolean, animate: Boolean) {
    view.animate().cancel()
    if (!animate || reduceMotion) {
      view.alpha = if (on) 1f else 0f
      view.translationY = 0f
      view.visibility = if (on) View.VISIBLE else View.INVISIBLE
      return
    }
    if (on) {
      if (view.visibility != View.VISIBLE) {
        view.alpha = 0f
        view.translationY = dp(8).toFloat()
        view.visibility = View.VISIBLE
      }
      view.animate().alpha(1f).translationY(0f).setStartDelay(PHASE_DELAY_MS).setDuration(PHASE_IN_MS).setInterpolator(EASE).start()
    } else if (view.visibility == View.VISIBLE) {
      view.animate().alpha(0f).setStartDelay(0L).setDuration(PHASE_OUT_MS).setInterpolator(EASE).withEndAction {
        view.visibility = View.INVISIBLE
        view.translationY = 0f
      }.start()
    }
  }

  private fun fadeTo(view: View, to: Float, animate: Boolean) {
    view.animate().cancel()
    if (!animate || reduceMotion) {
      view.alpha = to
      return
    }
    view.animate().alpha(to).setStartDelay(0L).setDuration(MICRO_MS).setInterpolator(EASE).start()
  }

  // ---- Decide ----

  private fun add() {
    if (advancing || closing) return
    val w = picked ?: return
    haptic(HapticFeedbackConstants.KEYBOARD_TAP)
    decide(w.id)
  }

  private fun skip() {
    if (advancing || closing) return
    decide(null)
  }

  /** Records the choice for the debit on screen (Not a spend when `walletId` is null), then shows the next or closes. */
  private fun decide(walletId: String?) {
    record(walletId)
    val queue = OutsideCardStore.advanceQueue(this, choiceId)
    if (queue.head == null) exitCard() else advance(queue)
  }

  private fun record(walletId: String?) {
    val choice = CardChoice(
      id = choiceId,
      amount = amount,
      upiRef = current.upiRef,
      payeeUpiId = current.payeeUpiId,
      receivedAtMs = current.receivedAtMs,
      walletId = walletId,
      by = "user",
      decidedAtMs = System.currentTimeMillis(),
    )
    OutsideCardStore.putChoice(this, choice)
  }

  /**
   * The next debit: the card's lines fade out over 120 ms, then the next debit's fade in and rise
   * 8 dp over 240 ms after 60 ms. With Remove animations the swap is instant.
   */
  private fun advance(queue: QueueState) {
    stopMotion()
    hideKeyboard()
    if (reduceMotion) {
      fillCard(queue, null)
      announce()
      return
    }
    advancing = true
    for (i in 0 until card.childCount) {
      val v = card.getChildAt(i)
      v.animate().cancel()
      v.animate().alpha(0f).setStartDelay(0L).setDuration(PHASE_OUT_MS).setInterpolator(EASE).start()
    }
    val leaving = card
    handler.postDelayed({
      if (closing || leaving !== card) return@postDelayed
      // Read again: a debit may have joined the queue during the fade.
      fillCard(OutsideCardStore.readQueue(this).takeIf { it.head != null } ?: queue, null)
      for (i in 0 until card.childCount) {
        val v = card.getChildAt(i)
        v.alpha = 0f
        v.translationY = dp(8).toFloat()
        v.animate().alpha(1f).translationY(0f).setStartDelay(PHASE_DELAY_MS).setDuration(PHASE_IN_MS).setInterpolator(EASE).start()
      }
      advancing = false
      announce()
      a11yFocus(card.getChildAt(0))
    }, PHASE_OUT_MS)
  }

  // ---- Motion ----

  /** The scrim fades in over 240 ms and the card rises from below over 360 ms. */
  private fun enter() {
    if (reduceMotion) return
    root.alpha = 0f
    root.animate().alpha(1f).setDuration(FADE_MS).setInterpolator(EASE).start()
    card.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        card.viewTreeObserver.removeOnPreDrawListener(this)
        card.translationY = card.height * 1.1f
        card.animate().translationY(0f).setDuration(ENTER_MS).setInterpolator(EASE).start()
        return true
      }
    })
  }

  /**
   * Every way out (the last debit decided, close, tap outside, Back): the queue empties, the card
   * drops and the scrim fades over 240 ms, then the activity finishes with no window animation of
   * its own. Brand debits keep their auto choice; the rest go to To review at the next scan.
   */
  private fun exitCard() {
    if (closing || !::root.isInitialized) return
    closing = true
    advancing = false
    OutsideCardStore.clearQueue(this)
    stopMotion()
    hideKeyboard()
    if (reduceMotion) {
      finishQuietly()
      return
    }
    root.animate().cancel()
    root.alpha = 1f
    val scrim = root.background
    track(ValueAnimator.ofInt(255, 0).apply {
      duration = EXIT_MS
      interpolator = EASE
      addUpdateListener { scrim?.alpha = it.animatedValue as Int }
    }).start()
    // A new debit during the exit builds a new card; only the card that is leaving may finish.
    val leaving = card
    leaving.animate().cancel()
    leaving.animate().translationY((leaving.height + dp(24)).toFloat()).setDuration(EXIT_MS).setInterpolator(EASE).withEndAction {
      if (leaving === card) finishQuietly()
    }.start()
  }

  /** `force`: nothing to show at all, so finish whatever the exit state. */
  private fun finishQuietly(force: Boolean = false) {
    // A new debit arrived during the exit: `render` reset `closing` and this card stays.
    if ((!closing && !force) || isFinishing) return
    finish()
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)
  }

  /** The soft light glint across the ink button every 4 s. Off with Remove animations. */
  private fun startGlint() {
    handler.removeCallbacks(glintLoop)
    if (!reduceMotion) handler.postDelayed(glintLoop, GLINT_FIRST_MS)
  }

  private fun sweep(glint: GlintView, ms: Long) {
    track(ValueAnimator.ofFloat(0f, 1f).apply {
      duration = ms
      interpolator = EASE
      addUpdateListener { glint.progress = it.animatedValue as Float }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) {
          glint.progress = -1f
        }
      })
    }).start()
  }

  private fun <T : Animator> track(animator: T): T {
    animators.add(animator)
    animator.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        animators.remove(animation)
      }
    })
    return animator
  }

  /** Stops every timer and animation: the glint loop, the next-debit swap and the ring fades. */
  private fun stopMotion() {
    handler.removeCallbacksAndMessages(null)
    val running = ArrayList(animators)
    animators.clear()
    running.forEach { it.cancel() }
  }

  /** Moves TalkBack to `view` after the views around it changed. No-op without an accessibility service. */
  private fun a11yFocus(view: View?) {
    if (view == null) return
    val a11y = getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
    if (a11y?.isEnabled != true) return
    view.post { view.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null) }
  }

  /** Haptics are always on (design pass 1): a pick ticks, Add taps lightly. */
  private fun haptic(kind: Int) {
    window.decorView.performHapticFeedback(kind)
  }

  private fun hideKeyboard() {
    (getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.hideSoftInputFromWindow(window.decorView.windowToken, 0)
  }

  // ---- View helpers ----

  private val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
  private val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

  private fun dp(value: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

  private fun px(dpValue: Float): Float = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dpValue, resources.displayMetrics)

  private fun spToPx(sp: Float): Float = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, resources.displayMetrics)

  private fun stacked(topDp: Int) = LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = dp(topDp) }

  private fun rounded(color: Int, radiusDp: Float) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = px(radiusDp)
  }

  private fun tint(color: Int, alpha: Float) = Color.argb((alpha * 255).toInt(), Color.red(color), Color.green(color), Color.blue(color))

  /** "₹1,860", "₹1,860.50", "−₹120" (a true minus sign, as in the design). */
  private fun money(paise: Long): String {
    val magnitude = abs(paise)
    numbers.minimumFractionDigits = if (magnitude % 100 == 0L) 0 else 2
    numbers.maximumFractionDigits = 2
    return (if (paise < 0) "−₹" else "₹") + numbers.format(magnitude / 100.0)
  }

  private fun text(color: Int, sizeSp: Float, medium: Boolean = false) = TextView(this).apply {
    setTextColor(color)
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
    typeface = if (medium) MEDIUM else Typeface.DEFAULT
  }

  private fun TextView.oneLine() {
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.END
  }

  private fun View.noA11y(): View = apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }

  private fun chip(label: String, fill: Int, color: Int, padH: Int = 9) = text(color, 11f, medium = true).apply {
    text = label
    letterSpacing = 0.02f
    setPadding(dp(padH), dp(3), dp(padH), dp(3))
    background = rounded(fill, 999f)
  }

  private fun checkBadge(): View = FrameLayout(this).apply {
    background = rounded(p.ink, 999f)
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    addView(IconView(context, IconView.CHECK, p.onInk, 2.5f), FrameLayout.LayoutParams(dp(12), dp(12), Gravity.CENTER))
  }

  /**
   * A tappable view: TalkBack says "Button" (and "Selected" for the picked wallet), and it shrinks to
   * 98.5% while pressed (design README, "Motion and haptics"). With Remove animations the change is instant.
   */
  private fun asButton(view: View, label: CharSequence?, onTap: () -> Unit) {
    view.isClickable = true
    view.isFocusable = true
    if (label != null) view.contentDescription = label
    view.accessibilityDelegate = object : View.AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(host, info)
        info.className = Button::class.java.name
      }
    }
    val press = StateListAnimator()
    fun scaleTo(to: Float) = AnimatorSet().apply {
      playTogether(ObjectAnimator.ofFloat(view, View.SCALE_X, to), ObjectAnimator.ofFloat(view, View.SCALE_Y, to))
      duration = PRESS_MS
      interpolator = EASE
    }
    press.addState(intArrayOf(android.R.attr.state_pressed), scaleTo(0.985f))
    press.addState(intArrayOf(), scaleTo(1f))
    view.stateListAnimator = press
    view.setOnClickListener { onTap() }
  }

  // ---- Layout containers ----

  /** The card's column. Never wider than `maxWidth`; its parent centres it. */
  private class CardColumn(context: Context, private val maxWidth: Int) : LinearLayout(context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      val size = MeasureSpec.getSize(widthMeasureSpec)
      val capped = if (MeasureSpec.getMode(widthMeasureSpec) != MeasureSpec.UNSPECIFIED && size > maxWidth) {
        MeasureSpec.makeMeasureSpec(maxWidth, MeasureSpec.EXACTLY)
      } else {
        widthMeasureSpec
      }
      super.onMeasure(capped, heightMeasureSpec)
    }
  }

  /**
   * Children stacked in one cell. The cell takes the height of its tallest child, except `fit`,
   * which is sized to the cell and never sets it. Every child stays measured while INVISIBLE, so a
   * phase change never changes the cell's height.
   *
   * Inside a StageScroll that is shorter than the cell (`viewport`), the active child decides:
   * `scrolls` keeps the full height and scrolls, `fit` gets the viewport, any other gets the
   * viewport or its own height if taller.
   */
  private class StackCell(context: Context) : FrameLayout(context) {
    var fit: View? = null
    var scrolls: View? = null
    var active: View? = null
    /** Visible height of the enclosing StageScroll, or 0 when unknown or unbounded. */
    var viewport = 0

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      val width = MeasureSpec.getSize(widthMeasureSpec)
      val childWidth = MeasureSpec.makeMeasureSpec(max(0, width - paddingLeft - paddingRight), MeasureSpec.EXACTLY)
      val unbounded = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
      var natural = 0
      for (i in 0 until childCount) {
        val child = getChildAt(i)
        if (child.visibility == View.GONE || child === fit) continue
        child.measure(childWidth, unbounded)
        natural = max(natural, child.measuredHeight)
      }
      val current = active
      val height = if (viewport in 1 until natural && current != null) {
        when {
          current === scrolls -> natural
          current === fit -> viewport
          else -> max(viewport, current.measuredHeight)
        }
      } else {
        natural
      }
      setMeasuredDimension(width, height + paddingTop + paddingBottom)
      val exact = MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
      for (i in 0 until childCount) {
        val child = getChildAt(i)
        if (child.visibility == View.GONE) continue
        if (child === fit || child.layoutParams.height == ViewGroup.LayoutParams.MATCH_PARENT) child.measure(childWidth, exact)
      }
    }
  }

  /** The card's middle. Tells its StackCell how much of it shows, and stops scrolling while `locked` (All wallets scrolls its own list). */
  private class StageScroll(context: Context, private val cell: StackCell) : ScrollView(context) {
    var locked = false

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      cell.viewport = if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED) 0 else MeasureSpec.getSize(heightMeasureSpec) - paddingTop - paddingBottom
      super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean = !locked && super.onInterceptTouchEvent(ev)

    @Suppress("ClickableViewAccessibility")
    override fun onTouchEvent(ev: MotionEvent): Boolean = !locked && super.onTouchEvent(ev)
  }

  /** The amount and its chip on one baseline. The amount gets the width the chip leaves and shrinks to fit it. */
  private class AmountRow(context: Context, private val amount: FitText, private val chip: TextView, private val gap: Int) : ViewGroup(context) {
    init {
      addView(amount)
      addView(chip)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      val width = MeasureSpec.getSize(widthMeasureSpec)
      val unbounded = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
      chip.measure(unbounded, unbounded)
      amount.measure(MeasureSpec.makeMeasureSpec(max(0, width - chip.measuredWidth - gap), MeasureSpec.AT_MOST), unbounded)
      setMeasuredDimension(width, max(amount.measuredHeight, chip.measuredHeight))
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
      amount.layout(0, 0, amount.measuredWidth, amount.measuredHeight)
      val x = amount.measuredWidth + gap
      val y = (amount.baseline - chip.baseline).coerceAtLeast(0)
      chip.layout(x, y, x + chip.measuredWidth, y + chip.measuredHeight)
    }
  }

  /**
   * One line of text that shrinks to fit its width, down to `minScale` of `maxPx`, then ellipsizes.
   * `sample` is fitted too, so a counting number keeps one size.
   */
  private class FitText(context: Context, private val maxPx: Float, private val minScale: Float) : TextView(context) {
    var sample: CharSequence? = null
    private val probe = Paint()

    init {
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      setTextSize(TypedValue.COMPLEX_UNIT_PX, maxPx)
      // The line height at full size, so shrinking to fit never changes the view's height.
      val full = paint.fontMetricsInt
      minHeight = full.bottom - full.top
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      if (MeasureSpec.getMode(widthMeasureSpec) != MeasureSpec.UNSPECIFIED) {
        val room = (MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight).toFloat()
        probe.set(paint)
        probe.textSize = maxPx
        val need = max(probe.measureText(text.toString()), sample?.let { probe.measureText(it.toString()) } ?: 0f)
        // 2% slack: text width does not scale exactly with size, and one pixel over would ellipsize.
        val target = if (need <= room || need <= 0f) maxPx else max(maxPx * minScale, maxPx * room * 0.98f / need)
        if (abs(textSize - target) > 0.5f) setTextSize(TypedValue.COMPLEX_UNIT_PX, target)
      }
      super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }
  }

  // ---- Custom views ----

  /** A rounded progress bar: `fraction` (0 to 1) of the track filled from the start. */
  private class BarView(context: Context, var trackColor: Int, var fillColor: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()

    var fraction = 0f
      set(value) {
        field = value.coerceIn(0f, 1f)
        invalidate()
      }

    init {
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onDraw(canvas: Canvas) {
      val h = height.toFloat()
      val r = h / 2f
      paint.color = trackColor
      rect.set(0f, 0f, width.toFloat(), h)
      canvas.drawRoundRect(rect, r, r, paint)
      if (fraction <= 0f) return
      paint.color = fillColor
      rect.set(0f, 0f, width * fraction, h)
      canvas.drawRoundRect(rect, min(r, rect.width() / 2f), r, paint)
    }
  }

  /**
   * A light band, a third of the width and tilted 20 degrees, that crosses its parent as `progress`
   * goes from 0 to 1. Soft light blending on Android 10 and later, as in the design; a faint white
   * band before that.
   */
  private class GlintView(context: Context, color: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    /** The width the cached shader was built for; -1 forces a rebuild. */
    private var shaderWidth = -1

    var color: Int = color
      set(value) {
        field = value
        shaderWidth = -1
        invalidate()
      }

    var progress = -1f
      set(value) {
        field = value
        invalidate()
      }

    init {
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) paint.blendMode = BlendMode.SOFT_LIGHT
    }

    override fun onDraw(canvas: Canvas) {
      if (progress < 0f || progress > 1f || width == 0) return
      val w = width.toFloat()
      val band = w * 0.34f
      val tall = height * 2.2f
      // From 45% left of the start to 5.2 band widths further, as the design's keyframes.
      val x = -0.45f * w + progress * 5.2f * band
      if (shaderWidth != width) {
        // Built once per size, not on every frame of the sweep.
        val peak = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) color else Color.argb(64, 255, 255, 255)
        paint.shader = LinearGradient(-band / 2f, 0f, band / 2f, 0f, intArrayOf(Color.TRANSPARENT, peak, Color.TRANSPARENT), null, Shader.TileMode.CLAMP)
        shaderWidth = width
      }
      canvas.save()
      canvas.translate(x + band / 2f, height / 2f)
      canvas.rotate(20f)
      canvas.drawRect(-band / 2f, -tall / 2f, band / 2f, tall / 2f, paint)
      canvas.restore()
    }
  }

  /** Stroke icons on a 24-unit grid, from the design's SVGs. */
  private class IconView(context: Context, private val kind: Int, color: Int, private val strokeUnits: Float) : View(context) {
    companion object {
      const val CHECK = 0
      const val NEXT = 1
      const val BACK = 2
      const val CLOSE = 3
    }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      this.color = color
    }
    private val path = Path()

    override fun onDraw(canvas: Canvas) {
      val s = min(width, height) / 24f
      paint.strokeWidth = strokeUnits * s
      path.reset()
      when (kind) {
        CHECK -> {
          path.moveTo(20f * s, 6f * s)
          path.lineTo(9f * s, 17f * s)
          path.lineTo(4f * s, 12f * s)
        }
        NEXT -> {
          path.moveTo(9f * s, 18f * s)
          path.lineTo(15f * s, 12f * s)
          path.lineTo(9f * s, 6f * s)
        }
        CLOSE -> {
          path.moveTo(18f * s, 6f * s)
          path.lineTo(6f * s, 18f * s)
          path.moveTo(6f * s, 6f * s)
          path.lineTo(18f * s, 18f * s)
        }
        else -> {
          path.moveTo(15f * s, 18f * s)
          path.lineTo(9f * s, 12f * s)
          path.lineTo(15f * s, 6f * s)
        }
      }
      canvas.drawPath(path, paint)
    }
  }
}
