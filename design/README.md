# Design source

These files come from the Claude Design project "Wallets" (project id `f55e6d13-72b9-4049-9392-cc215be4a38a`), copied byte for byte on 2026-11-26. On 2026-12-14 the outside payment card was added here by hand to `WalletsApp.dc.html` and `Wallets Screens.dc.html` (section "Outside payment card" below). From that date the files in this folder are the source; edit them here and keep `support.js` as it is. On 2026-12-15 onboarding was redrawn as 3 screens (section "Onboarding redesign" below).

To view the files, serve this folder (`python3 -m http.server 8765 --directory design`) and open `http://127.0.0.1:8765/WalletsApp.dc.html`. Opened from `file://`, some browsers do not run `support.js`.

To view a file, open it in a browser from this folder. Each `.dc.html` loads `support.js` beside it.

## Files

| File | What it holds |
|------|---------------|
| `WalletsApp.dc.html` | The interactive prototype. Every screen, sheet and state is rendered from this one component. Its `PRESETS` table (in the script at the bottom) maps each screen key below to its state. |
| `Wallets Screens.dc.html` | A canvas of every screen key in light and dark, with the motion and haptic note for each. It imports `WalletsApp`. |
| `Wallets Design System.dc.html` | Tokens (colour, type, radii, spacing, depth), components with their states, the motion table and the haptics table. |
| `support.js` | The Claude Design runtime that renders `.dc.html` files. Not app code. |
| `doc-page.js` | A print helper from the Claude Design starter. Not used by the screens. |

## Colour tokens

Names are the design system's names. The CSS variable in the files is in brackets.

| Token | Light | Dark | Use |
|-------|-------|------|-----|
| canvas (`--canvas`) | `#F0F0F0` | `#0F0F11` | Screen background |
| card (`--card`) | `#FFFFFF` | `#1A1A1E` | Cards, header buttons |
| cardAlt (`--alt`) | `#F4F4F5` | `#25252B` | Inputs, chips, icon circles |
| ink (`--ink`) | `#1B1B1D` | `#F2F2F3` | Primary pills, nav, active state |
| onInk (`--onink`) | `#FFFFFF` | `#111113` | Text on ink |
| text (`--text`) | `#1B1B1D` | `#F2F2F3` | Body text |
| textMuted (`--muted`) | `#8C8C92` | `#8A8A92` | Labels, meta |
| textDetail (`--soft` in PayFlow) | `#66666D` | `#A2A2AA` | Small details on Pay that must read outdoors |
| hairline (`--line`) | `#E6E6E8` | `#2C2C33` | Dividers, progress tracks |
| dash (`--dash`) | `#C9C9CE` | `#3A3A42` | Dashed "Add wallet" border |
| success (`--ok`) | `#3BAA8B` | `#4CC29F` | Verified, credits |
| warning (`--warn`) | `#F2A93B` | `#F6B95A` | Pending, low |
| danger (`--bad`) | `#E5604D` | `#EE7562` | Overspend, destructive |
| successInk (`--okink`) | `#23806A` | `#4CC29F` | Success text on tints |
| warningInk (`--warnink`) | `#9A5B0C` | `#F6B95A` | Warning text on tints |
| dangerInk (`--badink`) | `#C4412D` | `#F08070` | Danger text, negative balances |
| summary (`--sum`) | `#1B1B1D` | `#1F1F24` | Home summary card |
| summaryText (`--sumtext`) | `#FFFFFF` | `#F2F2F3` | Text on summary card |
| summaryMuted (`--summuted`) | `#9A9AA2` | `#8A8A92` | Muted text on summary card |
| summaryPill (`--sumpill`) | `#FFFFFF` | `#F2F2F3` | "Scan & pay" pill on summary card |
| nav (`--nav`) | `#1B1B1D` | `#F2F2F3` | Floating nav bar |
| navOn (`--navon`) | `#FFFFFF` | `#111113` | Active tab pill, Scan button |
| navIdleIcon (`--navidleicon`) | `#D4D4D8` | `#2A2A30` | Idle tab icon and label |
| sheet (`--sheet`) | `#FFFFFF` | `#1F1F24` | Bottom sheets |
| scrim (`--scrim`) | `rgba(20,20,24,.28)` | same | Behind sheets, with 6 px blur |

Wallet accents. Text on the accent is white for lavender and teal, and `#1B1B1D` for the rest.

| Accent | Light | Dark |
|--------|-------|------|
| lavender | `#8B7CF6` | `#9D90FF` |
| apricot | `#FFC97A` | `#FFD394` |
| teal | `#3BAA8B` | `#4CC29F` |
| lime | `#D7EE7A` | `#DDF28E` |
| coral | `#FF8F7A` | `#FFA08D` |
| sky | `#7CC4F6` | `#8FCFFA` |
| rose | `#F59AC0` | `#F8ACCB` |
| sand | `#CDBA9A` | `#D6C6AA` |

Tints are `color-mix(in srgb, <colour> N%, transparent)`: warning tag 22%, success and danger tags 16%, overspent track 24%, peeking hero layer 45% accent over canvas.

## Type (Poppins 400, 500, 600)

| Role | Size / line height | Weight | Letter spacing |
|------|--------------------|--------|----------------|
| Display | 32 / 38 | 500 | -0.64 |
| Greeting | 24 / 30 | 600 | -0.4 |
| Screen title | 18 / 24 | 500 | -0.18 |
| Card title | 15 / 20 | 500 | 0 |
| Amount | 15 / 20 | 500 | 0 |
| Body | 14 / 20 | 400 | 0 |
| Label, meta | 12 / 16 | 400, muted | 0 |
| Micro | 11 / 14 | 500 | +0.2 |

Balances use Medium, never Bold. SemiBold is only for the greeting and onboarding headlines. Money uses Indian grouping (`₹1,00,000`), drops paise when zero, and writes minus as `−₹60` (U+2212).

## Spacing, radii, depth

| Item | Value |
|------|-------|
| Grid | 4 pt |
| Screen gutter | 20 |
| Card padding | 20 |
| Gap between cards | 12 |
| Gap between sections | 24 |
| Icon button | 48 circle, icon 22 (40 inside settings rows) |
| Primary pill | 56 high, 15 Medium |
| Secondary pill | 44 high, 14 Medium |
| Segmented control | 52 high, 4 inner padding |
| Progress bar | 8 high |
| Floating nav | 64 high, 16 from bottom; centre Scan button 76 circle with a 6 px canvas ring |
| Line icons | 24 grid, 1.5 stroke, round caps and joins |

| Radius | Value |
|--------|-------|
| Hero card | 28 |
| Card | 24 |
| Tile | 20 |
| Sheet top | 32 |
| Pills, chips, circles | 999 |
| Checkbox | 6 |

| Shape | Spec |
|-------|------|
| Notch | 28 x 10 concave cut, top centre of the 2nd and later stacked card or tile row |
| Cut-out corner | Canvas scoop with radius 34 at bottom right, inverse corners radius 20, holds a pill |
| Peeking layer | 45% accent tint, 14 px above the hero, inset 26 left and 12 right |

| Depth | Light | Dark |
|-------|-------|------|
| Cards | No shadow | No shadow, surfaces step up: canvas, card, cardAlt, sheet |
| Nav, sheets, toasts | `0 12px 32px rgba(0,0,0,.12)` | None |
| Scan button | `0 0 0 6px canvas, 0 12px 28px rgba(0,0,0,.22)` | Same ring |

## Motion and haptics

Motion tokens match SPEC.md section 9 (micro 120, standard 240, emphasis 360 ms, `cubic-bezier(0.2, 0, 0, 1)`, soft spring 27/180, snappy 36/320, both without overshoot). Additions in the design:

- Screen push: the previous screen shifts back 20% and dims.
- Circle buttons press to 96%. Cards, tiles and pills press to 98.5%. Both ease over 120 ms with no bounce. (The design file says 94% and 97% on a spring; the owner asked for subtler motion.)
- Scan corners breathe from scale 1 to 0.93 over 1.8 s.
- Reduce motion turns every animation into a 160 ms crossfade, and counts jump to the final value.
- The pending spinner turns once per 900 ms.

The haptics table matches SPEC.md section 9. One wording change: "save failed" fires the error haptic.

## Screen keys

The keys come from `PRESETS` in `WalletsApp.dc.html`. Open the prototype and pick a key from the rail to see it.

| Key | Screen | Components |
|-----|--------|-----------|
| `onb-1` | Welcome | Progress bar ("1 of 3"), greeting headline "Spend with a plan.", primary pill "Get started" |
| `onb-2` | Your wallets | Progress bar, back circle, wallet tiles, locked "Other" tile ("Catches anything unassigned"), dashed "Add wallet" tile, UPI apps row (overlapping logos, "GPay, PhonePe", "UPI apps on this phone. GPay opens first.", "Change" pill), primary pill "Continue" |
| `onb-2-sheet` | Edit wallet sheet | Bottom sheet, emoji circle, name input, accent swatches, amount input, category chips, segmented Expire / Carry over |
| `onb-2-apps` | UPI apps sheet | From "Change". App rows with grip, logo circle, name, "On this phone" or "Not installed", "Default" tag on the first picked, checkbox, "Done" pill |
| `onb-3` | Track payments | One list card of source rows (icon circle, title, one line, ink "Allow" or "Connect" pill, "Why?" link), "Everything stays on this phone." line, primary pill "Continue" that always works |
| `onb-3-why` | Why? open | The SMS row's reason expanded in place: check and cross lines, "Hide" |
| `onb-3-sms` | SMS on | The SMS row's pill replaced by an "On" tag |
| `onb-3-gmail` | Gmail connected | Bank email row reads "aarav@gmail.com. Found HDFC Bank alerts." with "On"; a third row "Instant email alerts" with "Turn on" |
| `onb-3-done` | All on | All three rows read "On" |
| `onb-3-unsupported` | Bank not supported | Bank email row in warning ink, "Your bank's emails aren't supported yet.", muted "Connected" tag, no instant alerts row |
| `onb-3-blocked` | Blocked by Android | Warning panel under the SMS row: restricted settings steps and an "Open App info" pill |
| `onb-3-help` | Gmail not notifying | Sheet from the instant alerts reason: three numbered steps, "Open Gmail", "Done" |
| `home-setup` | Home, Finish setup | Home plus a "Finish setup" card under the summary: count chip ("2 left"), 40 close circle, one row per item still off (icon circle, title, one line, chevron) |
| `home` | Home | Greeting header, summary card (segmented ring, legend, cut-out "Scan & pay" pill), wallet tiles grid, Recent card with entry rows and "View all", floating nav |
| `home-pending` | Home, waiting for SMS | Home plus pending banner (spinner, text, Cancel pill) and a pending entry row |
| `confirmed` | Confirmed by SMS | Home with updated balances, verified entry row, success toast "₹200 paid from Food. ₹440 left." |
| `scan` | Scan, searching | Dark camera view, close and torch circle buttons (torch on the back camera only), a switch-camera circle at the bottom right above the bottom card, breathing viewfinder corners, hint "Point at the shop's UPI QR", bottom card with "Pick from gallery" and "Paste UPI link" pills |
| `scan-detected` | Scan, detected | Corners locked on the QR |
| `scan-invalid` | Not a UPI QR | Error toast "This isn't a UPI QR" |
| `scan-denied` | Camera off | Card "Camera is off" with "Allow camera" pill, gallery and paste pills still shown |
| `pay` | Pay | Option A in `Pay Directions.dc.html`, drawn by `PayFlow.dc.html`. Back circle, payee name and UPI ID; big centred amount with "Add a note"; "Pay from Food" line with "Suggested for this shop"; 2-column wallet tiles (36 emoji circle, name, "₹440 left after"), the selected one with a 2 ink ring and check badge; primary pill "Pay ₹200 with GPay" with app logo and chevron; in-app keypad. With more than 6 wallets the sixth tile is "All wallets". A note above the pill shows only when Paytm or PhonePe is the selected app |
| `pay-locked` | Amount set by shop | Amount with a lock circle and "Amount set by the shop", no keypad, taller tiles (84) |
| `pay-notenough` | Not enough balance | Bottom sheet with warning icon circle, title, shortfall line, "Pay anyway" pill, "Pick another wallet" link |
| `pay-apps` | Switch UPI app | Bottom sheet "Pay with" with UPI app picker circles, selected one ringed |
| `pay-opening` | Opening Paytm | Full overlay, app logo in a white circle, "Scan the QR again in Paytm and pay ₹200". Only for an app that cannot take the amount; GPay, CRED and BHIM open at once |
| `detail` | Wallet detail | Back and edit circles, hero card (accent, peeking layer, progress, "Resets 1 Dec", cut-out "Add expense" pill), pending banner, segmented All / Credit / Debit, date filter chip, in and out summary, entries card grouped by day |
| `detail-filter` | Date filter | Bottom sheet "Show entries from" with This month, Last month, Last 3 months, Custom rows |
| `detail-range` | Custom range | Bottom sheet with a month calendar, range in ink pills, Apply pill |
| `detail-empty` | Empty range | Empty state "No entries in this range", "Try a different month." |
| `entry-pending` | Entry, pending | Entry sheet: large amount, merchant and UPI ID, wallet chip, Time, Status tag, "Cancel payment" |
| `entry-confirmed` | Entry, confirmed | Entry sheet with "Verified by bank SMS" or "Not verified", UPI ref, "Move to another wallet", "Mark as refunded" |
| `add` | Add expense | Bottom sheet: amount input, wallet chips, note pill, date row "Today", "Add expense" pill |
| `edit` | Edit wallet, also New wallet | Form card: emoji circle, name, accent swatches, monthly amount, category chips, segmented Unused money, note "New amount applies from 1 Dec", "Save wallet" pill, "Archive wallet" danger link |
| `activity` | Activity tab | Segmented All / Credit / Debit, date filter chip, wallet chips row, entries grouped by day across all wallets |
| `activity-wallet` | Activity filtered | Food chip selected, Debit |
| `activity-filter` | Activity date filter | Same date filter sheet as wallet detail |
| `review` | Review tab | Intro line, cards per unmatched debit (amount, payee, time, "Assign to wallet" and "Ignore" pills), badge on nav |
| `review-assign` | Assign to wallet | Bottom sheet with wallet tiles to pick, toast on pick |
| `review-empty` | Review, empty | Empty state "Nothing to review" |
| `card-pick` | Outside payment card, suggested wallet preselected | Header (initials, payee, source, 44 close circle), amount with "Paid outside bapp" chip, one-line status ("Food: ₹640 left. ₹400 after this."), 2x2 wallet tiles, "All wallets (5)", "Not a spend" and "Add to Food" |
| `card-new` | Outside payment card, new merchant | Nothing picked, status reads "Add to which wallet?", button reads "Pick a wallet" at 35% |
| `card-all` | Outside payment card, All wallets | List of every wallet in the space the tiles used, back circle |
| `card-added` | Outside payment card, added | Accent panel ("Left in Food", count, bar, days left) in the tiles' space; "₹240 added to Food" with Undo and the 2.5 s hold line in the buttons' space |
| `card-over` | Outside payment card, overspent | "Over budget in Entertainment", Overspent chip, empty bar |
| `card-landscape` | Outside payment card, 844 x 390 | Card 440 wide and centred; amount in the header row; tiles scroll |
| `card-fold` | Outside payment card, 720 x 840 | Card 440 wide and centred |
| `detect` | Payment detection | Back circle, title. Sources card with the onboarding source rows: Bank SMS (Allow, then a toggle), Bank email (Connect, then one row per mailbox with "Checked 4 min ago" and Remove, then "Add Gmail account" while under two), Instant email alerts (once a mailbox is connected), Wallet card. Bank accounts card (Tracked accounts, "2 of 3 accounts"). Collapsed Testing card. "Everything stays on this phone." |
| `detect-off` | Nothing on | Allow, Connect and Turn on pills; no Instant email alerts row |
| `detect-all` | All on, two Gmail | Every source "On", two mailbox rows, no Add row |
| `detect-disc` | Gmail disconnected | Mailbox line in warning ink, "Reconnect" ink pill and "Remove" under it |
| `detect-remove` | Remove Gmail | Inline confirm under the mailbox: "Remove <address>? bapp stops reading it. Its entries stay.", Cancel and a danger Remove pill |
| `detect-attn` | Needs attention | Card above Sources with a count chip and one row per problem (warning icon circle, title, line, one secondary pill) |
| `detect-blocked` | Blocked by Android | The onboarding warning panel under the SMS row |
| `detect-testing` | Testing open | "Save notification samples" toggle, "4 of 20 saved, digits hidden.", "Share samples" pill |
| `settings` | Settings tab | Grouped cards: Appearance (Theme segmented, Wallet cards segmented Soft / Vivid / Plain, Haptics toggle), Wallets (Manage wallets, Archived), Payments (UPI apps with the picked apps' logos, which opens the UPI apps sheet; Payment detection with one status line: "3 of 4 on", "All on" or "Needs attention" in warning ink; Auto-confirm after 30 min), Cycle (Credit day), Data (Export, Reset app), About (Version, "Wallets never holds your money.") |

The prototype's side rail (theme, Reduce motion, "Simulate bank SMS now", jump list, haptic log, and on card screens the Frame switch and "Replay card") is a design tool, not app UI. "Simulate bank SMS now" is the web dev panel from SPEC.md section 5.

## Components

| Component | Variants and states |
|-----------|---------------------|
| Primary pill | Default, pressed (98.5%, brightness .92), disabled (35% opacity); optional leading icon circle or app logo and trailing chevron |
| Secondary pill | On canvas uses card, on cards uses cardAlt; default, pressed, disabled (50%) |
| Text link | Ink, or danger ink for destructive |
| Circle icon button | 48, card on canvas, cardAlt on cards; pressed 96% |
| Segmented control | 2 and 3 options; ink pill glides in 200 ms with no bounce |
| Wallet chip | Emoji, name, accent dot; selected is ink with filled dot, idle is card with ring dot |
| Filter chip | Label with chevron down |
| Count chip | Micro text on cardAlt, for "9 spends" |
| Toggle | On (ink track), off (hairline track), disabled (40%) |
| Checkbox | Checked (ink square, check), unchecked (muted border) |
| Amount input | Editing with blinking caret, locked with lock circle and note, error with "Enter an amount" in danger ink |
| Text pill input | cardAlt, trailing icon |
| Status tag | Pending (warning tint), Not verified (warning outline), Verified (success tint), Cancelled (muted, amount struck through), Overspend (danger tint), Low (warning tint), Default |
| Summary card | Ink card, segmented ring with one segment per wallet, legend, cut-out pill |
| Wallet tile | Normal, low (under 25% left, "Low" tag), overspent (danger amount, danger track, "Overspent" tag), no limit ("Other"); notch on row 2 and later; style Soft (accent gradient, 22% tint by default), Vivid (solid accent), Plain (card) |
| Wallet hero | Accent card, peeking layer, white progress on 30% white track, cut-out pill |
| Entry row | Icon circle (emoji or initials), title, meta "10:24 am, 26 Nov", signed amount, optional tag |
| Pending banner | Card pill, spinner, text, Cancel pill |
| Pay wallet tile | 36 emoji circle on a soft accent tint, name, one line of what the payment does; selected has a 2 ink ring and a check badge |
| Keypad | 1 to 9, point, 0, delete in 3 columns, keys 44 to 56 high |
| Bottom sheet | 32 top radius, grab handle, scrim with blur |
| Toast | Ink pill from the top; success (check), error |
| Empty state | Icon circle, title, one line |
| Error state | Danger icon circle, "Couldn't save", "Your changes are still here.", "Try again" pill |
| Floating nav | Home, Review (badge), centre Scan button, Activity, Subs. Settings opens from the circle in the Home header (section "Subscriptions") |
| UPI app picker | 56 logo circles, selected ringed; logos are letter placeholders to swap for real ones |
| Settings row | Icon circle, label, value, toggle or chevron |
| Calendar | Month grid, range in ink pills |
| Source row | Icon circle, title, one line, then an ink pill (Allow, Connect, Turn on; 50% while connecting) or an "On" tag that crossfades in; "Why?" link that expands one level of check and cross lines; optional warning panel |
| Setup card | Title, count chip, close circle, rows with chevron. Each row leaves when its item is done; the card hides when none are left |

## Differences from SPEC.md

In the design, not in SPEC.md:

1. Activity tab: every entry across wallets, filtered by direction, date range and wallet. It needs a route such as `/(tabs)/activity`, and a cross-wallet `listEntries` with `walletId` optional. Home "View all" opens it.
2. Floating nav: four tabs with a centre Scan button. SPEC.md has three tabs.
3. Settings "Wallet cards" (Soft, Vivid, Plain). It needs a new setting key, for example `tileStyle`.
4. "Low" tag on a tile when under 25% of the monthly amount is left. SPEC.md has no low rule. DESIGN_PROMPT.md says 20%.
5. Pay has a "Remember ... for this merchant" checkbox. SPEC.md A5 remembers the pick every time.
6. Entry detail and Add expense are sheets over the wallet screen. SPEC.md lists them as routes (`/entry/[id]`, `/expense/new`).
7. Assigning a review item shows a toast.
8. Error state copy "Couldn't save" with "Try again".

In SPEC.md, missing from the design:

1. Delete for a manual entry (F5).
2. Manage wallets screen with reorder and restore. Settings only shows the rows.
3. Archived wallets list. The row shows "None".
4. Loading states. Only empty and error states exist.
5. Paste UPI link input. Only the pill exists.
6. Share QR flow. Dropped: Pay no longer shares the QR.
7. Export and Reset app results (share sheet, two-step confirm).

## How the build resolves these

The design wins on look and on the items it adds. SPEC.md fills the gaps, built from the design system's components.

| Item | Decision | Owner PR |
|------|----------|----------|
| Activity tab | Build it as `/(tabs)/activity`. `EntryQuery.walletId` is optional. | 2 (route), 8 (screen) |
| Floating nav | Four tabs (Home, Review, Activity, Subscriptions) and a centre Scan button that opens `/scan`. Settings is a pushed screen from the Home header circle (section "Subscriptions"). | 2 |
| Wallet cards setting | New setting key `tileStyle`: `soft` (default), `vivid`, `plain`. | 1 (key), 7 (row) |
| Low tag | Shown when under 25% of the monthly amount is left. | 6, 8 |
| Remember checkbox | Dropped with merchant memory (SPEC.md A5). | 4, 9 |
| Entry detail, Add expense | Keep the SPEC.md routes, presented as sheets (`presentation: 'formSheet'`). | 2 |
| Assign toast, "Couldn't save" | Build as designed. | 9, 6 |
| Delete manual entry, Manage wallets, Archived list, loading, paste input, export, reset | Build per SPEC.md with design system components and tokens. | 7, 8, 9 |

## Outside payment card

The card from SPEC.md section 5 that shows over any app after a UPI payment made outside bapp (`OutsideCardActivity.kt`). It was not in the Claude Design files; the screen keys `card-*` above are its design.

### Audit of the current card (2026-12-14)

| # | Problem | Cause in `OutsideCardActivity.kt` |
|---|---------|-----------------------------------|
| 1 | After Add, the card's top edge drops by about 150 dp in one frame. Undo snaps it back up. | `startSettle` sets the tiles and buttons to `GONE` and the panel to `VISIBLE`. The card is anchored at the bottom and wraps its content, and only the panel's content fades. |
| 2 | Every pick rebuilds all four tiles. | `refreshChoose` calls `tileRows.removeAllViews()`. The press-scale animation of the tapped tile is cut off, and the ring and check appear with no transition. |
| 3 | The picked suggested tile can change height. | Its "Suggested" chip (11 sp text with padding) is swapped for a 20 dp check. At font scale 1.3 and above the chip is taller than the check. |
| 4 | The first pick reflows the header. | The top-right balance is `INVISIBLE` with empty text before a pick, then gains a label of up to 140 dp, so the payee column narrows. |
| 5 | No width limit. | The card is `MATCH_PARENT` with 12 dp margins. On an unfolded phone or tablet it spans the window and each tile is over 400 dp wide. |
| 6 | No height limit. | There is no scroll container. In landscape (about 360 dp tall) or with the All wallets search keyboard up, the header is cut off at the top. |
| 7 | No exit motion. | `finish()` under `Theme.Translucent` removes the card at once; the entry slides up over 360 ms. |
| 8 | The 40 sp amount does not shrink. | At font scale 1.3 a long amount such as ₹12,34,567.50 does not fit a 360 dp phone. |

### Rules for the revamp

1. One height for the card's whole life. The pick, All wallets and added states share one cell. On Android: one `FrameLayout` holds the tiles, the list and the panel, with unused ones `INVISIBLE`, never `GONE`. The buttons and the Undo row share a second cell. The list is sized to the cell and never sets its height. A card that opens on "added" (merchant memory) is the same height, so Undo does not move it.
2. Picking changes views in place, it never rebuilds them. The ring and check fade over 120 ms. The check slot is reserved on every tile; only the suggested tile also holds the "Suggested" chip, in the same slot.
3. The picked wallet's balance is the one-line status above the tiles ("Food: ₹640 left. ₹400 after this.", danger ink when it goes below zero; "Other has no limit. ₹340 spent so far."). It ellipsizes, never wraps. The header's right side is a 44 dp close circle.
4. Width: `min(window − 24 dp, 440 dp)`, centred at the bottom. Tiles stay 2 x 2.
5. Height: at most the window minus the system bars, the cutout and the keyboard, minus 24 dp. When the card would be taller, only the middle (tiles, list or panel) scrolls; the header and buttons stay. Below 480 dp of window height the amount moves into the header row at 24 sp and the chip text joins the source line.
6. The amount and the panel's count shrink to fit one line, down to 70%.
7. Motion. Enter: card rises 360 ms, scrim fades 240 ms. Exit (Not a spend, close, tap outside, Back, end of hold): card drops and scrim fades over 240 ms. Phase change: outgoing fades over 120 ms, incoming fades in and rises 8 dp over 240 ms after 60 ms. Count 600 ms ease-out, bar 360 ms, one glint, hold line 2.5 s. Remove animations: Android sets every animator's duration to zero, so changes are instant and the count jumps. The prototype's Reduce motion shows a 160 ms crossfade instead.
8. Font scale 1.5 on a window under 360 dp: tiles stack in one column and the middle scrolls (rule 5).

SPEC.md section 5 still describes the old header balance and has no close button or size limits. Update it with the implementation.

## Onboarding redesign (2026-12-15)

The 9-step onboarding (SPEC.md F1 as of this date) is replaced by 3 screens. The audit and the decisions behind it are in `.scratch/onboarding-revamp/audit.md`.

| Before | Now |
|--------|-----|
| Your UPI apps step | A row on Your wallets with the apps found on the phone; "Change" opens the picker sheet |
| How it works explainer | Removed. Each source row says what it does in one line |
| Notification access for UPI app notifications, and the per-app notification check | Removed. UPI apps do not notify the debits bapp needs |
| Bank SMS step, Connect Gmail step | Rows on Track payments |
| Faster email detection card with its toggle | The "Instant email alerts" row, shown once Gmail connects. No toggle |
| "Add Gmail account" | Settings > Payment detection only |
| Settings: Read bank SMS toggle, per-app UPI rows, Faster email toggle, three problem sections | Payment detection uses the same source rows as onboarding. SMS is a toggle there once allowed. Problems share one "Needs attention" card that shows only when something is wrong. Notification samples sit in a collapsed Testing card |
| Wallet card step | A row in the Home setup card |
| You're set summary | The Home setup card, which lists only what is still off |

Rules:

1. Every reason sits behind "Why?" and opens one level only. The row's one line says what the source does.
2. Continue always works. Skipped items show on the Home setup card, and in Settings.
3. bapp ships on Play (SPEC.md D15), so Allow on the SMS row opens a disclosure sheet with "Agree and allow" and "Not now" before the system dialog. This sheet is not drawn yet; "Why?" holds only the short reason.

SPEC.md F1, the routes table, the Settings table and the Payment detection screen describe this flow. `src/services/onboarding-steps.ts`, the onboarding screens and the e2e tests still run the 9-step flow until the redesign is built. Not drawn yet: the SMS disclosure sheet and the wallet card offer (SPEC.md F1).

## Subscriptions (2026-12-15)

The design for the subscriptions feature in `.scratch/subscriptions/spec.md` (SPEC.md D19 to D23, phase P6). Open the prototype and pick a key from the "Subscriptions" group in the rail. The screens canvas shows the same keys as flow 08.

### Navigation

The nav's Settings slot becomes Subs (aria label "Subscriptions"): Home, Review, Scan, Activity, Subs. Settings already had a circle in the Home header, so it loses nothing. In the build Settings becomes a pushed screen with a back circle. The prototype still opens it as a tab with no nav item lit.

### Direction

The second pass drops the Wallets layout for these screens. The first pass reused the ink summary card, a List / Calendar segment and grouped white rows, and the same facts showed up two or three times on one screen. The rules now:

- Each fact appears once per screen. A trial's price is in the hero line, its end date is on the reminder track, and there are no Cycle or Price rows.
- The screen leads with one countdown number (80 to 96 px, SemiBold, -4 to -5 tracking, tabular figures) and one decision.
- Amber (`warn` mixed into `card`) means "a trial needs an answer". A paid plan uses its own accent the same way. Red is only for Price up and Delete.
- Time is shown as a runway, a dial and stacked columns, not a list or a month grid.

### Screen keys

| Key | Screen | Components |
|-----|--------|-----------|
| `subs` | Subscriptions tab, Runway lens | Left-aligned 28 px title with "₹650 a month across 5 plans" under it, 48 plus circle. Up next card. Lens switch. Runway: a month marker ("December"), then one stop per subscription at its next charge (date column, accent node on the rail, stop pill with initials, name, tag, "In 6 days", amount and period). Gaps between stops scale with the days between them (3 px a day, 8 to 24 px); a gap over 14 days becomes a "37 days later" break. Stopped section under the rail |
| `subs-bar` | Spend lens, month picked | Up next shrinks to the compact row. Card: "January 2027, expected", the total at 44 px, 15 stacked columns, then the picked month's services with swatches and amounts. A Paid or Due label shows only in a month that has both |
| `subs-cal` | Month lens, month dial | Card with chevron circles and "December 2026". A 300 px dial: a ring with one dot a day, 44 px beads on charge days, week labels (1, 8, 15, 22, 29) where no bead is near, "Today" and a 12 px ink dot in November. The middle shows the month total and "4 charges due" (November: "₹348 paid, ₹119 due"). Key: Due, Paid, Trial ends |
| `subs-cal-day` | Month dial, day picked | Picked bead at 1.14 scale with an ink ring. The middle turns `alt` and shows "Mon 14 Dec", "₹299", "JioHotstar, due" with a chevron; tapping it opens the subscription |
| `subs-empty` | Empty | A dashed rail with a Today dot and three ghost stops fading out, "Nothing on the runway", one line naming both ways in, "Add subscription" pill with a plus |
| `subs-missed` | Missed reminder | A strip at the top of the Up next card: bell, "Missed the 9:00 am reminder. Your phone was off." Keep it or I cancelled it clears it |
| `subs-add` | Add sheet | "What do you pay for?", search pill, a three-column grid of 112 px service tiles (accent gradient, 40 px initials square, name), and a dashed "Something else" tile |
| `subs-form` | Subscription form | Initials square, name and source. Price panel: label ("Price after trial" while Free trial is on), the price at 52 px, cycle chips wrapped and centred under it. Free trial toggle and "Trial ends" row. Pays with chips. Rows for AutoPay app, wallet and reminders. "Save and remind me" pill |
| `subs-found` | New AutoPay found | The form with a success-tint panel ("GPay reported a ₹2 AutoPay on 25 Nov..."), the price label "Price after trial, from the AutoPay", "Guessed" tag on the end date with a warning line, "Not a subscription" link |
| `subs-calendar` | Add to calendar? | A preview of the calendar event as it will sync (date block, accent event bar "Spotify trial ends, ₹119", reminder line), title, the sync warning, radio list, "Add to calendar" pill, "Not now" |
| `subs-detail` | Detail, trial | Back and edit circles. Hero in amber: initials, name, "2 days" at 96 px, "of free trial left. Then ₹119 a month." Reminder track: three stops (done with a check, the next one with a bell when it rings as an alarm, the charge with a wallet icon), filled up to today, then "No answer? bapp asks daily at 9:00 am." 2 × 2 tiles: Pays with, Wallet, Remind me (toggle), Calendar. Charges card with a "so far" total. Delete link. Bottom dock: "Keep it" (card) and "I cancelled it" (ink, 1.4 × wider) over a canvas fade |
| `subs-detail-paid` | Detail, price up | Hero in the plan's accent with a Price up tag, "6 days", "until the ₹199 monthly charge." The 2 Nov charge carries a "+₹50" danger chip |
| `subs-detail-cancelled` | Detail, cancelled, AutoPay open | Card-colour hero, "Stopped" at 48 px in muted ink, "On 12 Nov. No more reminders." Warning card "AutoPay still open in Paytm" with "Open Paytm" (ink) and "I revoked it". Two tiles, Charges, "Restart subscription". No dock |
| `subs-cancel` | I cancelled it sheet | "Stop Spotify in two steps", a two-part progress bar with "0 of 2", two step cards (40 px number circle, title, why; step 2 has an "Open GPay" pill). A done step turns green with a check. The note under them names what an open step leaves behind. "Done" pill |
| `subs-notif` | Reminder notification | Android-style card under the status bar: app line, "Spotify trial ends in 3 days", "Then ₹119 a month through AutoPay in GPay. Keep it?", a 44 px amber initial on the right, three pill actions (I cancelled it in ink) |
| `subs-alarm` | Final reminder alarm | Fixed dark surface with an amber radial glow. "bapp final reminder · 8:00 pm", a 92 px amber initial inside two rings (the outer one pulses), "Tomorrow" at 40 px, "Spotify's free trial ends", the price line. "I cancelled it" amber pill, then "Keep it" and "Open GPay" outline pills side by side |
| `home-remind-warn` | Home, reminders may not fire | Unchanged: card under the greeting with a warning icon, title, "Alarms & reminders is off. Tap to fix." and a chevron |
| `settings-subs` | Settings, alarms off | Unchanged: Subscriptions group above Payments |

On the tab, the same warning shows as a strip under the header: "Alarms are off, so evening reminders can't ring." with a "Fix" pill.

### New components

| Component | Variants and states |
|-----------|---------------------|
| Up next card | 32 radius. Full on the Runway lens: initials, name, optional Price up tag, weekday date, 84 px countdown with its unit, one line, "Keep it" and "I cancelled it". Compact on Month and Spend: 72 high, 34 px countdown, "Spotify trial", "₹119 a month from 28 Nov", chevron circle. Tapping the card opens the detail; the buttons do not. It shows the soonest live subscription not yet kept, so after Keep it the next one moves up |
| Lens switch | Card pill, 4 padding, three 40 high tabs with icons (`wi-runway`, `wi-clock`, `wi-chart`). Selected tab is ink. `role="tablist"` |
| Runway | 44 date column (day at 20 px, weekday), 36 node column, stop pill (64 min height, 22 radius). 2 px `dash` rail. Node is the plan's accent, amber for a trial, with a 4 px canvas ring. Month markers in 11 px caps, 1.4 tracking |
| Stopped stop | Dashed 1.5 px outline, muted initials, warning line with an icon while the AutoPay is open |
| Month dial | 300 px square, ring radius 124. Beads: due (accent fill, dark initials), paid (card fill, 2 px accent outline, muted initials), trial end (amber fill, amber halo). Picked: ink ring, 1.14 scale. Middle: 168 px disc |
| Stacked spend columns | 15 columns, 4 gap, up to 118 px. One segment per service in its accent, 4 radius, 2 gap, smallest on top. Paid is solid; expected is 135° stripes with a 1.5 px accent edge, so the state does not rely on colour. Unpicked columns at 55% |
| Countdown hero | Detail hero, accent or amber gradient from 50% to 16% on `card`. 96 px number. Cancelled: card colour and "Stopped" |
| Reminder track | 22 px stops on a 2 px line, filled in `text` up to today. Past: text fill with a check. Next: card fill with a clock or bell. Charge: text fill with a wallet. Labels align left, centre and right |
| Fact tile | 2 × 2 grid, 100 high, 24 radius: icon (and a toggle for Remind me), label, value |
| Decision dock | Absolute at the bottom of the detail, canvas fade behind, 56 high pills |
| Step card | 76 high, 24 radius, `alt`; done: 16% `ok` with a green check circle. Two-part progress bar above |
| Service tile | 112 high, 24 radius, accent gradient on `sheet`, 40 px initials square with 14 radius |
| Calendar event preview | Date block and an accent bar with a 4 px left edge, as a phone calendar shows it |
| Icons | `wi-runway`, `wi-chart`, `wi-search` (Lucide paths) |

### Motion and haptics

- Tab and lens changes crossfade (240 ms). Runway stops rise with a 40 ms stagger.
- Picking a spend column or a dial bead: selection tick, 120 ms. A bead grows on the snappy spring (280 ms).
- Detail pushes from the right (360 ms); the dock rises in (360 ms). Sheets spring up (soft).
- Keep it: success haptic, the dock leaves and the hero shows "Kept for this charge". On the tab the next plan takes the Up next card.
- I cancelled it, then Done: heavy impact, the countdown crossfades to "Stopped". A ticked step: selection tick and a snappy check.
- I revoked it: success haptic, the warning card collapses (240 ms).
- The alarm's outer ring pulses on the same 1.2 s loop as the Opening overlay.

### Not drawn yet

- The reminder edit sheet (days and times per subscription) and the Default reminders and Ring as alarm screens in Settings.
- The edit form for an existing subscription (the pencil circle only logs).
- The To review card for a subscription find and for "Is this your Netflix charge?".
- The price change and "cancelled but still charging" notifications. They follow `subs-notif` with different text.
- The prototype's amounts, dates and services are placeholders. The quick-add list in the build also shows each service's usual price.

