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
import android.text.TextUtils
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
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
import kotlin.math.min
import kotlin.math.roundToLong

/**
 * SPEC.md section 5, payments made outside bapp: the wallet card over the screen you are on. Plain
 * Android views, so it opens at once without starting the JavaScript app. It only records your
 * choice in OutsideCardStore; the app writes the entry at its next scan.
 *
 * Pick: the guessed wallet is preselected in a 2x2 grid (guess, 2 most used, Other) with All
 * wallets below, then "Not a spend" or "Add to <wallet>". After Add, or at once for a merchant in
 * memory: the wallet's panel counts down to what is left, then holds 2.5 s with Undo and closes.
 * Tapping outside closes it and keeps whatever is already recorded.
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
    private const val FADE_MS = 240L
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

  private val handler = Handler(Looper.getMainLooper())
  private val animators = ArrayList<Animator>()
  private val glintLoop = object : Runnable {
    override fun run() {
      sweep(ctaGlint, GLINT_SWEEP_MS)
      handler.postDelayed(this, GLINT_EVERY_MS)
    }
  }
  private val closeAfterHold = Runnable { finish() }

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
  private var phase = Phase.CHOOSE
  /** Written to the card's memory copy when the card closes after Add, so Undo leaves no trace. */
  private var learnWalletId: String? = null
  private var reduceMotion = false
  /** The OnBackInvokedCallback (Android 13 and later) while All wallets is open. `Any` so older phones never load the class. */
  private var backCallback: Any? = null
  private val numbers: NumberFormat = NumberFormat.getNumberInstance(Locale.forLanguageTag("en-IN"))

  private lateinit var card: LinearLayout
  private lateinit var topBlock: LinearLayout
  private lateinit var topDot: View
  private lateinit var topLabel: TextView
  private lateinit var topAmount: TextView
  private lateinit var chooseBox: FrameLayout
  private lateinit var grid: LinearLayout
  private lateinit var tileRows: LinearLayout
  private lateinit var allButton: View
  private lateinit var browse: LinearLayout
  private lateinit var browseBack: View
  private lateinit var list: LinearLayout
  private lateinit var listScroll: ScrollView
  private lateinit var actions: LinearLayout
  private lateinit var cta: FrameLayout
  private lateinit var ctaLabel: TextView
  private lateinit var ctaGlint: GlintView
  private lateinit var settle: LinearLayout
  private lateinit var hero: FrameLayout
  private lateinit var heroGlint: GlintView
  private lateinit var heroLabel: TextView
  private lateinit var heroChip: TextView
  private lateinit var heroAmount: TextView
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

  /** Back in All wallets returns to the grid; otherwise it closes the card. Android 12L and older. */
  @Deprecated("Android 13 and later use the OnBackInvokedCallback in syncBack.")
  override fun onBackPressed() {
    if (browsing) backToGrid() else super.onBackPressed()
  }

  /** Registers a back callback only while All wallets is open, so Back closes the card everywhere else. */
  private fun syncBack() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val current = backCallback as? OnBackInvokedCallback
    if (browsing && current == null) {
      val callback = OnBackInvokedCallback { backToGrid() }
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
      backCallback = callback
    } else if (!browsing && current != null) {
      onBackInvokedDispatcher.unregisterOnBackInvokedCallback(current)
      backCallback = null
    }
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

    val root = FrameLayout(this).apply {
      setBackgroundColor(p.scrim)
      setOnClickListener { finish() }
      // Tap outside closes for touch. TalkBack closes with Back; a clickable "Close" scrim would swallow every line of the card.
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    card = LinearLayout(this).apply {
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
    card.addView(amountRow(), stacked(16))
    chooseBox = FrameLayout(this)
    grid = gridView()
    browse = browseView()
    chooseBox.addView(grid, FrameLayout.LayoutParams(MATCH, WRAP))
    chooseBox.addView(browse, FrameLayout.LayoutParams(MATCH, MATCH))
    card.addView(chooseBox, stacked(16))
    actions = actionsRow()
    card.addView(actions, stacked(16))
    settle = settleView()
    card.addView(settle, stacked(16))

    root.addView(
      card,
      FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM).apply { setMargins(dp(12), dp(12), dp(12), dp(16)) },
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
    enter(root)

    // After a rotation keep the phase the card was in: an Undo there must not snap back to "added".
    val settled = if (restore != null) {
      restore.getBoolean(KEY_SETTLED) && picked != null
    } else {
      // A merchant you placed before: the receiver already recorded it, so open on "added" with Undo.
      known != null && OutsideCard.memoryWallet(s, intent.getStringExtra(EXTRA_PAYEE_UPI), intent.getStringExtra(EXTRA_PAYEE_NAME)) == known
    }
    syncBack()
    if (settled) {
      startSettle(byTap = false)
    } else {
      refreshChoose()
      startGlint()
      setTitle(pickTitle())
    }
  }

  /** TalkBack reads the window title when the card opens. */
  private fun pickTitle() = "${money(amount)} ${payeeLabel()?.let { "paid to $it" } ?: "UPI payment"}. Add to which wallet?"

  private fun payeeLabel(): String? = intent.getStringExtra(EXTRA_PAYEE_LABEL)?.takeIf { it.isNotBlank() }

  // ---- Choose ----

  private fun header(): View {
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.TOP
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
    names.addView(text(p.muted, 13f).apply { text = header; oneLine() })
    row.addView(names, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })

    topBlock = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.END
    }
    val labelRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL or Gravity.END
    }
    topDot = View(this)
    labelRow.addView(topDot, LinearLayout.LayoutParams(dp(8), dp(8)).apply { marginEnd = dp(6) })
    topLabel = text(p.muted, 13f).apply { oneLine(); maxWidth = dp(140) }
    labelRow.addView(topLabel)
    topBlock.addView(labelRow)
    topAmount = text(p.text, 20f, medium = true).apply { gravity = Gravity.END }
    topBlock.addView(topAmount, LinearLayout.LayoutParams(WRAP, WRAP).apply { gravity = Gravity.END })
    row.addView(topBlock, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(12) })
    return row
  }

  private fun amountRow(): View {
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      isBaselineAligned = true
    }
    row.addView(text(p.text, 40f, medium = true).apply { text = money(amount); letterSpacing = -0.02f })
    row.addView(
      chip("Paid outside bapp", p.alt, p.muted),
      LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(10) },
    )
    return row
  }

  private fun gridView(): LinearLayout {
    val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    column.addView(text(p.muted, 13f).apply { text = "Add to which wallet?" })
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

  private fun tile(w: CardWallet): View {
    val on = picked?.id == w.id
    val over = goesOver(w)
    val isSuggested = w.id == suggestedId
    // The picked tile shows its check in the chip's place; TalkBack still hears "suggested".
    val suggested = !on && isSuggested
    val box = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      tag = w.id
      setPadding(dp(14), dp(12), dp(14), dp(14))
      // A 2 dp ring on the picked tile; a clear one otherwise so the size never changes.
      background = rounded(p.alt, 20f).apply { setStroke(dp(2), if (on) p.ink else Color.TRANSPARENT) }
      isSelected = on
    }
    val top = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(20)
    }
    top.addView(text(p.text, 16f).apply { text = w.icon })
    top.addView(text(p.muted, 13f).apply { text = w.name; oneLine() }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(6) })
    if (on) {
      top.addView(checkBadge(), LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginStart = dp(6) })
    } else if (suggested) {
      top.addView(chip("Suggested", p.card, p.text, padH = 8), LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(6) })
    }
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
    return box
  }

  private fun shareLeft(w: CardWallet): Float = if (w.limit > 0) (leftOf(w).toFloat() / w.limit).coerceIn(0f, 1f) else 0f

  private fun browseView(): LinearLayout {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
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
            query = s?.toString() ?: ""
            fillList()
          }
        })
      }
      head.addView(search, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginStart = dp(10) })
    } else {
      head.addView(text(p.text, 15f, medium = true).apply { text = "All wallets" }, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(12) })
    }
    column.addView(head)
    list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    listScroll = ScrollView(this).apply {
      isVerticalScrollBarEnabled = true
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
    val notSpend = text(p.ink, 15f, medium = true).apply {
      text = "Not a spend"
      gravity = Gravity.CENTER
      setPadding(dp(16), 0, dp(16), 0)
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

  /** Redraws the top-right balance, the tiles, the list and the button for the current pick. */
  private fun refreshChoose() {
    val w = picked
    topBlock.visibility = if (w != null) View.VISIBLE else View.INVISIBLE
    if (w != null) {
      topDot.background = rounded(p.accent(w.accent), 999f)
      topLabel.text = if (w.limit > 0) "${w.name} left" else "${w.name} spent"
      topAmount.text = money(if (w.limit > 0) leftOf(w) else spentOf(w))
      topAmount.setTextColor(if (goesOver(w)) p.badInk else p.text)
    }
    tileRows.removeAllViews()
    val tiles = OutsideCard.tiles(state.wallets, suggestedId, extraId)
    for (i in tiles.indices step 2) {
      val pair = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
      pair.addView(tile(tiles[i]), LinearLayout.LayoutParams(0, WRAP, 1f))
      val second = tiles.getOrNull(i + 1)
      pair.addView(if (second != null) tile(second) else View(this), LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(8) })
      tileRows.addView(pair, if (i == 0) LinearLayout.LayoutParams(MATCH, WRAP) else stacked(8))
    }
    allButton.visibility = if (state.wallets.size > MAX_TILES) View.VISIBLE else View.GONE
    grid.visibility = if (browsing) View.GONE else View.VISIBLE
    browse.visibility = if (browsing) View.VISIBLE else View.GONE
    if (browsing) fillList()
    syncBack()
    ctaLabel.text = if (w != null) "Add to ${w.name}" else "Pick a wallet"
    cta.contentDescription = ctaLabel.text
    cta.isEnabled = w != null
    cta.alpha = if (w != null) 1f else 0.35f
  }

  private fun pick(w: CardWallet, fromList: Boolean) {
    if (phase != Phase.CHOOSE) return
    haptic(HapticFeedbackConstants.CLOCK_TICK)
    picked = w
    if (fromList) {
      extraId = w.id
      closeAll()
    } else {
      refreshChoose()
    }
    // The tiles are rebuilt, so put TalkBack back on the wallet just picked.
    a11yFocus(tileRows.findViewWithTag(w.id))
  }

  private fun openAll() {
    if (phase != Phase.CHOOSE || browsing) return
    // Freeze the height the grid had, so the card and its buttons stay put while the list shows.
    chooseBox.layoutParams = chooseBox.layoutParams.apply { height = chooseBox.height }
    browsing = true
    refreshChoose()
    fade(browse)
    a11yFocus(browseBack)
  }

  /** The list's back arrow and the Back gesture. */
  private fun backToGrid() {
    closeAll()
    a11yFocus(allButton)
  }

  private fun closeAll() {
    browsing = false
    query = ""
    hideKeyboard()
    rebuildBrowse()
    chooseBox.layoutParams = chooseBox.layoutParams.apply { height = WRAP }
    refreshChoose()
  }

  private fun hideKeyboard() {
    (getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.hideSoftInputFromWindow(window.decorView.windowToken, 0)
  }

  /** A fresh list header clears the search text without firing the watcher on a stale list. */
  private fun rebuildBrowse() {
    chooseBox.removeView(browse)
    browse = browseView()
    chooseBox.addView(browse, FrameLayout.LayoutParams(MATCH, MATCH))
  }

  // ---- Decide ----

  private fun add() {
    if (phase != Phase.CHOOSE) return
    val w = picked ?: return
    haptic(HapticFeedbackConstants.KEYBOARD_TAP)
    record(w.id)
    learnWalletId = w.id
    startSettle(byTap = true)
  }

  private fun skip() {
    if (phase != Phase.CHOOSE) return
    record(null)
    finish()
  }

  /** Back to the pick. The card's choice is removed, so nothing is recorded unless you decide again. */
  private fun undo() {
    if (phase != Phase.SETTLE) return
    stopMotion()
    OutsideCardStore.removeChoices(this, listOf(choiceId))
    learnWalletId = null
    phase = Phase.CHOOSE
    settle.visibility = View.GONE
    chooseBox.visibility = View.VISIBLE
    actions.visibility = View.VISIBLE
    refreshChoose()
    fade(chooseBox)
    startGlint()
    setTitle(pickTitle())
    a11yFocus(picked?.let { tileRows.findViewWithTag<View>(it.id) })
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

  private fun settleView(): LinearLayout {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
    }
    hero = FrameLayout(this).apply { clipToOutline = true }
    heroGlint = GlintView(this, p.glint)
    hero.addView(heroGlint, FrameLayout.LayoutParams(MATCH, MATCH))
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
    heroChip = chip("Overspent", p.sheet, p.badInk).apply { visibility = View.GONE }
    labelRow.addView(heroChip)
    content.addView(labelRow)
    heroAmount = text(p.text, 40f, medium = true).apply { letterSpacing = -0.02f }
    content.addView(heroAmount, stacked(4))
    heroSpent = text(p.text, 13f)
    content.addView(heroSpent)
    heroBar = BarView(this, Color.TRANSPARENT, Color.TRANSPARENT)
    content.addView(heroBar, LinearLayout.LayoutParams(MATCH, dp(8)).apply { topMargin = dp(16) })
    heroDays = text(p.text, 13f)
    content.addView(heroDays, stacked(12))
    hero.addView(content, FrameLayout.LayoutParams(MATCH, WRAP))
    column.addView(hero, LinearLayout.LayoutParams(MATCH, WRAP))

    val done = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val okDot = FrameLayout(this).apply { background = rounded(p.ok, 999f) }
    okDot.addView(IconView(this, IconView.CHECK, Color.WHITE, 2f).noA11y(), FrameLayout.LayoutParams(dp(16), dp(16), Gravity.CENTER))
    okDot.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    done.addView(okDot, LinearLayout.LayoutParams(dp(32), dp(32)))
    addedText = text(p.text, 15f)
    done.addView(addedText, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(10) })
    val undoButton = text(p.text, 15f, medium = true).apply {
      text = "Undo"
      gravity = Gravity.CENTER
      setPadding(dp(18), 0, dp(18), 0)
      background = rounded(p.alt, 999f)
    }
    asButton(undoButton, "Undo, back to the wallet pick") { undo() }
    done.addView(undoButton, LinearLayout.LayoutParams(WRAP, dp(44)).apply { marginStart = dp(10) })
    column.addView(done, stacked(12))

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
    if (browsing) closeAll()
    phase = Phase.SETTLE
    topBlock.visibility = View.INVISIBLE
    chooseBox.visibility = View.GONE
    actions.visibility = View.GONE
    settle.visibility = View.VISIBLE
    if (byTap) fade(settle)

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
    heroChip.visibility = View.GONE
    holdTrack.visibility = View.INVISIBLE
    addedText.text = "${money(amount)} added to ${w.name}"
    setTitle(addedText.text)

    val days = OutsideCard.daysLeft(state.resetsAtMs, System.currentTimeMillis())
    heroDays.visibility = if (days == null) View.GONE else View.VISIBLE
    if (days != null) {
      val resets = SimpleDateFormat("d MMM", Locale.ENGLISH).format(Date(state.resetsAtMs ?: 0L))
      heroDays.text = when (days) {
        0 -> "Last day · resets $resets"
        1 -> "1 day left · resets $resets"
        else -> "$days days left · resets $resets"
      }
    }

    val hasLimit = w.limit > 0
    heroBar.visibility = if (hasLimit) View.VISIBLE else View.GONE
    val from = if (hasLimit) leftOf(w) else spentOf(w)
    val to = if (hasLimit) from - amount else from + amount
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
      heroChip.visibility = if (over) View.VISIBLE else View.GONE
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
    settle.announceForAccessibility("${addedText.text}. $result")

    // With TalkBack exploring by touch the card waits for you: tap outside or Undo.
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

  private fun enter(root: View) {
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

  private fun fade(view: View) {
    if (reduceMotion) return
    view.alpha = 0f
    view.translationY = dp(8).toFloat()
    view.animate().alpha(1f).translationY(0f).setDuration(FADE_MS).setInterpolator(EASE).start()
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

  /** Stops every timer and animation: the glint loop, the count, the bar and the hold. */
  private fun stopMotion() {
    handler.removeCallbacksAndMessages(null)
    val running = ArrayList(animators)
    animators.clear()
    running.forEach { it.cancel() }
  }

  /** Moves TalkBack to `view` after the views around it were rebuilt. No-op without an accessibility service. */
  private fun a11yFocus(view: View?) {
    if (view == null) return
    val a11y = getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
    if (a11y?.isEnabled != true) return
    view.post { view.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null) }
  }

  private fun haptic(kind: Int) {
    if (::state.isInitialized && state.haptics) window.decorView.performHapticFeedback(kind)
  }

  // ---- View helpers ----

  private val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
  private val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

  private fun dp(value: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

  private fun stacked(topDp: Int) = LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = dp(topDp) }

  private fun rounded(color: Int, radiusDp: Float) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, radiusDp, resources.displayMetrics)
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
   * 97% while pressed. With Remove animations the scale change is instant.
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
    press.addState(intArrayOf(android.R.attr.state_pressed), scaleTo(0.97f))
    press.addState(intArrayOf(), scaleTo(1f))
    view.stateListAnimator = press
    view.setOnClickListener { onTap() }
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
