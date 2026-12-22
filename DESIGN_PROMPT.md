# Prompt for Claude Design

Paste everything below the line into Claude Design. Attach the three inspiration images with it.

---

Design a mobile app called **Wallets** (working name). Phone frame 390 × 844. Deliver a design system, every screen listed below in light and dark mode, and a clickable prototype of the payment flow.

## Read this first: what to take from the references

The attached images are from the Dribbble shot "Personal Financial Wallet App UI" (https://dribbble.com/shots/25974406-Personal-Financial-Wallet-App-UI). Use them for **visual language only**: colour, type, radius, spacing, surfaces, icon style, the notch motif, the floating nav, the pill controls.

Do **not** copy their screens, features or data. No bank cards, card numbers, expiry dates, Send / Request / TopUp, transfers to people, avatars of contacts, income vs expense charts, or analytics. Our app has its own logic, components and screens, defined below. Every screen must look like it belongs in that shot, while doing our job.

## What the app does

Wallets is a personal budget app for India. You split your monthly UPI spending into category wallets, for example Food ₹1,000 and Entertainment ₹500 a month. Each wallet is topped up on the 1st of every month. Unused money expires or carries over, set per wallet.

To pay a shop:
1. Scan its UPI QR in Wallets.
2. Wallets picks the wallet, you type the amount, and you see what's left.
3. Tap "Pay ₹200 with GPay". Wallets holds the amount and opens GPay, where you scan the same QR and enter your PIN.
4. Wallets reads the bank's debit SMS and marks the payment as paid by itself. It never asks "Did you pay?". With no SMS after 30 minutes, the spend counts anyway and is tagged "Not verified".

The app holds no real money. It only tracks budget numbers. Say this once in onboarding and once in settings.

The design goal: open the app and know in one second how much is left in each wallet this month. Paying takes three taps.

## Design language (match the references precisely)

### Character

Calm, soft, premium, mostly monochrome. Light grey canvas, white cards, near-black "ink" for the few things that matter, and two or three soft accents used sparingly. Big confident numbers in a geometric sans. Everything is rounded: cards, pills, circles. Depth comes from layering grey, white and ink, not from shadows.

### Typeface

**Poppins** for everything. It includes the ₹ sign and Devanagari, which suits an Indian app.

| Role | Size / line height | Weight | Tracking | Example |
|------|-------------------|--------|----------|---------|
| Display (balances) | 40 / 44 | Medium 500 | -0.8 | ₹2,910 |
| Greeting | 30 / 36 | SemiBold 600 | -0.5 | Hello Aarav! |
| Screen title | 20 / 26 | Medium 500 | -0.2 | Food |
| Card title | 17 / 22 | Medium 500 | 0 | Recent |
| Amount in rows and tiles | 17 / 22 | Medium 500 | 0 | ₹200 |
| Body | 15 / 22 | Regular 400 | 0 | Sharma Tea Stall |
| Label and meta | 13 / 18 | Regular 400, muted | 0 | 10:24 am, 26 Nov |
| Micro (chips, tags) | 11 / 14 | Medium 500 | 0.2 | 12 spends |

Balances use Medium, not Bold, as in the references. Bold only for the greeting. Sentence case everywhere. Amounts in Indian grouping (₹1,00,000). Hide paise when zero (₹200, not ₹200.00).

### Colour: light mode

| Token | Hex | Use |
|-------|-----|-----|
| `canvas` | #F0F0F0 | Screen background |
| `card` | #FFFFFF | Cards, sheets, circular header buttons |
| `cardAlt` | #F4F4F5 | Inputs, chips, icon circles on white cards, inactive segment |
| `ink` | #1B1B1D | Primary pill buttons, active segment, floating nav, the summary card |
| `onInk` | #FFFFFF | Text on ink |
| `text` | #1B1B1D | Primary text |
| `textMuted` | #8C8C92 | Labels, meta, axis text |
| `hairline` | #E6E6E8 | Dividers, progress track |
| `success` | #3BAA8B | Verified, credits |
| `warning` | #F2A93B | Pending, Not verified, under 20% left |
| `danger` | #E5604D | Negative balance, overspend, destructive |

### Colour: dark mode (derive in the same spirit)

| Token | Hex | Note |
|-------|-----|------|
| `canvas` | #0F0F11 | |
| `card` | #1A1A1E | |
| `cardAlt` | #25252B | |
| `ink` | #F2F2F3 | Ink inverts: primary pills, active segment and the nav become off-white with dark text |
| `onInk` | #111113 | |
| `text` | #F2F2F3 | |
| `textMuted` | #8A8A92 | |
| `hairline` | #2C2C33 | |
| Summary card | #1F1F24 with a 1px #2C2C33 hairline | Stays dark so the ring colours glow. Not inverted. |

Accents get about 8% more lightness in dark mode for contrast.

### Wallet accents (8, each wallet picks one)

| Key | Light | Dark | Text on it |
|-----|-------|------|-----------|
| lavender | #8B7CF6 | #9D90FF | white |
| apricot | #FFC97A | #FFD394 | ink |
| teal | #3BAA8B | #4CC29F | white |
| lime | #D7EE7A | #DDF28E | ink |
| coral | #FF8F7A | #FFA08D | ink |
| sky | #7CC4F6 | #8FCFFA | ink |
| rose | #F59AC0 | #F8ACCB | ink |
| sand | #CDBA9A | #D6C6AA | ink |

An accent shows only on that wallet's tile, ring segment, progress fill and detail hero. Never on general buttons.

### Shape and spacing

- 4 pt grid. Screen gutter 20. Card padding 20. Gap between cards 12. Gap between sections 24.
- Radius: hero cards 28, cards 24, tiles 20, sheets 32 (top corners), everything interactive is a full pill (999): buttons, segments, chips, inputs, tags, progress bars.
- Circular icon buttons: 48 diameter. White on the grey canvas, `cardAlt` on white cards. Icon 22 px.
- Primary button: ink pill, height 56, label 16 Medium. Secondary: `cardAlt` pill, height 44 ("Change", "Edit" style). Text link: 15 Medium, ink, no underline.
- Segmented control: white pill track, height 52, with an ink pill sliding under the active segment.
- Progress bar: height 8, `hairline` track, accent fill, full pill.

### Signature details (use them; they make it feel like the references)

1. **The notch.** A small concave semicircle, about 28 wide and 10 deep, cut into the top-centre edge of stacked cards. It visually links one card to the card above it, like modules clicked together. Use it on the second and later cards in a vertical stack.
2. **The cut-out corner.** A hero card has its bottom-right corner scooped out so a pill button sits nested in the gap, with the canvas showing around it (like the "Add Card" button in the references). Use it on the wallet detail hero for "Add expense", and on the Home summary card for "Scan & pay".
3. **The peeking layer.** Behind a hero card, a second layer in a lighter tint of the same colour peeks out 12 to 16 px above it, slightly offset. Use it behind the wallet detail hero.
4. **The floating nav.** A dark ink capsule, height 64, floating 16 above the bottom edge with a soft shadow. The active tab is a white pill with icon and label. Inactive tabs are icon-only, in 48 dark grey circles. In dark mode the capsule inverts to off-white.
5. **Header row.** A circular back button on the left, the title centred, a circular action button on the right (kebab or a relevant icon).
6. **Count chips.** Small `cardAlt` pills in the top-right corner of tiles with micro text ("12 spends").

### Elevation

Light mode cards have no drop shadow. Separation comes from white on grey. Only the floating nav, bottom sheets and toasts get a shadow: 0 12 32 at 12% black. Dark mode uses lighter surfaces instead of shadows.

### Icons

Line icons, 1.5 px stroke, rounded caps and joins, 22 px (Lucide or Phosphor Regular style). Always inside a circle: 44 to 48 diameter, `cardAlt` fill. Wallets use an emoji inside the circle instead of a line icon. UPI app logos are the only full-colour icons.

## Components to design

Each with default, pressed, disabled and (where relevant) selected, error and dark variants:

- Primary pill button, secondary pill button, text link, circular icon button
- Segmented control (2 and 3 options)
- Chip (wallet chip shows emoji + name + accent dot), filter chip with chevron
- Toggle, checkbox (the references' small rounded square check)
- Amount input: large Display digits with a ₹ prefix, a blinking caret, a locked state with a small lock icon
- Text input pill (like the references' "Add notes" field, with a trailing icon)
- Summary card (ink, with a segmented ring)
- Wallet tile (2-column grid tile)
- Wallet hero card (accent, with cut-out corner and peeking layer)
- Entry row: icon circle, title, meta line "10:24 am, 26 Nov", amount on the right, optional tag under the amount
- Tags: Pending (warning), Not verified (warning outline), Verified (success), Cancelled (muted, amount struck through), Overspend (danger)
- Pending banner: slim `card` pill with a small spinner, "Waiting for bank SMS. ₹200 to Sharma Tea Stall.", and a "Cancel" secondary pill
- Merchant card: initials in a circle, name, UPI ID, "Change wallet" secondary pill (modelled on the references' "Transfer to" card)
- Bottom sheet with grab handle, toast (top, pill-shaped, ink), empty state, error state
- Floating nav with a badge on "Review"
- UPI app picker row (logo circles)

## Screens

Use this sample data everywhere:

- Food 🍜, lavender, ₹1,000 a month, ₹640 left, 9 spends
- Entertainment 🎬, apricot, ₹500, ₹120 left (under 20%, warning), 4 spends
- Groceries 🛒, teal, ₹3,000, ₹2,150 left, 12 spends
- Travel 🚕, sky, ₹800, minus ₹60 (overspent, danger), 15 spends
- Other 📦, sand, no monthly limit, ₹340 spent
- Merchants: Sharma Tea Stall, PVR Cinemas, Fresh Mart, Rapido

### 1. Onboarding (4 steps, a slim progress bar at the top)

1. **Welcome.** Big greeting-style headline "Spend with a plan.", one line "Split your UPI spends into wallets. We never hold your money.", ink pill "Get started".
2. **Your wallets.** Food and Entertainment pre-filled as tiles. Tap a tile to edit in a sheet: name, emoji, accent swatches, monthly amount, category tag chips, "Unused money" segmented (Expire / Carry over). "Other" is shown, locked. A dashed "Add wallet" tile.
3. **Your UPI apps.** Logo rows for GPay, PhonePe, Paytm, CRED, BHIM with checkboxes and drag handles. "First is your default" note.
4. **Permissions.** Two cards, each with an icon circle, a title, a one-line reason and an Allow pill: Camera ("To scan shop QR codes") and SMS ("We read only bank debit SMS to mark payments as paid. Nothing leaves your phone."). "Not now" text link under each.

### 2. Home

- Header: greeting "Hello Aarav!" with muted line "₹2,910 left this month". Circular settings button on the right.
- **Summary card** (ink): label "November", Display "₹2,910" with muted "left of ₹5,300". A segmented ring on the left, one segment per wallet in its accent, the gaps between segments round. A legend on the right: each wallet's emoji, name and amount left. Bottom-right cut-out holds a white pill "Scan & pay" with a scan icon.
- Pending banner (show one variant with it, one without).
- **Wallets**: a 2-column grid of wallet tiles. Each tile: emoji in a circle top-left, count chip top-right, name in muted label, amount left in the 17 Medium style, a thin accent progress bar at the bottom. The Travel tile shows minus ₹60 in danger with an "Overspent" tag. Second row of tiles uses the notch under the first.
- **Recent**: a white card with "Recent" title and "View all" link, 4 entry rows.
- Floating nav: Home (active), Review (badge "2"), Settings.

### 3. Scan (full-screen sheet over a dark camera view)

Rounded viewfinder with four soft corner brackets. Top: close circle button, torch circle button. Bottom: a white card with a "Paste or type a UPI link" text field and a round submit button, then a full-width "Pick from gallery" pill. States to design: searching (corners breathing), detected (corners locked on the QR), "This isn't a UPI QR" (toast), camera not allowed (card with "Allow camera" pill).

### 4. Pay

- Header: back circle, "Sharma Tea Stall" with the UPI ID "sharmatea@ybl" under it.
- Amount: "₹200" centred at 56 with a caret, and a small "Add a note" link under it.
- "Pay from Food" with "Suggested for this shop" on the right. Under it a 2-column grid of up to 6 wallet tiles: emoji circle, name, "₹440 left after". The selected tile has a 2 ink ring and a check badge.
- Ink pill "Pay ₹200 with GPay" with the GPay logo and a small chevron to switch app.
- In-app keypad at the bottom.
- Variants: locked amount (the QR fixed ₹350) with a lock circle, "Amount set by the shop" and no keypad; Paytm selected, with a note above the pill that you scan the QR again there.

### 5. Not enough balance (bottom sheet)

Warning icon circle, title "Not enough in Food", line "You're ₹160 short. Paying anyway takes Food to minus ₹160.", ink pill "Pay anyway", text link "Pick another wallet".

### 6. Opening Paytm (brief overlay, about 1 second)

Centered Paytm logo in a white circle, line "Scan the QR again in Paytm and pay ₹200". Paytm and PhonePe only; other apps open at once.

### 7. Payment confirmed by SMS

Home, with the pending banner collapsing, the Food tile's amount counting from ₹640 to ₹440, and an ink toast at the top: success check, "₹200 paid from Food. ₹440 left."

### 8. Review (tab)

Header "Review". Intro line "Bank debits we couldn't match to a payment." Cards for each unmatched debit: amount, payee, time, and two pills "Assign to wallet" (ink) and "Ignore" (secondary). The assign action opens a sheet with wallet tiles to pick. Empty state: a soft illustration-free icon circle with a check, "Nothing to review".

### 9. Wallet detail (Food)

- Header: back circle, title "Food", edit circle.
- **Hero card** in lavender with the peeking lighter layer behind it. Label "Left this month", Display "₹640", muted "₹360 of ₹1,000 spent", accent-on-accent progress bar (white fill on a 30% white track), small "Resets 1 Dec" meta. Bottom-right cut-out holds an ink pill "+ Add expense".
- Pending banner if a Food payment is pending.
- Segmented control: All / Money in / Money out (ink pill on "All").
- Filter chips row: "This month" (with chevron, opens a sheet: This month, Last month, Last 3 months, Custom), summary text "In ₹1,000. Out ₹360."
- Entries card grouped by day ("Today", "Yesterday", "24 Nov"), showing: monthly credit (+₹1,000, success), an SMS-verified debit, a Not verified debit, a pending debit, a cancelled debit (struck through), an overspend.
- States: empty filter "No entries in this range", and the custom date range sheet (calendar with a range selected in ink pills).

### 10. Entry detail (sheet)

Large amount, merchant name and UPI ID, wallet chip, time, status tag, "Verified by bank SMS" or "Not verified", UPI reference number in muted mono-like spacing. Actions by state: pending shows "Cancel payment"; confirmed shows "Move to another wallet" and "Mark as refunded".

### 11. Add expense (sheet)

Display amount input, wallet chips, notes pill, date row ("Today" with chevron), ink pill "Add expense".

### 12. Edit wallet

Form card: emoji circle (tap to change), name input, accent swatch row (8 circles, selected one ringed), monthly amount, category tag chips, "Unused money" segmented, note "New amount applies from 1 Dec". Danger text link "Archive wallet" at the bottom.

### 13. Settings

Grouped white cards with rows (icon circle, label, value or chevron):
- Appearance: Theme (segmented System / Light / Dark), Haptics (toggle)
- Wallets: Manage wallets, Archived
- Payments: UPI apps (logo stack preview), Read bank SMS (toggle with "Allowed" or "Not allowed" status), Auto-confirm after ("30 min", read-only)
- Cycle: Credit day ("1st of every month", read-only)
- Data: Export, Reset app (danger)
- About: version, and the line "Wallets never holds your money."

## Motion (prototype it and annotate each)

Soft and smooth, like a native iOS app.

- Tokens: micro 120 ms, standard 240 ms, emphasis 360 ms, easing cubic-bezier(0.2, 0, 0, 1). Springs: soft (damping 18, stiffness 180) for sheets and cards, snappy (damping 22, stiffness 320) for presses and the segment pill.
- Screen push: slide from the right while the previous screen shifts back slightly. Edge swipe back.
- Scan and Add expense slide up as sheets; swipe down to close.
- Sheets spring up over a fading, blurred scrim.
- Every card, tile and pill shrinks to 97% while pressed and springs back.
- The segmented control's ink pill slides between options with the snappy spring.
- Balances count to new values (standard). Progress bars and ring segments ease to new lengths (emphasis).
- List rows fade in and rise 8 px, staggered 30 ms, at most 8.
- Filter changes crossfade the list.
- Scan corners breathe while searching and snap to the QR on detection.
- SMS confirmation: banner collapses, amount counts down, toast drops in from the top and leaves after 2.5 s.
- Theme change crossfades.
- Reduce motion: all of it becomes short crossfades.

## Haptics (annotate where each fires)

- Selection tick: chips, toggles, segments, filters, tabs, keypad keys.
- Light impact: primary pills, "Scan & pay", "Pay with GPay", sheet opening.
- Medium impact: QR detected, long-press to reorder.
- Success: payment confirmed by SMS, wallet created, onboarding finished.
- Warning: not-enough sheet, "Pay anyway".
- Error: invalid QR, save failed.
- Heavy impact: reset app, archive wallet.

## Prototype

Clickable flow: Home, tap "Scan & pay", Scan (detected), Pay, optional Not enough branch, Opening GPay, back to Home with the pending banner, then the SMS toast and updated balances. Also make the wallet detail segments and date filter clickable, and the light/dark theme switch in Settings.

## Out of scope

Charts and analytics, home-screen widgets, login or sign-up, bank linking, profile photos, notifications.
