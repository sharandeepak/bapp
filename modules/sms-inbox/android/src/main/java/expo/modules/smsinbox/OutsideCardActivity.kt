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
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/**
 * SPEC.md section 5, payments made outside bapp: the wallet card over the screen you are on. Plain
 * Android views, so it opens at once without starting the JavaScript app. It only records your
 * choice in OutsideCardStore; the app writes the entry at its next scan. Design: `card-*` keys in
 * design/WalletsApp.dc.html, rules in design/README.md ("Outside payment card").
 *
 * Pick: the guessed wallet is preselected in a 2x2 grid (guess, 2 most used, Other) with All
 * wallets below, then "Not a spend" or "Add to <wallet>". After Add, or at once for a merchant in
 * memory: the wallet's panel counts down to what is left, then holds 2.5 s with Undo and closes.
 * Tapping outside or the close button closes it and keeps whatever is already recorded.
 *
 * Size: at most 440 dp wide, centred at the bottom. One height for the card's whole life: the
 * tiles, the list and the panel share one cell, and the buttons and the Undo row share another, so
 * no phase moves the card's edges. When the window is too short, only the middle cell scrolls.
 */
class OutsideCardActivity : Activity() {
  companion object {
    const val EXTRA_CHOICE_ID = "choiceId"
    const val EXTRA_AMOUNT = "amount"
    const val EXTRA_UPI_REF = "upiRef"
    const val EXTRA_PAYEE_UPI = "payeeUpiId"
    /** Optional: the payee name alone, for name memory when there is no payee UPI ID. */
    const val EXTRA_PAYEE_NAME = "payeeName"
    const val EXTRA_PAYEE_LABEL = "payeeLabel"
    /** The signal time in epoch ms: the header's age ("3 min ago") and the time of the choice. */
    const val EXTRA_RECEIVED_AT = "receivedAtMs"
    const val EXTRA_KNOWN_WALLET = "knownWalletId"
    /** Optional: where the payment was seen, such as "GPay" or "Bank email". Defaults to "Bank SMS". */
    const val EXTRA_SOURCE_LABEL = "sourceLabel"

    private const val ENTER_MS = 360L
    private const val EXIT_MS = 240L
    private const val FADE_MS = 240L
    private const val PHASE_IN_MS = 240L
    private const val PHASE_OUT_MS = 120L
    private const val PHASE_DELAY_MS = 60L
    private const val MICRO_MS = 120L
    private const val PRESS_MS = 120L
    private const val COUNT_MS = 600L
    private const val BAR_MS = 360L
    private const val HOLD_MS = 2_500L
    private const val GLINT_EVERY_MS = 4_000L
    private const val GLINT_FIRST_MS = 600L
    private const val GLINT_SWEEP_MS = 1_000L
    private const val FLASH_SWEEP_MS = 720L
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

    // Saved across a rotation or theme change, so the card keeps its pick and its Undo.
    private const val KEY_PICKED = "picked"
    private const val KEY_EXTRA = "extra"
    private const val KEY_SETTLED = "settled"
    private const val KEY_LEARN = "learn"
    /** The shown payment's extras: after onNewIntent, or a generated choice id, the system would relaunch with the first intent. */
    private const val KEY_EXTRAS = "extras"

    /** The design system's standard easing, cubic-bezier(.2, 0, 0, 1). */
    private val EASE = PathInterpolator(0.2f, 0f, 0f, 1f)
    private val MEDIUM: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
  }

  private enum class Phase { CHOOSE, SETTLE }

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
    val ok = c("#3BAA8B", "#4CC29F")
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

    /** Text on a solid accent: white on lavender and teal, ink on the rest (onWallet in colors.ts). */
    fun onAccent(key: String): Int = if (key == "lavender" || key == "teal") Color.WHITE else Color.parseColor("#1B1B1D")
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
  private val closeAfterHold = Runnable { exitCard() }

  private lateinit var state: CardState
  private lateinit var p: Palette
  private var amount = 0L
  private var choiceId = ""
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
  private var phase = Phase.CHOOSE
  /** True from the first frame of the exit motion: taps and timers no longer act. */
  private var closing = false
  /** Window under COMPACT_BELOW_DP tall: the amount sits in the header row. */
  private var compact = false
  private var oneColumn = false
  /** Written to the card's memory copy when the card closes after Add, so Undo leaves no trace. */
  private var learnWalletId: String? = null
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
  private lateinit var done: LinearLayout
  private lateinit var hero: FrameLayout
  private lateinit var heroGlint: GlintView
  private lateinit var heroLabel: TextView
  private lateinit var heroChip: TextView
  private lateinit var heroAmount: FitText
  private lateinit var heroSpent: TextView
  private lateinit var heroBar: BarView
  private lateinit var heroDays: TextView
  private lateinit var addedText: TextView
  private lateinit var holdTrack: FrameLayout
  private lateinit var holdFill: View

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // The design's 6 px blur behind the scrim. Phones without cross-window blur ignore it.
      window.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
      window.attributes = window.attributes.apply { blurBehindRadius = dp(6) }
    }
    @Suppress("DEPRECATION")
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    savedInstanceState?.getBundle(KEY_EXTRAS)?.let { intent.replaceExtras(it) }
    registerBack()
    render(savedInstanceState)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString(KEY_PICKED, picked?.id)
    outState.putString(KEY_EXTRA, extraId)
    outState.putBoolean(KEY_SETTLED, phase == Phase.SETTLE)
    outState.putString(KEY_LEARN, learnWalletId)
    outState.putBundle(KEY_EXTRAS, intent.extras)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // A second payment while this card is open: keep what this card recorded, then show the new one.
    if (phase == Phase.SETTLE) commitLearn()
    setIntent(intent)
    render()
  }

  override fun onDestroy() {
    stopMotion()
    // A rotation or theme change carries the pending memory to the new card in the saved state, so Undo there still leaves no trace.
    if (phase == Phase.SETTLE && !isChangingConfigurations) commitLearn()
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

  /** Builds the card for the current intent. `restore` is the saved state after a rotation or theme change. */
  private fun render(restore: Bundle? = null) {
    stopMotion()
    hideKeyboard() // a new payment can arrive while the search field has the keyboard up
    closing = false
    val s = OutsideCardStore.readState(this)
    amount = intent.getLongExtra(EXTRA_AMOUNT, 0L)
    if (s == null || amount <= 0L || s.wallets.isEmpty()) {
      finish()
      return
    }
    state = s
    // One id per card, so Add after an auto add replaces it and Undo removes it.
    choiceId = intent.getStringExtra(EXTRA_CHOICE_ID) ?: UUID.randomUUID().toString().also { intent.putExtra(EXTRA_CHOICE_ID, it) }
    waiting = OutsideCardStore.waitingSpend(this, choiceId)
    val known = intent.getStringExtra(EXTRA_KNOWN_WALLET)?.takeIf { id -> s.wallets.any { it.id == id } }
    suggestedId = known
    val pickedId = restore?.getString(KEY_PICKED) ?: known
    picked = s.wallets.firstOrNull { it.id == pickedId }
    extraId = restore?.getString(KEY_EXTRA)?.takeIf { id -> s.wallets.any { it.id == id } }
    browsing = false
    query = ""
    phase = Phase.CHOOSE
    learnWalletId = restore?.getString(KEY_LEARN)
    reduceMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    p = Palette(isDark(s.theme))
    // A rotation or a fold recreates the activity, so these follow the window.
    val config = resources.configuration
    compact = config.screenHeightDp in 1 until COMPACT_BELOW_DP
    oneColumn = config.fontScale >= ONE_COLUMN_FONT_SCALE && config.screenWidthDp in 1 until ONE_COLUMN_BELOW_DP
    tiles = emptyList()
    tileIds = emptyList()
    searchField = null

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
    card.addView(header())
    if (!compact) card.addView(amountRow(), stacked(16))

    // The middle cell: tiles, list and panel in one place. The cell keeps the tallest of the tiles
    // and the panel; the list fills it and never sets its height.
    stageCell = StackCell(this)
    grid = gridView()
    hero = heroView()
    browse = browseView()
    stageCell.addView(grid, FrameLayout.LayoutParams(MATCH, WRAP))
    stageCell.addView(hero, FrameLayout.LayoutParams(MATCH, MATCH))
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

    // The bottom cell: the buttons and the "added" row with Undo in one place.
    val footer = StackCell(this)
    actions = actionsRow()
    done = doneView()
    footer.addView(actions, FrameLayout.LayoutParams(MATCH, WRAP))
    footer.addView(done, FrameLayout.LayoutParams(MATCH, WRAP))
    card.addView(footer, stacked(16))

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

    // After a rotation keep the phase the card was in: an Undo there must not snap back to "added".
    val settled = if (restore != null) {
      restore.getBoolean(KEY_SETTLED) && picked != null
    } else {
      // A merchant you placed before: the receiver already recorded it, so open on "added" with Undo.
      known != null && OutsideCard.memoryWallet(s, intent.getStringExtra(EXTRA_PAYEE_UPI), intent.getStringExtra(EXTRA_PAYEE_NAME)) == known
    }
    // Build the tiles first even when the card opens on "added": the invisible grid holds the
    // card's height, so a later Undo does not grow the card.
    refreshChoose(animate = false)
    if (settled) {
      startSettle(byTap = false)
    } else {
      showPhase(animate = false)
      startGlint()
      setTitle(pickTitle())
    }
  }

  /** TalkBack reads the window title when the card opens. */
  private fun pickTitle() = "${money(amount)} ${payeeLabel()?.let { "paid to $it" } ?: "UPI payment"}. Add to which wallet?"

  private fun payeeLabel(): String? = intent.getStringExtra(EXTRA_PAYEE_LABEL)?.takeIf { it.isNotBlank() }

  // ---- Choose ----

  /** Initials, payee and source, and a close button. Nothing here changes with the pick, so the header never reflows. */
  private fun header(): View {
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val avatar = text(p.text, 15f, medium = true).apply {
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
    names.addView(text(p.text, 15f, medium = true).apply { text = payeeLabel() ?: "UPI payment"; oneLine() })
    val seenAt = intent.getLongExtra(EXTRA_RECEIVED_AT, System.currentTimeMillis())
    val header = OutsideCard.header(intent.getStringExtra(EXTRA_SOURCE_LABEL), seenAt, System.currentTimeMillis())
    // In compact mode the "Paid outside bapp" chip has no row of its own, so its words join this line.
    val meta = if (compact) "Paid outside bapp · $header" else header
    names.addView(text(p.muted, 13f).apply { text = meta; oneLine() })
    row.addView(names, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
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

  /** The 40 sp amount, shrinking to fit before it would push the chip off the line. */
  private fun amountRow(): View {
    val digits = FitText(this, spToPx(40f), MIN_TEXT_SCALE).apply {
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
    statusLine = text(p.muted, 13f).apply { oneLine() }
    column.addView(statusLine)
    tileRows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    column.addView(tileRows, stacked(10))
    val button = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(18), 0, dp(14), 0)
      background = rounded(p.alt, 999f)
    }
    val label = text(p.text, 15f, medium = true).apply { text = "All wallets (${state.wallets.size})" }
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
    top.addView(text(p.muted, 13f).apply { text = w.name; oneLine() }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(6) })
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
    box.addView(text(if (over) p.badInk else p.text, 17f, medium = true).apply { text = amountText(w); oneLine() }, stacked(2))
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
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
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
      head.addView(text(p.text, 15f, medium = true).apply { text = "All wallets" }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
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
      list.addView(text(p.muted, 13f).apply { text = "No wallet with that name."; setPadding(dp(4), dp(16), dp(4), dp(16)) })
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
    line.addView(text(p.text, 15f).apply { text = w.name; oneLine() }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
    line.addView(text(if (over) p.badInk else p.text, 15f, medium = true).apply { text = amountText(w) }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(12) })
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
    val notSpend = text(p.text, 15f, medium = true).apply {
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
    ctaLabel = text(p.onInk, 16f, medium = true).apply { gravity = Gravity.CENTER; oneLine() }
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
    if (phase != Phase.CHOOSE || closing) return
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
    if (phase != Phase.CHOOSE || browsing || closing) return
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
   * Shows the cells for the current phase: the tiles, the list or the panel in the middle, the
   * buttons or the Undo row at the bottom. Hidden ones are INVISIBLE, never GONE, so they still
   * hold the card's height.
   */
  private fun showPhase(animate: Boolean) {
    val settled = phase == Phase.SETTLE
    val active = when {
      settled -> hero
      browsing -> browse
      else -> grid
    }
    for (v in listOf(grid, browse, hero)) setShown(v, v === active, animate)
    setShown(actions, !settled, animate)
    setShown(done, settled, animate)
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
    if (phase != Phase.CHOOSE || closing) return
    val w = picked ?: return
    haptic(HapticFeedbackConstants.KEYBOARD_TAP)
    record(w.id)
    learnWalletId = w.id
    startSettle(byTap = true)
  }

  private fun skip() {
    if (phase != Phase.CHOOSE || closing) return
    record(null)
    exitCard()
  }

  /** Back to the pick. The card's choice is removed, so nothing is recorded unless you decide again. */
  private fun undo() {
    if (phase != Phase.SETTLE || closing) return
    stopMotion()
    OutsideCardStore.removeChoices(this, listOf(choiceId))
    learnWalletId = null
    phase = Phase.CHOOSE
    holdTrack.visibility = View.INVISIBLE
    refreshChoose(animate = false)
    showPhase(animate = true)
    startGlint()
    setTitle(pickTitle())
    a11yFocus(picked?.let { w -> tiles.firstOrNull { it.id == w.id }?.box })
  }

  private fun record(walletId: String?) {
    val choice = CardChoice(
      id = choiceId,
      amount = amount,
      upiRef = intent.getStringExtra(EXTRA_UPI_REF),
      payeeUpiId = intent.getStringExtra(EXTRA_PAYEE_UPI),
      receivedAtMs = intent.getLongExtra(EXTRA_RECEIVED_AT, System.currentTimeMillis()),
      walletId = walletId,
      by = "user",
      decidedAtMs = System.currentTimeMillis(),
    )
    OutsideCardStore.putChoice(this, choice)
  }

  /**
   * The next card for this merchant already knows it, even before the app runs: by payee UPI ID, or
   * by normalised payee name when there is none (as `learn` in src/services/sms-service.ts).
   */
  private fun commitLearn() {
    val walletId = learnWalletId ?: return
    learnWalletId = null
    val upi = intent.getStringExtra(EXTRA_PAYEE_UPI)
    if (upi != null) {
      OutsideCardStore.learn(this, upi, walletId)
      return
    }
    OutsideCard.payeeNameKey(intent.getStringExtra(EXTRA_PAYEE_NAME))?.let { OutsideCardStore.learnName(this, it, walletId) }
  }

  // ---- Settle ----

  /** The wallet's accent panel. It fills the middle cell: label at the top, the count at the bottom. */
  private fun heroView(): FrameLayout {
    val panel = FrameLayout(this).apply {
      clipToOutline = true
      visibility = View.INVISIBLE
    }
    heroGlint = GlintView(this, p.glint)
    panel.addView(heroGlint, FrameLayout.LayoutParams(MATCH, MATCH))
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(20), dp(20), dp(20))
    }
    val labelRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    heroLabel = text(p.text, 13f).apply { oneLine() }
    labelRow.addView(heroLabel, LinearLayout.LayoutParams(0, WRAP, 1f))
    // INVISIBLE, never GONE, here and below: the panel keeps one height whatever it shows.
    heroChip = chip("Overspent", p.sheet, p.badInk).apply { visibility = View.INVISIBLE }
    labelRow.addView(heroChip)
    content.addView(labelRow)
    // Takes the panel's extra height when it fills a cell sized by the tiles.
    content.addView(View(this).apply { minimumHeight = dp(12) }, LinearLayout.LayoutParams(MATCH, 0, 1f))
    heroAmount = FitText(this, spToPx(40f), MIN_TEXT_SCALE).apply {
      typeface = MEDIUM
      letterSpacing = -0.02f
    }
    content.addView(heroAmount, LinearLayout.LayoutParams(MATCH, WRAP))
    heroSpent = text(p.text, 13f)
    content.addView(heroSpent)
    heroBar = BarView(this, Color.TRANSPARENT, Color.TRANSPARENT)
    content.addView(heroBar, LinearLayout.LayoutParams(MATCH, dp(8)).apply { topMargin = dp(16) })
    heroDays = text(p.text, 13f)
    content.addView(heroDays, stacked(12))
    panel.addView(content, FrameLayout.LayoutParams(MATCH, MATCH))
    return panel
  }

  /** "₹240 added to Food" with Undo, and the hold line. Shares the bottom cell with the buttons. */
  private fun doneView(): LinearLayout {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.INVISIBLE
    }
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val okDot = FrameLayout(this).apply { background = rounded(p.ok, 999f) }
    okDot.addView(IconView(this, IconView.CHECK, Color.WHITE, 2f).noA11y(), FrameLayout.LayoutParams(dp(16), dp(16), Gravity.CENTER))
    okDot.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    row.addView(okDot, LinearLayout.LayoutParams(dp(32), dp(32)))
    addedText = text(p.text, 15f)
    row.addView(addedText, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(10) })
    val undoButton = text(p.text, 15f, medium = true).apply {
      text = "Undo"
      gravity = Gravity.CENTER
      setPadding(dp(18), 0, dp(18), 0)
      background = rounded(p.alt, 999f)
    }
    asButton(undoButton, "Undo, back to the wallet pick") { undo() }
    row.addView(undoButton, LinearLayout.LayoutParams(WRAP, dp(44)).apply { marginStart = dp(10) })
    column.addView(row)

    holdTrack = FrameLayout(this).apply {
      background = rounded(p.line, 999f)
      clipToOutline = true
      visibility = View.INVISIBLE
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    holdFill = View(this).apply { setBackgroundColor(p.ink) }
    holdTrack.addView(holdFill, FrameLayout.LayoutParams(MATCH, MATCH))
    column.addView(holdTrack, LinearLayout.LayoutParams(MATCH, dp(2)).apply { topMargin = dp(12) })
    return column
  }

  /** Shows the wallet's panel and counts down from the old to the new amount. `byTap` is false for a memory hit. */
  private fun startSettle(byTap: Boolean) {
    val w = picked ?: return
    stopMotion()
    if (browsing) closeAll(animate = false)
    phase = Phase.SETTLE

    val ink = p.onAccent(w.accent)
    val soft = tint(ink, 0.85f)
    hero.background = rounded(p.accent(w.accent), 24f)
    heroGlint.color = p.glint
    heroLabel.setTextColor(soft)
    heroAmount.setTextColor(ink)
    heroSpent.setTextColor(soft)
    heroDays.setTextColor(soft)
    heroBar.trackColor = if (ink == Color.WHITE) tint(Color.WHITE, 0.3f) else tint(ink, 0.15f)
    heroBar.fillColor = ink
    heroChip.visibility = View.INVISIBLE
    holdTrack.visibility = View.INVISIBLE
    addedText.text = "${money(amount)} added to ${w.name}"
    setTitle(addedText.text)
    showPhase(animate = byTap)

    val days = OutsideCard.daysLeft(state.resetsAtMs, System.currentTimeMillis())
    heroDays.visibility = if (days == null) View.INVISIBLE else View.VISIBLE
    if (days != null) {
      val resets = SimpleDateFormat("d MMM", Locale.ENGLISH).format(Date(state.resetsAtMs ?: 0L))
      heroDays.text = when (days) {
        0 -> "Last day · resets $resets"
        1 -> "1 day left · resets $resets"
        else -> "$days days left · resets $resets"
      }
    }

    val hasLimit = w.limit > 0
    heroBar.visibility = if (hasLimit) View.VISIBLE else View.INVISIBLE
    val from = if (hasLimit) leftOf(w) else spentOf(w)
    val to = if (hasLimit) from - amount else from + amount
    // Fit the wider of the two ends, so the digits keep one size while they count.
    val fromText = money(from)
    val toText = money(to)
    heroAmount.sample = if (fromText.length >= toText.length) fromText else toText
    heroAmount.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_NONE
    showCount(w, from, to, 0f)

    if (reduceMotion) {
      showCount(w, from, to, 1f)
      heroBar.fraction = barShare(w, to)
      countDone(w, to)
      return
    }
    heroBar.fraction = barShare(w, from)
    track(ValueAnimator.ofFloat(heroBar.fraction, barShare(w, to)).apply {
      duration = BAR_MS
      interpolator = EASE
      addUpdateListener { heroBar.fraction = it.animatedValue as Float }
    }).start()
    track(ValueAnimator.ofFloat(0f, 1f).apply {
      duration = COUNT_MS
      interpolator = DecelerateInterpolator(1.5f) // 1 - (1 - t)^3, an ease-out cubic
      addUpdateListener { showCount(w, from, to, it.animatedValue as Float) }
      addListener(object : AnimatorListenerAdapter() {
        private var cancelled = false
        override fun onAnimationCancel(animation: Animator) {
          cancelled = true
        }
        override fun onAnimationEnd(animation: Animator) {
          if (!cancelled) countDone(w, to)
        }
      })
    }).start()
  }

  private fun barShare(w: CardWallet, left: Long): Float = if (w.limit > 0) (left.coerceAtLeast(0L).toFloat() / w.limit).coerceIn(0f, 1f) else 0f

  /** The panel at `f` (0 to 1) of the way from `from` to `to`. Whole rupees while counting, exact at the end. */
  private fun showCount(w: CardWallet, from: Long, to: Long, f: Float) {
    val raw = from + ((to - from) * f.toDouble()).roundToLong()
    val shown = if (f >= 1f) to else (raw / 100L) * 100L
    heroAmount.text = money(shown)
    if (w.limit > 0) {
      val over = shown < 0
      heroLabel.text = if (over) "Over budget in ${w.name}" else "Left in ${w.name}"
      heroChip.visibility = if (over) View.VISIBLE else View.INVISIBLE
      heroSpent.text = "${money(spentOf(w) + (from - shown))} of ${money(w.limit)} spent"
    } else {
      heroLabel.text = "Spent in ${w.name}"
      heroSpent.text = "No monthly limit"
    }
  }

  private fun countDone(w: CardWallet, to: Long) {
    val over = w.limit > 0 && to < 0
    if (!reduceMotion) sweep(heroGlint, FLASH_SWEEP_MS)
    haptic(
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        if (over) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.CONFIRM
      } else {
        if (over) HapticFeedbackConstants.LONG_PRESS else HapticFeedbackConstants.VIRTUAL_KEY
      },
    )
    val result = when {
      w.limit <= 0 -> "${money(to)} spent in ${w.name}."
      over -> "${money(-to)} over budget in ${w.name}."
      else -> "${money(to)} left in ${w.name}."
    }
    @Suppress("DEPRECATION")
    done.announceForAccessibility("${addedText.text}. $result")

    // With TalkBack exploring by touch the card waits for you: close, tap outside or Undo.
    val a11y = getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
    if (a11y?.isTouchExplorationEnabled == true) return
    holdTrack.visibility = View.VISIBLE
    holdFill.pivotX = 0f
    holdFill.scaleX = 1f
    if (!reduceMotion) {
      track(ObjectAnimator.ofFloat(holdFill, View.SCALE_X, 1f, 0f).apply {
        duration = HOLD_MS
        interpolator = LinearInterpolator()
      }).start()
    }
    handler.postDelayed(closeAfterHold, HOLD_MS)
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
   * Every way out (Not a spend, close, tap outside, Back, end of the hold): the card drops and the
   * scrim fades over 240 ms, then the activity finishes with no window animation of its own.
   */
  private fun exitCard() {
    if (closing || !::root.isInitialized) return
    closing = true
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
    // A new payment during the exit builds a new card; only the card that is leaving may finish.
    val leaving = card
    leaving.animate().cancel()
    leaving.animate().translationY((leaving.height + dp(24)).toFloat()).setDuration(EXIT_MS).setInterpolator(EASE).withEndAction {
      if (leaving === card) finishQuietly()
    }.start()
  }

  private fun finishQuietly() {
    // A new payment arrived during the exit: `render` reset `closing` and this card stays.
    if (!closing || isFinishing) return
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

  /** Stops every timer and animation: the glint loop, the count, the bar, the hold and the ring fades. */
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

  private fun haptic(kind: Int) {
    if (::state.isInitialized && state.haptics) window.decorView.performHapticFeedback(kind)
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
