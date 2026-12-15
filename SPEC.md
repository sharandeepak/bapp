# Wallets MVP spec

A personal budget app that splits your UPI spending into category wallets (for example Food ₹1,000 and Entertainment ₹500 a month). You scan a merchant QR in this app first. The app picks the wallet, holds the amount, and opens your UPI app. When the bank's debit SMS arrives, the app marks the payment as paid on its own.

The app holds no real money. It is a ledger of budget numbers. Your money stays in your bank.

Status: ready to build. Visual design comes later from your inspiration; this spec fixes flow, data, screens, settings, theming, motion, haptics and permissions.

## 1. Decisions

### Settled

| # | Decision |
|---|----------|
| D1 | Build with Expo (React Native, TypeScript). Android first. iOS later. |
| D2 | No Android Studio. Develop in Cursor and preview with `npx expo start --web` in a browser. Real-phone builds come from Expo's cloud build (EAS). |
| D3 | No device testing of UPI hand-off for now. |
| D4 | No "pay with prefilled amount" link to UPI apps. NPCI blocks this for personal UPI IDs and small unverified shops. |
| D5 | Primary hand-off: open your UPI app and scan the shop's QR there. Secondary: share the QR image. See section 4. |
| D6 | No "Did you pay?" question. A matching bank SMS confirms the payment. With no match after 30 minutes, the payment is confirmed anyway and tagged "Not verified". See section 5. |
| D7 | SMS reading is in phase 1. |
| D8 | Local SQL database: `expo-sqlite` with Drizzle ORM. Schema is designed to move to Supabase (Postgres) later. See section 3. |
| D9 | Monthly allowances only. Quarterly and half-yearly periods come later; the data model allows them. |
| D10 | Widgets and analytics are out of the MVP. |
| D11 | The app should feel like a polished iOS app: soft spring transitions, small animations, haptics on key actions. See section 9. |
| D12 | Wallet detail lists that wallet's entries, filterable by money in or out and by date range. |
| D13 | UPI app notifications are a payment signal beside bank SMS. A native listener reads only the UPI apps picked in Settings, parses on the phone and keeps the parsed fields. |
| D14 | One payment makes one entry. A notification, an SMS and a bank email for the same payment pair one to one (section 5, duplicate rule), and the wallet card opens once. |
| D15 | Published on Google Play for about 10,000 users (ADR 0001). |
| D16 | Bank email is an optional third payment signal. The phone searches up to two connected Gmail mailboxes for supported banks' alert emails with the read-only scope. No server, no Pub/Sub, no Gmail labels or filters. Email text never leaves the phone. See section 5, bank email. |
| D17 | A tracked account (bank plus last four digits) decides which debits count, for every source that carries an account number. |
| D18 | The wallet card opens only for a fresh outside payment: signal time within 10 minutes of now. Older debits go to merchant memory, brand, or To review. |

### Assumed defaults (you did not answer these; change any before we build)

| # | Default |
|---|---------|
| A1 | Superseded by D15: published on Google Play. |
| A2 | Virtual ledger. A "hold" is a pending debit, not money moved. |
| A3 | No login, no backend in the MVP. JSON export in settings. |
| A4 | Any number of wallets, editable. One fixed "Other" wallet with no monthly amount catches uncategorised spends. |
| A5 | Wallet is suggested from the QR's merchant category code only when the code is known. You can change it. The app remembers your pick per merchant UPI ID. |
| A6 | Not enough balance shows a warning with "Pay anyway". Paying anyway records an overspend and the balance goes negative. A wallet with no monthly amount ("Other") has no limit: no warning and never an overspend. |
| A7 | Every wallet is credited on the 1st of each month. The first month gets the full amount at the end of onboarding. |
| A8 | Each wallet has its own "Unused money" setting: expire (default) or carry over. |
| A9 | A negative balance always carries into next month, in both modes. |
| A10 | Manual "Add expense" on each wallet for cash, card, or payments the SMS reader missed. |
| A11 | Bank debit SMS that match no payment show in a "To review" list, where you assign them to a wallet or ignore them. |
| A12 | Changing a wallet's monthly amount takes effect from the next month's credit. |

## 2. Domain model

All amounts are integers in paise (₹1 = 100). Display uses Indian grouping (`₹1,00,000`). Stored times are ISO 8601 in UTC. Periods use the device's local time zone.

```ts
type Paise = number; // integer

type Wallet = {
  id: string;                  // UUID
  name: string;
  icon: string;                // emoji for now
  colorKey: WalletColorKey;
  categoryTag: CategoryTag | null;
  monthlyAmount: Paise;        // 0 for "Other"
  unusedMoney: 'expire' | 'carry';
  period: 'monthly';           // later: 'quarterly' | 'half_yearly'
  isSystem: boolean;           // true only for "Other"
  sortOrder: number;
  archivedAt: string | null;
};

type CategoryTag = 'food' | 'groceries' | 'entertainment' | 'travel' | 'shopping';

type EntryKind = 'credit' | 'expire' | 'debit' | 'adjust';
type EntryStatus = 'pending' | 'confirmed' | 'cancelled';
type Verification = 'sms' | 'email' | 'notification' | 'auto' | 'manual';
// sms: matched a bank SMS. email: matched a bank email. notification: matched a UPI app notification.
// auto: no signal within 30 min, confirmed anyway. manual: added or marked paid by hand.
// Strength, weakest first: auto, manual, notification, then email and sms (equal: both come from the bank). A later signal only raises it.
type SignalSource = 'sms' | 'notification' | 'email';

type TrackedAccount = {
  bankId: string;              // supported bank id, e.g. "hdfc"
  last4: string;               // account's last four digits
  state: 'tracked' | 'ignored' | 'undecided';
  firstSeenAt: string;
};

type Entry = {
  id: string;
  walletId: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: Paise;               // positive, except 'adjust' which is signed
  periodKey: string;           // "2026-12"
  occurredAt: string;          // when the spend happened (manual entries can be earlier)
  resolvedAt: string | null;
  source: 'cycle' | 'qr' | 'manual' | 'sms' | 'notification' | 'email';
  verification: Verification | null;
  merchantUpiId: string | null;
  merchantName: string | null;
  merchantMcc: string | null;
  upiRef: string | null;       // from the bank SMS
  smsId: string | null;        // signal id: an Android SMS id, "n-<app>-<unique>" for a notification, "e-<mailbox>-<message>" for a bank email
  note: string | null;
  overspend: boolean;
};
```

### Balance rules

- `available = credits - expires - debits(pending + confirmed) + adjusts`
- Cancelled debits do not count.
- A pending debit already reduces `available`, so two quick payments cannot both use the same money.
- "Spent this month" = pending + confirmed debits in the current period.

### Monthly cycle

A pure function `runCycle(state, now)` runs when the app starts and each time it returns to the foreground. It never runs in a background wake (bank email, section 5).

1. Work out the current `periodKey` from `now`.
2. For each period after `lastCycleKey` up to the current one, in order, for each active wallet:
   1. If `unusedMoney` is `expire` and the balance is above zero, add an `expire` entry for that balance.
   2. Add a `credit` of `monthlyAmount`.
3. Save `lastCycleKey`.

It is idempotent. A unique index stops a second credit or expire for the same wallet and period (section 3). Skipped months are caught up in order. A negative balance is never expired.

## 3. Database

### Choice: `expo-sqlite` + Drizzle ORM

- `expo-sqlite` is a real SQLite database on the phone. It runs in Expo Go and in custom builds.
- Drizzle gives typed tables in TypeScript, typed queries, and SQL migration files generated by `drizzle-kit`. The app runs pending migrations at start (`useMigrations`).
- Filters like "debits in Food between 1 and 15 Nov" are one indexed query. A JSON file would need loading everything into memory and rewriting the whole file on each save.

Web preview: `expo-sqlite` on web is in alpha. It needs the `.wasm` asset added to Metro and two response headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`). If that causes trouble during development, the web build swaps in an in-memory repository and data resets on refresh. The phone build is not affected.

### Rules that keep a later Supabase move simple

- Primary keys are UUID strings made on the device. No auto-increment IDs.
- Money is an integer column (paise). Postgres type `bigint`.
- Times are ISO 8601 UTC strings. Postgres type `timestamptz`.
- Enums are text columns with a `CHECK`. No SQLite-only types.
- Every table has `created_at`, `updated_at` and `deleted_at` (soft delete). A later sync pushes rows where `updated_at` is newer than the last sync.
- Screens and domain code never import Drizzle. They call repository interfaces. Moving to Supabase means a new repository implementation and adding `user_id` with row-level security on the server.

### Tables

```
wallets
  id              text pk
  name            text not null
  icon            text not null
  color_key       text not null
  category_tag    text null        check in (food, groceries, entertainment, travel, shopping)
  monthly_amount  integer not null check >= 0
  unused_money    text not null    check in (expire, carry)
  period          text not null    default 'monthly'
  is_system       integer not null default 0
  sort_order      integer not null
  archived_at     text null
  created_at, updated_at, deleted_at

entries
  id               text pk
  wallet_id        text not null fk -> wallets.id
  kind             text not null   check in (credit, expire, debit, adjust)
  status           text not null   check in (pending, confirmed, cancelled)
  amount           integer not null
  period_key       text not null
  occurred_at      text not null
  resolved_at      text null
  source           text not null   check in (cycle, qr, manual, sms, notification, email)
  verification     text null       check in (sms, email, notification, auto, manual)
  merchant_upi_id  text null
  merchant_name    text null
  merchant_mcc     text null
  upi_ref          text null
  sms_id           text null
  note             text null
  overspend        integer not null default 0
  created_at, updated_at, deleted_at

  index (wallet_id, occurred_at desc)       -- wallet detail list and filters
  index (status, created_at)                -- pending holds for SMS matching
  unique (wallet_id, kind, period_key) where kind in ('credit', 'expire')   -- cycle idempotency
  unique (upi_ref) where upi_ref is not null                                -- one SMS, one entry

merchant_memory
  upi_id      text pk
  wallet_id   text not null fk -> wallets.id
  last_name   text not null
  created_at, updated_at, deleted_at

merchant_names                       -- merchant memory for signals with a payee name and no UPI ID
  name_key    text pk              -- payee name, lower case, spaces collapsed
  wallet_id   text not null fk -> wallets.id
  last_name   text not null
  created_at, updated_at, deleted_at

payment_signals                      -- every payment signal: SMS, notification or bank email. Device only.
  id              text pk          -- Android SMS id, "n-<app>-<unique>" for a notification, "e-<mailbox>-<message>" for a bank email
  received_at     text not null
  sender          text not null    -- bank sender ID, or the UPI app's name ("GPay")
  source          text not null    default 'sms'  check in (sms, notification, email)
  app             text null        check in (gpay, phonepe, paytm, cred, bhim)   -- notifications only
  amount          integer not null check > 0
  payee_upi_id    text null
  payee_name      text null
  upi_ref         text null
  status          text not null    check in (matched, unassigned, assigned, ignored, held)   -- held: from an account you have not answered "Track its debits?" for
  entry_id        text null        -- no foreign key, so entries can be rebuilt in a migration; the repository checks the entry is live
  paired_id       text null        -- the other source's signal for the same payment
  bank_id         text null        -- supported bank, when known
  account_last4   text null        -- when the signal names the account
  mailbox_id      text null        -- bank email only
  message_id      text null        -- bank email only: the provider's message id
  created_at, updated_at, deleted_at

  index (status, received_at)
  index (received_at)              -- signals within 10 minutes, for the duplicate rule
  index (upi_ref)                  -- same signal read twice: one lookup by UPI reference
  -- Only parsed fields are stored. The SMS or notification text is never saved.

tracked_accounts                     -- syncs with wallets later
  bank_id        text not null
  account_last4  text not null
  state          text not null    check in (tracked, ignored, undecided)
  first_seen_at  text not null
  created_at, updated_at, deleted_at
  primary key (bank_id, account_last4)

settings
  key         text pk
  value       text not null        -- JSON
  updated_at  text not null
```

Settings keys: `theme` (system, light, dark), `haptics` (bool), `upiApps` (ordered list), `preferredUpiApp`, `onboardedAt`, `lastCycleKey`, `smsEnabled` (bool), `lastSmsScanAt`, `scanCamera` (back, front; default back; device only), `askNewMerchants` (bool, default true; section 5, payments made outside bapp), `notificationsEnabled` (bool, default off; "Read payment notifications"), `upiNotifAnswers` (per UPI app, `on` or `off`: your answer to "Are <app> notifications on now?"), `notificationSamples` (bool, default off), `unreadableEmails` (per bank id: how many alerts could not be read, the newest 100 message keys `<mailbox>/<message>` so an alert read again is not counted twice, and the newest alert's masked sample; default empty; device only). `emailFaster` (bool, default off; "Faster email detection"), `trackedAccountsPicked` (bool), `accountsAsked` (accounts as `bank:last4` bapp already tried to ask "Track its debits?" with a phone notification, so each is asked once; default empty; device only). `lastSmsScanAt` is the one scan cursor for SMS, notifications and queued email signals.

Device-only bank email state, outside the synced tables: connected mailboxes (id, address, state, connected at; in expo-sqlite's key-value store under `bapp.mailboxes`, never a token), fetch state per mailbox (last successful fetch, message ids read in the overlap window), units used this minute and today, back-off until, and unreadable-email counts per bank (the `unreadableEmails` setting). Ticket 15 adds two settings: `emailQueue` (bank email debits a fetch queued for the next scan, each with the time it was queued, kept a day) and `backgroundFetch` (the paced and gap waits a background wake still runs, the Gmail-notification request, the next scheduled fetch time, and the repeat interval Android holds). ADR 0002 adds the background log: the newest 200 lines of what the background wakes did (section 8, Background checks), in Android's SharedPreferences file `bapp_background_log`, outside the database.

Migrations: `0000_init`, `0001_wallets_ledger`, `0002_payment_signals`, `0003_signal_checks`, `0004_notification_entries`, `0005_payment_signals_rename`, `0006_bank_email_columns` (bank id, account last four, mailbox id, message id), `0007_bank_email_checks` (source and verification `email`), `0008_tracked_accounts` (the table, and signal status `held`). Bank email takes two generated migrations because Drizzle's table rebuild for a changed CHECK copies columns the old table does not have yet.

The outside-payment card reads a small copy of wallets, merchant memory, brand words and pending payments that the app writes to Android shared preferences after each change, and leaves its choices there for the next scan. Neither is part of the database.

### Wallet entries query

`listEntries({ walletId, direction, from, to, limit, cursor })`

- `direction`: `all`, `in` (credit and positive adjust), `out` (debit, expire, negative adjust).
- `from`, `to`: dates, inclusive, compared on `occurred_at`.
- Cancelled debits are included and shown struck through.
- Paged by `occurred_at` with a cursor, 50 rows a page.

## 4. Paying a merchant (fewest steps)

### Share vs scan again

| | Scan again in UPI app (primary) | Share QR image (secondary) |
|---|---|---|
| Steps after our Pay button | UPI app opens, tap its scan button, point camera, enter amount, PIN | Pick the UPI app in the share sheet, the app reads the image, enter amount, PIN |
| Works for every QR | Yes. It is the normal way people pay. | Not sure. Depends on each UPI app accepting a shared image as a payment QR. |
| Limits | Normal UPI limits | NPCI caps "Share & Pay" at ₹2,000 for unverified merchants |
| Opens the right app directly | Yes, we launch the chosen app | No. Expo cannot target one app in the share sheet, so you pick it each time. |

Scan again is primary because it always works and needs no app choice in a share sheet. Share is a link under the main button.

### Steps

1. Home: tap Scan.
2. Scan: the camera reads the QR. A switch button at the bottom right, just above the source pills, flips between the back and front camera, and the app remembers the choice (`scanCamera`). The torch shows only for the back camera. Also "Pick from gallery" and a UPI field ("UPI ID or link") with a submit button that takes a pasted `upi://pay` link or a typed UPI ID such as `tea@okaxis` (always shown, including web).
3. Pay screen: wallet chosen, you type the amount (locked if the QR has one), you see what's left.
4. Pick how to hand off. Both make the same pending debit first.
   - Prefilled (the main button, "Pay ₹200 with GPay"). How the amount gets in depends on the app, tested on a phone (`PREFILL_MODE`):
     - CRED, BHIM: a `upi://pay` link, as below.
     - GPay: refuses a link from another app ("You have exceeded the bank limit", whatever the balance), but opens its payment screen from a QR image. The app draws a new QR with `am`, `cu=INR` and `tn` added and sends the PNG straight to GPay, with no share sheet (`modules/upi-share`). A signed QR (`sign=`) goes out unchanged, because adding an amount breaks it; you type the amount in GPay. If GPay refuses the image, it opens as for Scan again.
     - Paytm ("This payment may fail as per UPI risk policy") refuses links and takes no image. PhonePe refuses links and treats an image as a chat message. For both the main button does Scan again.

     For a link app:
     1. creates a pending debit,
     2. fires a light haptic,
     3. shows "Opening GPay with ₹200 filled in" for about 1 second,
     4. opens GPay's payment screen with a UPI link built from the scanned QR: every pair kept as written, `am` set to the amount (a signed, shop-set amount goes out unchanged), `cu=INR` added when missing, and the note as `tn` when the shop set none. It tries the app's own link (`tez://upi/pay?`, `phonepe://pay?`, `paytmmp://pay?`, `credpay://upi/pay?`), then the generic `upi://pay?`, which Android may answer with an app picker. If the app refuses both, it opens the app as for Scan again.
   - Scan again (the main button for Paytm and PhonePe; the "Scan in GPay instead" link for the others). Same steps, but the overlay says "Scan the QR in Paytm and pay ₹200" and Paytm opens on its home screen. For a signed QR sent to GPay without an amount, the overlay says "Opening GPay. Enter ₹200 there."
5. You enter the PIN (Prefilled) or scan and enter the PIN (Scan again), and come back. No question is asked. The SMS matcher marks it paid (section 5).

Some UPI apps limit payments that arrive as links, for example for merchants they have not verified. Scan again always works, so it stays one tap away.

The UPI app name on the button is your preferred app. A small chevron next to it switches app for this payment.

## 5. Payment signals

### When it runs

- When the app opens or returns to the foreground.
- While the app is open and any payment is pending: every 5 seconds for up to 2 minutes, because the SMS often lands a few seconds after you return.
- It reads bank SMS and UPI app notifications received since `lastSmsScanAt` minus 2 minutes (overlap so nothing is missed), and handles them together, oldest first. The first run after onboarding reads from `onboardedAt`.
- SMS are read when "Read bank SMS" is on and `READ_SMS` is granted. Notifications are read when "Read payment notifications" is on and Notification access is granted. Email signals queued by a fetch are read with them (bank email, below).
- The scan reads every source through one signal reader shape, so matching, pairing, the card and To review run once for all sources. A new source is a new reader.
- Tracked accounts apply to every signal that names an account, before any other rule. A tracked account passes. An ignored one is dropped: saved as `ignored`, no card, not in To review, and a notification for the same payment pairs with it and is not counted either. A new or undecided one is held: saved as `held` until you answer "Track its debits?". A signal with no account counts when you track one account at that bank, else it goes to To review: it still confirms a payment you started in bapp and takes your card choice, but memory and brand never place it. Held and dropped signals are set aside before the scan places anything, so a notification for the same payment pairs with them even when it arrived first, and a To review partner moves to the same status. A card choice for a held or dropped signal is used up. Two signals that name different accounts are never the same payment. A signal with no bank (a UPI notification, an unknown SMS header) counts. Until you first pick, every account counts, and each account seen is saved as undecided so the pick can list it.
- "Pick the accounts to track" asks once. Home shows the note while you have not picked and an account was found. The list holds the accounts in the current budget month of bank SMS (when "Read bank SMS" is on) and in each connected mailbox's first sync, all ticked. Ticked accounts are tracked, the rest ignored. An account found after the list was shown stays undecided. Settings > Payment detection lists every account with Track and Ignore. An account found in both mailboxes is listed and tracked once. A mailbox added after the pick asks "Track its debits?" only for accounts not seen before.

### Parsing

`parseBankSms(sender, body, receivedAt)` returns a debit record or `null`.

- The sender must look like a bank sender ID (for example `AX-HDFCBK`, `JD-ICICIT-S`). Personal numbers are skipped.
- The body must say it is a debit ("debited", "sent", "paid", "Dr") and mention UPI.
- It extracts amount (`Rs`, `Rs.`, `INR`, `₹`), payee UPI ID if present, payee name if present, and the UPI reference number (12 digits).
- `parseSmsAccount(sender, body)` gives the tracked-account key: the bank from the sender header (`HDFCBK` is `hdfc`; the header list is in `src/services/banks.ts`) and the account's last four digits from "A/C *1234", "a/c **1234", "AC X1234", "A/c no. XX1234" or "account ending 1234". Fewer than four digits (ICICI's "Acct XX123") names no account. TypeScript only for now: the native card does not check tracked accounts yet.
- Parsing is pure and tested against sample SMS. Send your own bank's debit SMS with the account digits masked, and I'll add them as test cases.

### Reading notifications

- A notification listener in `modules/sms-inbox` keeps notifications only from the packages of the UPI apps picked in Settings. It skips group summaries.
- It parses each one on the phone and queues the amount, payee, reference, app and time. Full text is never stored.
- An update to a queued notification (same key, same amount, no reference conflict, within 10 minutes) is the same signal. Only a version that parses as a successful payment counts.
- The listener records when it connected and the last payment it saw, overall and per app, for Settings.
- Opening bapp asks Android to reconnect the listener after a force stop.
- "Save notification samples" (off by default) keeps the last 20 notifications from the picked apps, digits replaced by `#`, parsed or not, with Share. Turning it off deletes them.

### Parsing notifications

`parseUpiNotification(app, title, body, postedAt)` returns a debit record or `null`.

- The text must have an amount (`₹`, `Rs`, `INR`) and a success word: paid, sent, debited, successful.
- It is rejected for received, request, requested, failed, declined, pending, processing, cashback, reward, offer, reminder, due, refund, credited, reversed or won.
- It extracts the payee name ("to <name>", else the title when it is a plain name), the payee UPI ID and the 12-digit UPI reference when present.
- The Kotlin copy in the listener must match: it runs the same rows as the TypeScript parser, from `modules/sms-inbox/contract/card-rules.json`.

### Matching a pending payment

A debit SMS matches a pending debit when all of these hold:

1. The amount is exactly equal.
2. The SMS arrived between 1 minute before and 30 minutes after the payment was started.
3. If the SMS has a payee UPI ID, it equals the scanned UPI ID (case-insensitive). If the SMS has none, amount and time are enough.
4. The SMS's UPI reference is not already used by another entry.

If several pending payments match one SMS, the oldest pending payment wins. Each SMS confirms at most one payment.

Bank SMS do not carry the merchant category code. The UPI ID is the strongest merchant check available, and many banks include it.

A notification matches a pending payment by the same four rules as an SMS. The match sets `verification: notification`. A later SMS for it raises verification to `sms`.

### Duplicate rule: one payment, one entry

Two signals from different sources are the same payment when all of these hold. Times are signal times: for a bank email, the time printed in it, else its sent-date header, never the time bapp fetched it.

1. The amounts are equal.
2. If both have a UPI reference, they are equal. Otherwise they arrived within 10 minutes of each other (inclusive).
3. If both have a payee UPI ID, they are equal (case ignored).
4. Each source pairs one to one with each other source, oldest first. A payment has at most one signal per source, so up to three: an SMS, a notification and a bank email. A signal joins a payment only when that payment has no signal from its source yet, and none of the payment's signals names another UPI reference, payee UPI ID or account.

A signal that is the same payment as one already handled joins that entry: it fills a missing UPI reference and payee UPI ID, raises verification, and is saved as `matched` with `paired_id` set to one of the payment's signals. A later signal only raises verification. `email` and `sms` rank equal, so the first bank signal's verification stays. A signal with an equal amount up to 10 minutes after a hand-added expense, with no reference or UPI ID conflict, joins that expense.

| Case | Result |
|------|--------|
| Notification, then SMS 4 minutes later with a reference | One entry. The SMS adds the reference; verification becomes `sms`. |
| SMS, then notification 30 seconds later | One entry from the SMS. The notification changes nothing else. |
| Both arrive while bapp is closed, 20 seconds apart | Card shows once. The second signal joins the entry at the next scan. |
| Card shown for the notification, you pick Food, SMS 6 minutes later | No second card. One Food entry, verification `sms`. |
| Card shown for the SMS, its notification joined, then its bank email | No second card: the card remembers which sources joined each payment it opened for, for 10 minutes. |
| Two ₹20 notifications 1 minute apart, then two ₹20 SMS | Two entries. Each SMS pairs with one notification. |
| Two ₹20 payments, notification for the first only, SMS for both | Two entries. |
| References differ | Two payments. |
| Payee UPI IDs differ, within 10 minutes | Two payments. |
| SMS 25 minutes after a notification with no reference | Two payments. The second follows the normal steps. |
| Notification for a payment started in bapp, then SMS | The notification confirms it; the SMS raises verification to `sms`. |
| Hand-added ₹40, then a ₹40 notification 3 minutes later | One entry. |
| The same signal read twice | Skipped by signal id and the unique reference. |
| Bank email, then SMS 2 minutes later with the same reference | One entry from the email. Verification stays `email`. |
| SMS, then its bank email 3 minutes later | One entry. The email fills a missing reference or UPI ID; verification stays `sms`. |
| Notification, then its bank email | One entry. Verification becomes `email`. |
| Notification, SMS and bank email for one payment, in any order or scan | One entry. The third signal joins the other two. Verification comes from the first bank signal. |
| Notification and SMS paired, then a second SMS for the same amount with no reference | Two payments: that payment already has an SMS. A second bank email for a payment that has one is the same. |
| Two ₹20 payments 1 minute apart, bank emails only, with or without references | Two entries. Two emails never pair with each other. |
| Two ₹20 payments, an SMS and an email for each, no references | Two entries. Each email pairs with one SMS, oldest first. |
| Bank email whose reference differs from the SMS's, or from the SMS paired with a notification | Two payments. |
| SBI-style bank email with no reference, up to 10 minutes after the SMS | One entry, by amount and time. 10 minutes and 1 ms after: two payments. |
| Bank email naming another account than the SMS paired with a notification | Two payments. |
| Bank email for a payment started in bapp | It confirms the payment, verification `email`. A later SMS or notification joins it. |
| Bank email fetched 2 hours late, signal time 1 minute after a payment that auto-confirmed | It raises the payment to `email` (section 12). With a signal time more than 30 minutes after the payment started: To review. |
| A pair in To review, then its bank email | The email joins the To review row. A UPI ID it brings can place the payment by merchant memory. |

### Merchant memory by name

Notifications often have a payee name and no UPI ID. When a signal has no UPI ID, memory learns and looks up by the normalised payee name (`merchant_names`). A UPI ID always wins when present.

### Outcomes

| Case | Result |
|------|--------|
| SMS matches | Debit becomes `confirmed`, `verification: sms`, UPI reference saved. Toast "₹200 paid from Food. ₹440 left." Success haptic. |
| No match within 30 minutes | Debit becomes `confirmed`, `verification: auto`, tagged "Not verified". No toast. |
| Payment failed in the UPI app | No SMS comes. You tap Cancel on the pending banner, or later on the entry. Money returns to the wallet. |
| Debit SMS with no pending payment | Saved as `unassigned` and shown in To review. |
| Notification matches | Debit becomes `confirmed`, `verification: notification`. Same toast and haptic as an SMS. |
| Notification with no pending payment | Same steps as an SMS: card choice, memory or brand, else To review. |

The "Not verified" fallback exists because some banks skip SMS for small UPI payments. For example, HDFC Bank stopped SMS alerts for UPI debits under ₹100 in 2024. Counting the spend when unsure keeps the budget on the safe side.

### Pending banner

While a payment is pending, Home and the wallet show a slim banner: "Waiting for bank SMS. ₹200 to Sharma Tea Stall." with Paid and Cancel buttons. Paid confirms it with `verification: manual`, for a payment that went through but whose SMS never came. The banner goes away when the payment is confirmed.

### Where it works

| Build | SMS | Notifications | Bank email |
|-------|-----|---------------|------------|
| Android custom build (EAS) | Real SMS through the local Expo module `modules/sms-inbox` (Kotlin, reads `content://sms/inbox`) | Real notifications through `PaymentNotificationListener` in `modules/sms-inbox`. | Real Gmail through `modules/gmail-auth` (Kotlin, Android's Google authorization client) and Gmail's REST API with the read-only scope. Up to two mailboxes connect. |
| Expo Go, web, iOS | No SMS. A fake reader is used. On web, a dev panel "Simulate bank SMS" sends a sample SMS into the matcher. Every payment ends as "Not verified" after 30 minutes. | A fake reader. On web, the dev panel "Simulate UPI notification" sends a GPay notification (for the oldest pending payment, or ₹120 to Swiggy), then "Then its bank SMS" sends the SMS for the same payment. | A fake mailbox. On web it starts with one connected mailbox; "Add Gmail account" connects a second fake one. The dev panel "Simulate bank email" drops an HDFC alert into every connected one (for the oldest pending payment, or ₹85 to an unknown payee). Refresh on Home or To review fetches it. |

### Bank email

From 1 January 2027 banks may skip SMS for transactions of ₹500 or less (RBI/2026-27/167) but must email every transaction. Bank email covers that gap. It is optional: with it off, or with no Gmail connected, the rest of this section works as before.

**Connected mailboxes.** You connect up to two Gmail accounts, in onboarding or Settings > Payment detection, each with its own Google consent for read-only access. Connect and Reconnect run a fetch at once; a connect's first fetch is the first sync. Remove asks once, then revokes access at Google; entries already made stay, and if revoking fails (offline) nothing changes. When consent is lost (revoked at myaccount.google.com, or Gmail refuses the token twice), that mailbox shows "Gmail disconnected. Reconnect", one phone notification "Gmail disconnected" is posted (once per loss; the permission is asked when Android has not asked yet), and the other mailbox, SMS and notifications keep working. Reconnect and Remove clear the notification. A disconnected mailbox still counts toward the two; a removed one does not. Picking an account that is already connected changes nothing and says "<address> is already connected. Pick another account." An error in one mailbox (Gmail down, no network) does not stop the other: what the other found is still placed, then the error shows. Removing a mailbox keeps its entries and the tracked accounts.

**Supported banks.** A bank is supported once masked real samples of its debit alert pass the parser tests. Each bank has its alert sender addresses (old and new `.bank.in` ones), loose subject words, and a parser. Parser fixes ship through EAS Update. A mailbox with no supported bank shows "Your bank's emails aren't supported yet". Coverage target: all 53 public sector, private sector, small finance, payments and retail foreign banks on RBI's list (table in `.scratch/bank-email/spec.md`), worked in NPCI UPI volume order. The daily discovery also counts alerts from banks with no profile and shows "Found alerts from Canara Bank. Not supported yet" (see Unsupported banks).

**What a fetch reads.** One search per mailbox for emails from the senders of banks with tracked or undecided accounts, with the subject words, received after the last successful fetch minus 10 minutes. Until an account at any supported bank is known, every supported bank is searched, so a pending payment's follow-ups still find its email. A bank whose every account is ignored is not searched. It reads only messages not read before. bapp never lists or opens other email.

**Daily discovery.** Once per local day per mailbox, the fetch searches every supported bank instead, from 10 minutes before the last discovery (the last day when there was none, never before the connection), so an account at a new bank is found. A mailbox's first sync is its discovery for that day. Discovery waits for a day under 75% of the daily fuse; the call gate applies to it like any search. It is stamped only when it ran in full, so one the fuse or pace stopped runs again.

**Unsupported banks.** The discovery also runs a count search: the known alert senders of every bank on the coverage table with no profile, plus any sender under `.bank.in`, with debit subject words (debited, debit, spent, withdrawn). For each match it reads only the sender (Gmail `format=metadata` with the From header, 20 units; the body and snippet are never fetched), at most 50 per discovery. A sender of a listed bank, or under its domain, is counted under that bank's name; another `.bank.in` domain is counted under the domain (`saraswat.bank.in`). A supported bank's other addresses (offers) are not counted. Payment detection shows "Found alerts from Canara Bank. Not supported yet" per bank, with the count. Share sample reads that bank's newest alert then, and only then, and shares it with every digit masked (`bapp-unsupported-bank-sample-<date>.txt`). Counts are device-only, left out of Export and cleared by Reset app. Bank names and domains come from RBI's list of bank websites (rbi.org.in/Scripts/BankLinks.aspx, 14 December 2026).

**Gmail domain search (unconfirmed).** Google's search operator page shows `from:` only with a name or a full address and says nothing about domains, wildcards or partial matches (support.google.com/mail/answer/7190, read 15 December 2026); the Gmail API's `q` takes "most of the same advanced search syntax" (developers.google.com/gmail/api/guides/filtering). So whether `from:bank.in` matches `alerts@canarabank.bank.in` is not documented. bapp sends it behind a flag (`senderDomainSearch` on the Gmail mail access, on), and checks every match's sender itself, so a looser match costs only sender reads. If a real inbox shows `from:bank.in` finds nothing, turn the flag off: the count search then holds the known senders only.

**Parsing.** `parseBankEmail(bank, email)` returns a debit (amount, account last four, payee UPI ID, payee name, UPI reference, printed time; each optional except amount), not a debit (credit, refund, OTP, statement, offer), or unreadable. Unreadable alerts are counted per bank for the Payment detection screen.

**Signal time.** The transaction time printed in the email, else the email's sent-date header. Never the time bapp fetched it. Matching, pairing and freshness use signal time.

**Same alert in both mailboxes.** Two bank emails are one signal when they have the same bank and UPI reference, or, with no reference, the same account, amount and a signal time within 2 minutes. This runs before the duplicate rule. Two emails in one mailbox that both lack a reference are two payments (two ₹20 teas a minute apart stay two); one with a reference and one without, such as DBS's second email per transfer, are one alert. The copy with the reference is the one kept; a repeat is not saved.

**First sync.** After a mailbox connects, its first fetch (until one reads everything it found) searches from the start of the current budget month to list accounts and asks "Pick the accounts to track". Only debits with a signal time after the connection become signals; earlier ones are never imported.

**Fetch triggers.**

| Trigger | When | Rule |
|---------|------|------|
| Gmail notification | The Gmail app (or Gmail Go) posts a notification whose sender name holds a supported bank's name as whole words ("HDFC Bank InstaAlerts" holds "HDFC Bank") | The notification listener reads only the sender name, keeps only the time, and asks Android for a background wake at once; with bapp open the wake runs in bapp and fetches in the foreground. Its text is never parsed, stored or logged. Needs "Faster email detection" on, a connected mailbox, and Notification access. Several requests before a wake runs are one fetch. |
| Schedule | 07:00 to 23:00 every 30 min, 23:00 to 07:00 every 2 h, device local time, while bapp is not in the foreground | A repeating Android job (ADR 0002). Each run sets the interval for the next run and switches it only when it changes: 30 minutes by day, 2 hours at night, and at night never past 07:00 (a run at 05:10 sets 1 h 50 min, a run after 06:30 sets 30 minutes). The first run after 23:00 can come up to 30 minutes late. A failed switch keeps the old interval. Best effort: Android may run a job late, and may hold background work for hours when bapp is rarely opened. A missed run is not made up, and a run whose JS never starts does not stop the next one. A run within 5 minutes after another wake fetched is skipped by the 2-minute gap. |
| App open | bapp opens or returns to the foreground | Only when the last successful fetch is more than 10 minutes old |
| Refresh | You tap Refresh on Home or To review | Always fetches once, unless the daily fuse is spent or back-off is on. Then a toast gives the paused reason. |
| Pending payment | You return to bapp with a pending payment | At return, then +2, +5 and +10 minutes, while bapp stays in the foreground. Leaving bapp drops the follow-ups still due: with bapp closed only the schedule and Gmail notifications fetch. A new return starts them again from the return. Stops once no payment is pending. |
| Retry | A Gmail-notification fetch searched and read no new email | Once, 60 s later, inside that fetch's 2-minute gap. In the background the wake waits the 60 s itself. Gmail's search can lag a new email by a few seconds. A retry is never retried, and no other trigger retries. |

**Background fetches.** With bapp closed, two kinds of Android WorkManager work start bapp's JS with no screen through expo-task-manager (`modules/background-jobs`), both with a network constraint, and run the same task:

- The schedule: one repeating job (`bapp-background-repeat`), registered while a mailbox is connected (at app start and when bapp leaves the foreground) and cancelled when none is, and by Reset app.
- A one-off wake (`bapp-background-fetch`): asked by a Gmail notification, or when bapp leaves the foreground with a paced or gap wait still due. It runs as expedited work when Android's quota allows, else as normal work. It books nothing after it.

Each wake runs what is due through the fetch limits below. Two wakes never run at once: the second waits for the first. A wake waits inside itself for a retry, a pace or a gap ending, at most 2 minutes per wait and 4 minutes from its start; longer waits go to the next scheduled run. The day's discovery search runs in the first fetch of a local day whatever its trigger, so with bapp closed it is the first wake of the day; its sender checks count toward the fuse. A background fetch only queues signals (kept on the device in the `emailQueue` setting); the next scan writes entries, as for SMS. In the background bapp shows no UI: a lost mailbox posts "Gmail disconnected" only when the notification permission was already granted. Force-stopping bapp drops both kinds of work until bapp next opens; Payment detection says so. Each wake writes lines to the background log (section 8, Background checks).

**Fetch limits.** Gmail's limits are per minute (6,000 units per user, 1.2M per project). A search costs 5 units, reading one email 60. A normal day is about 3,400 units per mailbox.

- At most 3,000 units a minute per mailbox, half of the provider's per-user limit. A call starts only while the mailbox is under it, so a minute passes it by one call at most. A fetch that reaches it stops, keeps what it read, and goes on when the minute ends. This paces a first sync.
- Daily fuse: 10,000 units per device per local day. At 75%, scheduled, pending-payment, Gmail-notification and retry fetches stop; app open and Refresh still fetch. At 100%, every fetch stops until local midnight, a fetch already running before its next read. The fuse guards against faults, not normal use.
- A trigger within 2 minutes of the last successful fetch is skipped, except Refresh, and a Gmail notification, which runs when the 2 minutes end. Several triggers inside the gap make one fetch. A fetch that failed or stopped at the pace does not start the gap. A successful fetch is stamped with the time its trigger fired, so the +2 follow-up is never inside the gap of the return fetch. A time ahead of the clock (the clock moved back) starts no gap and holds no back-off past 15 minutes.
- On a rate-limit error: wait 1 s, 2 s, 4 s and so on, up to 15 minutes, per mailbox. No trigger fetches that mailbox meanwhile; the other mailbox goes on. A fetch that reads everything ends the back-off.
- Fetch state (last successful fetch, ids read, units this minute and today, back-off) is the `mailFetch` setting, so it survives a restart. Every number is in `FETCH_LIMITS` (`src/services/fetch-policy.ts`).

**New account found.** A debit from an account not seen before is held. After a scan holds one, bapp posts "New account found: HDFC Bank XX5678" with "Track its debits?" and the buttons Track and Ignore, once per account and only after the first pick. The first time a notification is needed, bapp asks for the notification permission (section 10); denied or unavailable (web), nothing is posted. Either way the question stays at the top of Settings, and on Payment detection, until answered. Both buttons open bapp, so an answer tapped while bapp was closed still lands. Answering anywhere removes the notification.

- Track places the held debits as stale debits, oldest first: each still confirms, raises or joins the bapp payment it belongs to, pairs with a signal from another source, else goes to merchant memory, then brand, then To review. It never opens a wallet card or takes a card choice. Then the account is tracked.
- Ignore drops them (saved as `ignored`). Then the account is ignored, so its later debits are dropped too.
- A signal from another source held with a debit (a UPI notification for the same payment) goes with it. One placed before the debit was held keeps its entry; Track raises that entry's verification.
- The answer runs in the scan queue, so no scan holds a new debit for the account in between.

**Privacy.** Email text is never stored, logged or sent anywhere, crash reports included. Only the parsed fields are kept. The one exception is the newest unreadable alert per bank, kept as its sender address, subject and body with every digit masked as `#`, so "Share sample" can send it when you tap it and only then. A bank parser that throws counts as unreadable, and its error is dropped, because a parser's message can quote the email. App code has no console calls (Android keeps console output in the system log); lint enforces it, and `src/services/email-privacy.test.ts` fails if email text reaches a repository call, a console call or a thrown error.

### Payments made outside bapp

You may pay straight from GPay, PhonePe, Paytm, CRED or any UPI app without starting in bapp. When the bank's debit SMS for that payment arrives, a small card shows over the screen you are on, the way Truecaller shows a card after a call. Credits never show a card.

The card shows when all of these hold:

1. Android custom build and "Display over other apps" allowed. For a bank SMS: "Read bank SMS" on and SMS permission (`READ_SMS` and `RECEIVE_SMS`). For a UPI app notification: "Read payment notifications" on and Notification access granted. Each source follows its own setting, so turning one off stops its cards even while the other is on.
2. bapp is not on screen. When it is, the normal scan handles the SMS.
3. The SMS passes the parsing rules above (bank sender, UPI debit, amount).
4. No bapp payment is pending that started between 30 minutes before and 1 minute after the SMS. That SMS goes to the normal matcher, so a payment is never counted twice.
5. The signal time is within 10 minutes of now (D18), either way: a time up to 10 minutes ahead of the phone clock still counts. A stale debit never opens a card: it goes to merchant memory, then brand, then To review. A fetch that finds several stale debits opens no cards. A bank SMS and a UPI notification take the time they reach the phone, so a live one is always fresh.
6. The account is tracked, or every account still counts because you have not picked yet. A debit that names no account counts when exactly one account at its bank is tracked. The card reads the bank of an SMS from its sender header and the account from its text, as the scan does, with the tracked accounts the app last published (after every scan and after the pick).

A bank email opens the card from the fetch that found it (bank email, above), when its mailbox is connected, under rules 1 to 6, in the foreground or background. Each fresh debit asks once, oldest first; the same alert in both mailboxes asks once. While bapp is on screen the card stays shut but remembers the payment, so its SMS opens no card later. The header reads "Bank email · 3 min ago".

Rules 1 and 4 to 6 and the duplicate rule are one rule in TypeScript (`cardDecision`, `src/services/outside-card.ts`) and Kotlin (`CardDecision.kt`); `modules/sms-inbox/contract/card-rules.json` runs the same rows on both. The numbers and the tracked accounts reach the card in its published state, so Kotlin keeps no copy of them. A card state published before this rule existed opens no card until bapp runs again.

The wallet comes from, in order: merchant memory (by payee UPI ID, or by normalised payee name when the signal has no UPI ID, as in the scan), then the payee's brand (below) to the first active wallet with that category tag. There is no fallback to "Other": "Other" has no limit, so a silent spend there would skip every budget.

| Wallet found | Card | Result |
|--------------|------|--------|
| By merchant memory | Opens on "added": the wallet's panel counts down to what is left, with Undo, then closes after 2.5 seconds. | Added to that wallet. Undo goes back to the pick. |
| By brand | The pick, with that wallet preselected and marked Suggested. | Added to that wallet even if you close the card. Add confirms it, a different wallet changes it, Not a spend ignores the SMS. |
| No, "Ask about new merchants" on (default) | The pick, nothing preselected: the button reads "Pick a wallet" until you pick. | A wallet adds it there and remembers the UPI ID. Not a spend ignores the SMS. Closing the card without a choice leaves it for To review. |
| No, setting off | No card | To review |

The card (design "Wallet card", `OutsideCardActivity`):

- Size: at most 440 dp wide, centred at the bottom. The card keeps one height for its whole life: the tiles, the All wallets list and the "added" panel share one space, and the buttons and the Undo row share another. When the window is too short, only that middle space scrolls. Design keys `card-*` and rules in design/README.md ("Outside payment card").
- Header: the payee's initials, name, where the payment was seen and how long ago: "Bank SMS · just now", "GPay · just now", "Bank email · 3 min ago" ("just now" under a minute), and a close button. Closing keeps whatever is already recorded, as tapping outside does.
- The amount and a "Paid outside bapp" chip. The amount shrinks to fit one line, down to 70%. On a window under 480 dp tall the amount sits in the header row and the chip's words join the source line.
- Above the tiles, one line: "Add to which wallet?" before a pick, then "Food: ₹640 left. ₹400 after this." (the second sentence in the danger colour when this payment would overspend it), or "Other has no limit. ₹340 spent so far."
- The pick: at most 4 tiles in a 2x2 grid. The suggested wallet, the 2 most used other wallets (most debits this period, then sort order), and Other last. With 4 wallets or fewer, every wallet has a tile. Each tile shows emoji, name, amount left and a 6 dp bar of the share left. A wallet this payment would take below zero shows its amount in the danger colour. "Other" has no limit, so its tile shows the amount spent and is never over. The picked tile has a 2 dp ink ring and a check, which fade in over 120 ms without rebuilding the tiles. At font scale 1.5 on a window under 360 dp wide the tiles stack in one column.
- "All wallets (N)" (only with more than 4 wallets) opens a scrolling list inside the card, in the grid's space, so the card does not change size. A search field shows with more than 8 wallets. Picking a row returns to the grid, and that wallet takes the third tile.
- Buttons: "Not a spend" records a skip and closes. "Add to <wallet>" records the choice. A soft glint crosses the ink button every 4 seconds.
- After Add: the grid and buttons crossfade (out 120 ms, in 240 ms with an 8 dp rise) to the wallet's accent panel and the Undo row, in the same space. The panel shows "Left in <wallet>" and counts from the old to the new amount over 600 ms (ease-out); the bar eases over 360 ms; one glint crosses the panel when the count ends. If the amount goes below zero it reads "−₹120", the label changes to "Over budget in <wallet>", an "Overspent" chip shows and the bar is empty. For "Other" the panel reads "Spent in Other" and counts up, with "No monthly limit". Under the panel: "₹240 added to <wallet>" with Undo, the days left in the period, and a thin line that runs out over the 2.5 second hold. Then the card drops and the scrim fades over 240 ms, as on every way out (Not a spend, close, tap outside, Back). Undo inside the hold removes the card's choice and goes back to the pick. Closing the card after Undo leaves the SMS to the next scan, which still adds it by memory or brand. With TalkBack exploring by touch the card does not close on its own.
- Amounts left are the app's last published balances minus card choices no scan has applied yet, so a second card in a row is current. They can be stale if the month turned since bapp last ran; the days-left line then hides.
- Light or dark follows the app's Theme setting ("System" follows the phone). Remove animations (Android setting) turns off the glint and jumps the count to the final amount. Haptics, when on in bapp: a pick ticks, Add taps lightly, the end of the count gives success, or a warning when overspent.

The card only records your choice on the phone. bapp writes the entry the next time it scans (open or foreground), with source `sms` and verification `sms`. Budget numbers update then.

When a scan saves a debit SMS that matches no bapp payment:

1. A card choice for it: add it to the chosen wallet (and remember the UPI ID when you picked the wallet), or ignore it (Skip).
2. No choice, but a wallet is found by memory or brand: add it there. This also covers phones where the card could not show.
3. Otherwise: To review, as before.

Assigning a To review SMS to a wallet also remembers its payee UPI ID, so the next payment there is added on its own.

A card choice belongs to a scanned SMS when the amounts are equal and either both have the same UPI reference, or either has none and they arrived within 2 minutes of each other. A choice is used once. Choices that match nothing for 1 day are dropped.

Brands (`categories.ts`). A brand matches when one of its words equals a word of the payee name or of the UPI ID before `@`, or, for words of 5 or more letters, starts one (`swiggyupi` matches `swiggy`). Case is ignored. The first brand in this order wins:

| Tag | Words |
|-----|-------|
| groceries | instamart, blinkit, zepto, bigbasket, dmart, jiomart, grofers |
| food | swiggy, zomato, eatsure, dominos, mcdonalds, starbucks, kfc |
| travel | uber, olacabs, rapido, irctc, redbus, makemytrip, goibibo, indigo, iocl, indianoil, bpcl, hpcl, fastag |
| shopping | amazon, flipkart, myntra, ajio, meesho, nykaa, tatacliq |
| entertainment | bookmyshow, netflix, spotify, hotstar, jiohotstar, pvr, inox, district |

## 6. QR parsing and wallet suggestion

`parseUpiQr(text): ParsedQr | ParseError`

- Accept only `upi://pay?...` (case-insensitive scheme). Anything else returns `not_upi`.
- Required: `pa` (UPI ID). Missing returns `missing_payee`.
- Read `pa`, `pn` (URL-decoded), `mc`, `am`, `tn`, `tr`.
- Keep the original string byte for byte for the share path. Rebuilding it can break a signed QR. A UPI ID typed into the Scan field (no QR) becomes `upi://pay?pa=<id>`, and that built link is the string Pay, Prefilled and Share use.
- If `am` is present, prefill and lock the amount.
- Above ₹1,00,000 shows "Amount above UPI limit" and blocks.

Suggestion order:

1. Merchant memory for this UPI ID (skipped if that wallet is archived).
2. Category code to tag, then to the wallet with that tag.
3. No suggestion. "Other" is selected.

Codes that never suggest: missing, `0000` (personal), `7407` (small-merchant code that hides the real category).

| Tag | Codes |
|-----|-------|
| food | 5812, 5813, 5814 |
| groceries | 5411, 5422, 5441, 5451, 5462, 5499 |
| entertainment | 7832, 7841, 7922, 7929, 7991, 7996, 7999, 5815, 5816, 5817, 5818 |
| travel | 4111, 4121, 4131, 5541, 5542, 4582, 3000 to 3299 |
| shopping | 5311, 5651, 5691, 5732, 5999 |

## 7. Flows

### F1. Onboarding (first launch only)

Nine steps, then You're set. The progress bar reads "n of 9"; You're set reads "Done". Steps 5 to 9 run only in the Android custom build (the device settings module is present, or notification access is not `unavailable`). Every step from 5 to 9 has "Not now", which goes to the next step.

1. Welcome: what the app does, and that it holds no money.
2. Create wallets: Food ₹1,000 and Entertainment ₹500 pre-filled. Each row: name, icon, colour, monthly amount, tag, expire or carry. "Other" shown and locked. At least one wallet besides "Other".
3. Your UPI apps: pick from GPay, PhonePe, Paytm, CRED, BHIM and order them. The first is the preferred app.
4. How bapp spots payments: three sources (UPI app notifications "Main", Bank SMS "Backup", Wallet card) and the privacy card ("Everything stays on this phone"). On Android the pill says "Set up in 5 steps" and goes to step 5, and "Skip, I'll add payments myself" jumps to You're set. Elsewhere the pill says "Continue" and goes to You're set.
5. Notification access: a sample notification, "Open Notification access" (opens Android's list), and what bapp reads and ignores. On return the button crossfades to "Allowed" and `notificationsEnabled` turns on. "Switch greyed out in Android?" opens a help screen: Open App info, tap ⋮, Allow restricted settings, come back and tap Try again.
6. UPI app notifications: one row per app picked in step 3, with a status: Working (bapp has seen a payment from it), On, Not checked or Off. "Open settings" opens that app's Android notification page. On return a sheet asks "Are <app> notifications on now?": "Yes, they're on" saves `on` (success haptic), "Not yet" saves `off` (warning haptic), "Open settings again" opens the page again. Answers save to `upiNotifAnswers` at once.
7. Bank SMS: a sample bank SMS, "Allow SMS" (asks for `READ_SMS` and turns Read bank SMS on), what bapp keeps, and the note that from 1 Jan 2027 some banks, like HDFC Bank, stop SMS for UPI payments of ₹500 or less.
8. Connect Gmail (optional): a sample bank alert email, "Connect Gmail" (Google's account picker and read-only consent), what bapp reads and never reads, and the supported banks. Once connected, "Connected: <address>" crossfades in and the mailbox's first sync runs. "Add Gmail account" then connects a second account ("Connected: <a> and <b>"); with a disconnected mailbox it reads "<address> disconnected" and "Reconnect Gmail". Once a mailbox is connected, the optional "Faster email detection" card follows, as on Payment detection.
9. Wallet card: a preview of the card over a UPI app, "Allow display over apps" (opens the system page), and the Autostart note for Xiaomi, Oppo and Vivo.
10. You're set: one row per source (Bank email included) and per picked UPI app, each On, Working, Not checked, Off or Not now. A row that is off has Fix, which goes back to its step. Off Android every row says "Android app only" with no Fix. A Quick add hint (F8). "Go to Home" saves wallets and UPI apps, runs the first cycle, fires the success haptic and lands on Home.

Camera is not asked in onboarding. Scan asks on first open.

### F2. Pay

As in section 4. The not-enough sheet appears between tapping Pay and opening the UPI app: "Not enough in Food. You're ₹160 short." Cancel or Pay anyway.

### F3. To review (tab)

- Unassigned bank debits: amount, payee, time, with "Assign to wallet" (opens a wallet picker, creates a confirmed debit verified by the signal's source: `sms`, `email` or `notification`) and "Ignore". A bank email row also shows the bank and account ("HDFC Bank · XX4321").
- Refresh fetches bank email once (section 5, bank email), then scans.
- Badge with the count.
- Empty state: "Nothing to review."

### F4. Wallet detail

- Header: name, icon, available balance, "₹360 of ₹1,000 spent this month", progress bar. Negative balance in the danger colour.
- Pending banner if any payment from this wallet is pending.
- Buttons: Add expense, Edit.
- Filter bar:
  - Direction: All, Credit, Debit.
  - Date range: This month (default), Last month, Last 3 months, Custom (date range picker).
- Summary for the filtered range: total in, total out.
- Entries grouped by day, newest first. Each row: merchant or note, time, signed amount, tags for Pending, Not verified, Cancelled, Overspend.
- Paged list, loads more on scroll.
- Empty state for the filter: "No entries in this range."

### F5. Entry detail

Amount, merchant and UPI ID, wallet, time, status, verification, UPI reference.

- Pending: Mark as paid, Cancel.
- Cancelled debit (failed or refunded): Mark as paid. It counts again; an overspend if the wallet no longer has enough. A bank SMS proof stays; otherwise `verification: manual`, shown as "Marked as paid by you".
- Confirmed debit: "Move to another wallet", "Mark as refunded" (sets `cancelled`).
- Manual entry: Delete, with confirm (soft delete).
- An entry made from a notification says "From GPay notification" (the app comes from the signal id). One verified by a notification says "Verified by GPay notification".

### F6. Add expense

Amount, wallet (preselected from a wallet screen), note, date (today by default, any day in the current month). Saves a confirmed debit with `verification: manual`. Same not-enough sheet as F2.

### F7. Edit wallet

Same fields as onboarding. A changed monthly amount shows "Applies from 1 Jan". Archive (not for "Other") hides the wallet and stops credits. History stays.

### F8. Quick add

A Quick Settings tile "Add payment" and a long-press shortcut "Add payment" on the bapp icon both open `bapp://quick-add`, the "Add payment" sheet. It catches a payment that no SMS or notification reported.

- The sheet shows the amount (keypad open), an optional note, and one button per active wallet in sort order, each with "₹640 left" or "₹340 spent".
- Tapping a wallet saves: a confirmed manual debit dated now in the current period, with source `manual` and verification `manual`. Then `notification success` and the sheet closes. "₹40 to Travel" is three taps: 4, 0, Travel.
- No amount: "Enter an amount" under the digits, nothing saved.
- Too little in the wallet: the F2 not-enough sheet with "Pay anyway" and "Cancel". "Pay anyway" saves it as an overspend (A6) and closes.
- A save that fails shows the error under the wallets. Tap the wallet again to retry.
- Opened on a cold start, nothing sits under the sheet, so closing it goes to Home.
- Not onboarded: the route does not exist yet, so the link lands on onboarding.
- Quick add writes an entry, not a signal. A notification or SMS for the same amount within 10 minutes attaches to it (section 5, duplicate rule).
- The tile unlocks the phone first when tapped on the lock screen. On Android 14 and later it opens the app through a `PendingIntent`; earlier versions use an `Intent`.

## 8. Screens and routes

Expo Router file routes.

| Route | Screen |
|-------|--------|
| `/onboarding/welcome` | Welcome |
| `/onboarding/wallets` | Create wallets |
| `/onboarding/upi-apps` | Pick and order UPI apps |
| `/onboarding/how-it-works` | How bapp spots payments (step 4) |
| `/onboarding/notifications` | Notification access (step 5) |
| `/onboarding/notifications-help` | Switch greyed out help (step 5) |
| `/onboarding/upi-notifications` | UPI app notifications (step 6) |
| `/onboarding/sms` | Bank SMS (step 7) |
| `/onboarding/wallet-card` | Wallet card (step 8) |
| `/onboarding/done` | You're set |
| `/(tabs)/index` | Home: total left, Refresh (bank email), "Pick the accounts to track" note until you pick, pending banner, wallet cards, Scan button, recent entries |
| `/(tabs)/review` | To review |
| `/(tabs)/settings` | Settings |
| `/settings/payment-detection` | Payment detection |
| `/settings/tracked-accounts` | Pick the accounts to track |
| `/settings/background-checks` | Background checks |
| `/scan` | Scan (modal) |
| `/pay` | Pay |
| `/wallet/[id]` | Wallet detail with filters |
| `/wallet/[id]/edit`, `/wallet/new` | Edit or create wallet |
| `/entry/[id]` | Entry detail |
| `/expense/new` | Add expense (modal) |
| `/quick-add` | Add payment (sheet, F8), from the Quick Settings tile, the app-icon shortcut or `bapp://quick-add` |

Root layout: run migrations, then redirect to onboarding if `onboardedAt` is empty. Run `runCycle` and the SMS scan on start and on foreground.

Every screen handles loading, empty and error (database error: message plus retry).

### Settings

| Section | Item | Behaviour |
|---------|------|-----------|
| New account found | One card per account waiting for "Track its debits?" | Shown at the top only while an account waits. Track or Ignore, as on the notification (section 5, new account found). |
| Appearance | Theme | System (default), Light, Dark |
| Appearance | Haptics | On (default) or off |
| Wallets | Manage wallets | Reorder, add, edit, archive, restore |
| Payments | UPI apps | Select, reorder, set preferred |
| Payments | Payment detection | "Notifications, SMS and wallet card". Opens the Payment detection screen. |
| Payments | Read bank SMS | On or off. Shows permission state. Android custom build only. |
| Payments | Bank email | Connected mailboxes and tracked accounts. Opens the Payment detection screen's Bank email part. |
| Payments | Payment cards | Shows whether the outside-payment card can show (section 5). Tap to allow SMS, then "Display over other apps". Android custom build only. |
| Payments | Ask about new merchants | On (default) or off. Off: a payment to an unknown merchant goes to To review with no card. |
| Payments | Auto-confirm window | Shows "30 minutes". Not editable in MVP. |
| Cycle | Credit day | Shows "1st of every month". Not editable in MVP. |
| Data | Export | All tables as JSON, opens the share sheet. The `unreadableEmails` setting is left out: its masked sample leaves the phone only through Share sample. So are `emailQueue` and `backgroundFetch`, working state for the next scan and the background wakes, and the background log. |
| Data | Reset app | Two-step confirm. Revokes and forgets every connected mailbox, forgets fetch state and queued email signals, cancels the background schedule, clears the background log and notification samples, deletes the database (unreadable-email counts and tracked accounts included) and returns to onboarding. If revoking a mailbox fails, nothing is deleted. |
| About | Version, "This app holds no money" | |

### Payment detection screen

- Sources:
  - UPI app notifications: On with "Last payment seen 12 min ago" (or "No payment seen yet"), or Off with a tap that opens Notification access.
  - Bank SMS: the Read bank SMS toggle.
  - Bank email: one row per connected mailbox with "Last fetched 4 min ago", or "Gmail disconnected" with Reconnect, and Remove, which asks "Remove <address>?" once. "Connect Gmail" with the supported banks while none is listed, "Add Gmail account" with one, nothing with two. When fetching is paused: "Paused: daily limit reached, resumes at midnight" or "Paused: Gmail asked bapp to slow down". While a mailbox is connected: "While bapp is closed, bank email is checked every 30 min by day and every 2 hours at night, when Android allows. If you force-stop bapp, checks stop until you open it again."
  - Tracked accounts: each account with Track or Ignore, and any unanswered "Track its debits?" question.
  - Faster email detection, while a mailbox is connected: a toggle, "Needs Notification access" with "Turn on Notification access" while it is on without access, and the steps to let Gmail notify for Updates (Settings, your account, Notifications: All; Manage labels, Updates, Label notifications).
  - Unreadable bank emails: "3 bank emails couldn't be read" with Share sample, when the count is above zero. Share sample writes `bapp-bank-email-sample-<date>.txt` (per bank: name, count and the masked sample) and opens the share sheet; web downloads it. The count stays until Reset app.
  - Unsupported banks: "Found alerts from Canara Bank. Not supported yet" with "2 alerts" and Share sample, one row per bank, below the unreadable row.
  - Wallet card: On, or Off with a tap that opens "Display over other apps".
  - Background checks: "What bapp did while closed". Opens the Background checks screen.
  - Off Android each source says "Android app only".
- UPI apps: one row per saved app. Working with "Seen a payment 2 h ago", "Notifications on. No payment seen yet" with Open, "Not checked" or "Notifications off" with Open settings. Open settings asks "Are <app> notifications on now?" on return, as in onboarding step 6.
- Warning, with "Check battery settings" (opens the battery optimisation list):
  - Access is on and the listener is not connected: "bapp's notification reader isn't running. Android may have paused bapp to save battery."
  - Access is on and the newest of the last payment seen and the last listener connect is 3 days old or more: "No payment notification in 3 days. Android may have paused bapp to save battery." Exactly 3 days warns. With neither time known, no warning.
- Parser samples: "Save notification samples", on or off (default off, `notificationSamples`). On shows "n of 20 saved, digits hidden" and a Share samples row that sends them as a file. Turning it off clears them (section 5, reading notifications).

Times read "just now" under a minute, then "12 min ago", "2 h ago", "1 day ago", "3 days ago".

### Background checks screen

Shows what bapp did while closed, read from the background log, so you can see on the phone whether background fetching runs.

- "Fetched today": the number of fetch lines since local midnight. When the log is full (200 lines) and its oldest line is from today, it reads "12 or more".
- The log, newest first. Each line has its local time ("09:05:07" today, "13 Dec, 23:10:02" before) and one sentence:
  - "Bank email notification seen" (the Gmail notification matched a bank)
  - "Asked Android for a check now"
  - "Check started by the schedule" or "Check started by a one-off wake"
  - "Background task started", or "Background task not found, nothing fetched"
  - "Gmail notification: fetched 1 mailbox, read 1 email, asked 1 card", or "Schedule: skipped, fetched under 2 minutes ago", "... waiting 45 s", "... fetch failed", "Nothing due"
  - "Check ended after 12 s"
  - "Wallet card opened" or "Wallet card stayed shut"
- Clear empties the log after one tap.
- A line holds a time, an event and counts only: never email text, a sender, an address or a mailbox. It stays on the phone: not in Export, not synced, cleared by Reset app.
- States: loading, "No background checks yet" when empty, an error with Retry. Off Android the log stays empty.

## 9. Theming, motion and haptics

### Theming (light and dark)

- `ThemeProvider` reads the setting and the system scheme and exposes `useTheme()`.
- Components never use raw colours.
- Token names and starting values come from DESIGN_PROMPT.md ("Design language"). Final values come from the Claude Design output.
- Tokens: `canvas`, `card`, `cardAlt`, `ink`, `onInk`, `text`, `textMuted`, `hairline`, `success`, `warning`, `danger`, and `wallet.{lavender, apricot, teal, lime, coral, sky, rose, sand}` with light and dark values.
- Font: Poppins through `@expo-google-fonts/poppins` (Regular 400, Medium 500, SemiBold 600).
- Spacing on a 4 pt grid: side gutter by size class (16, 20, 24 or 32, see "Screen size and text size"), screen edge 20 above and below the content, card padding 20, card gap 12, section gap 24. Radius: hero 28, card 24, tile 20, sheet 32, pill 999.

### Motion

All motion uses `react-native-reanimated`. Values live in `ui/theme/motion.ts`.

| Token | Value | Use |
|-------|-------|-----|
| `duration.micro` | 120 ms | Press, chip, toggle, checkmark |
| `duration.standard` | 240 ms | Fades, colour, number count-up |
| `duration.emphasis` | 360 ms | Progress fill |
| `select` | 200 ms, `easing.standard` | Segmented pill moving to a new option |
| `spring.soft` | damping 27, stiffness 180 (no overshoot) | Sheets, cards entering |
| `spring.snappy` | damping 36, stiffness 320 (no overshoot) | Drag settle, scan corners |
| `easing.standard` | cubic-bezier(0.2, 0, 0, 1) | Timed animations |

- Screen push: iOS-style slide from the right (`animation: 'ios_from_right'`), back swipe on.
- Scan and Add expense: slide up as sheets, swipe down to close.
- Bottom sheets: spring up over a fading, blurred scrim. Drag to dismiss.
- Press feedback: cards and pills scale to 0.985, circle buttons to 0.96, over `duration.micro`. No bounce anywhere: option changes stay calm.
- Balances count to the new value. Progress bars fill smoothly.
- Lists: rows fade and rise 8 px, staggered 30 ms, at most 8 rows. New entries slide in at the top.
- Filter change: list crossfades.
- Scan: viewfinder corners pulse while searching and snap to the QR on detection.
- SMS confirmed: pending banner collapses, balance counts down, toast slides in from the top for 2.5 s.
- Theme change: crossfade.
- Reduce motion on: slides, scales and springs become short crossfades. Count-ups jump.

### Haptics

Through `platform/haptics` (wraps `expo-haptics`, no-op on web). Turned off by the Settings toggle.

| Moment | Haptic |
|--------|--------|
| Chip, toggle, segmented control, filter, tab change, reorder step, keypad key | `selection` |
| Primary button, Scan button, sheet snaps open | `impact light` |
| QR detected, long-press to reorder | `impact medium` |
| Payment confirmed by SMS, wallet created, onboarding done, export done | `notification success` |
| Not enough balance sheet, "Pay anyway" | `notification warning` |
| Invalid QR, database error | `notification error` |
| Reset app, archive wallet | `impact heavy` |

One haptic per action. Never on scroll or on a timer, except the SMS confirm, which happens without a tap. Fire it with the visual change.

### Screen size and text size

Text sizes stay fixed in density-independent units and never scale with the screen width. Text grows with the phone's font size setting up to a cap per style. Layout follows the window width: `src/lib/layout.ts` turns the window width and font scale into the tokens below, and `useLayout()` hands them to screens.

| Size class | Window width | Gutter | Wallet grid columns | Content max width |
|------------|--------------|--------|---------------------|-------------------|
| `narrow` | under 360 | 16 | 2, or 1 when font scale is 1.5 or more | none |
| `compact` | 360 to 599 | 20 | 2 | none |
| `medium` | 600 to 839 | 24 | 3 | 640, centred |
| `expanded` | 840 and up | 32 | 4 | 640, centred |

The 600 and 840 boundaries are Android's window size classes. The 360 boundary separates folding-phone cover screens and high Screen zoom from normal phones.

Content width is the window width minus two gutters, capped at the content max width. Fixed visual pieces take the smaller of their design size and the space available:

- Scan viewfinder: the smaller of 270 and the window width minus two gutters.
- Home summary ring: the smaller of 104 and one third of the content width, rounded down.
- Welcome picture: a stage with a design width of 350 (the 390 design frame minus two 20 gutters). It scales down uniformly to the content width and never scales up.

Overlays pinned to the window sides (toast, nav bar, Scan controls, banners) line up with the content column: one gutter in from each side, or centred and at most the content max width wide on a wide window.

A font scale under 1 passes through unchanged: text never shrinks below the system setting.

Each style in the type scale carries a `maxScale` cap, applied as `maxFontSizeMultiplier` by the shared text component. A caller may lower a cap but not raise it.

| Styles | Cap |
|--------|-----|
| `display`, `greeting` | 1.2 |
| `screenTitle`, `cardTitle`, `amount`, `primaryPill`, `secondaryPill` | 1.3 |
| `body`, `label` | 1.4 |
| `micro`, `navLabel` | 1.2 |

Emoji sizes are theme tokens: `size.emoji.sm` 16, `size.emoji.md` 20, `size.emoji.lg` 24, `size.emoji.xl` 36. An emoji or letter mark inside a fixed circle keeps its size at any font scale (`maxFontSizeMultiplier` 1).

## 10. Permissions

| Permission | Platform | When asked | If denied |
|------------|----------|-----------|-----------|
| Camera | Android, iOS, web | First tap on Scan | Gallery and the UPI link field still work. Scan screen shows "Allow camera" with a link to system settings. |
| Photos | System photo picker, no permission needed | | |
| `READ_SMS` | Android custom build | Onboarding, or turning on "Read bank SMS" | All payments end as "Not verified" after 30 minutes. Manual cancel still works. |
| `RECEIVE_SMS` | Android custom build | With `READ_SMS`, or tapping Payment cards | No outside-payment card. Those SMS still reach To review or a known wallet at the next scan. |
| Notification access (`BIND_NOTIFICATION_LISTENER_SERVICE`) | Android custom build | Onboarding step 5, or Settings > Payment detection. Opens Android's Notification access list. | Today's SMS-only flow. On a sideloaded APK, Android 13 and later may grey it out until App info, ⋮, Allow restricted settings. |
| Google consent, read-only Gmail (`gmail.readonly`) | Android custom build | Connect Gmail in onboarding or Settings, once per mailbox | No bank email. SMS and notifications still work. Restricted scope: needs Google verification, repeated yearly. |
| Post notifications (`POST_NOTIFICATIONS`) | Android 13+ | The first time bapp needs to post a "New account found" or "Gmail disconnected" notification | The question waits in Settings instead. |
| Display over other apps (`SYSTEM_ALERT_WINDOW`) | Android custom build | Tapping Payment cards opens the system page | Same as above. On a sideloaded APK, Android 13 and later may grey it out until you tap App info, ⋮, Allow restricted settings. Xiaomi, Oppo and Vivo phones may also need Autostart and "Show pop-up windows while running in background". |
| Package visibility (`<queries>`) | Android 11+ custom build | Install time, no prompt | Needed to open UPI apps by package. In Expo Go this may fail; the app then says "Open GPay yourself and scan the QR". |
| Quick Settings tile and app-icon shortcut | Android custom build | Never asked. Add the tile from the Quick Settings edit panel; the shortcut shows on long-press of the icon. | Nothing to deny. Without the tile, the shortcut and "Add expense" still work. |

Android may show a Play Protect warning when you install an APK that reads SMS. You accept it once.

UPI app identifiers (to verify on a device):

| App | Android package | URL scheme |
|-----|-----------------|-----------|
| GPay | `com.google.android.apps.nbu.paisa.user` | `tez://` |
| PhonePe | `com.phonepe.app` | `phonepe://` |
| Paytm | `net.one97.paytm` | `paytmmp://` |
| CRED | `com.dreamplug.androidapp` | `credpay://` |
| BHIM | `in.org.npci.upiapp` | `bhim://` |

## 11. Architecture

Business logic is plain TypeScript with no React, Expo or Drizzle imports, so it runs in unit tests and on web unchanged. Phone features and storage sit behind small interfaces.

```
app/                         Expo Router routes. Thin: read params, render a feature screen.
drizzle/                     Generated SQL migrations
src/
  domain/                    Pure TS
    money.ts                 paise helpers, formatINR, parseAmountInput
    ledger.ts                balance, spentInPeriod, createHold, confirm, cancel
    cycle.ts                 periodKey, runCycle
    upiQr.ts                 parseUpiQr
    categories.ts            code-to-tag table, suggestWallet
    sms/parse.ts             parseBankSms
    sms/match.ts             matchSmsToHolds, autoConfirmExpired
  data/
    schema.ts                Drizzle tables (section 3)
    db.ts                    open database, run migrations
    repos/                   interfaces: WalletRepo, EntryRepo, MerchantRepo, PaymentSignalsRepo, SettingsRepo
    sqlite/                  Drizzle implementations
    memory/                  in-memory implementations for tests and web fallback
  platform/                  Each folder: index.ts (interface), *.native.ts, *.web.ts
    scanner/                 camera view, decodeFromImage(uri)
    upiLauncher/             isInstalled(app), open(app)
    sharer/                  shareImage(uri), shareFile(uri)
    qrImage/                 renderQrToFile(text)
    sms/                     readSince(time); fake reader with simulate() on web
    haptics/                 selection(), impact(level), notify(kind)
    clock/                   now(); fake clock in tests
  services/                  Use cases that tie domain + repos + platform
    payments.ts              startPayment, cancelPayment
    smsSync.ts               scanAndMatch (runs on foreground and the 5 s poll)
    cycleSync.ts             runCycle and save
  store/                     Zustand: UI state and cached reads, calls services
  ui/                        Reusable, presentational. Props in, callbacks out.
    theme/                   tokens, motion, ThemeProvider, useTheme
    Button, IconButton, Chip, SegmentedControl, Toggle, AmountInput, AmountText,
    ProgressBar, Card, WalletCard, EntryRow, ListSection, FilterBar, DateRangePicker,
    PendingBanner, Sheet, Toast, EmptyState, ErrorState, WalletForm, PressableScale
  features/                  Screens composed from ui/ + store
    onboarding/ home/ scan/ pay/ wallet/ entry/ review/ settings/ expense/
```

### Rules

- `ui/` components never read the store or call platform code.
- `features/` screens connect the store to `ui/`.
- Domain functions take state and time as parameters. No `Date.now()` inside.
- Platform code only through `src/platform/*/index.ts`. Storage only through `src/data/repos`.

### Libraries

| Need | Library | Expo Go | Web |
|------|---------|---------|-----|
| Routing | `expo-router` | Yes | Yes |
| Database | `expo-sqlite`, `drizzle-orm`, `drizzle-kit` (dev) | Yes | Alpha, or memory fallback |
| State | `zustand` | Yes | Yes |
| Camera scan, decode from image | `expo-camera` (`CameraView`, `scanFromURLAsync`) | Yes | Check at scaffold, UPI link field fallback |
| Pick image | `expo-image-picker` | Yes | Yes |
| QR render and capture | `react-native-qrcode-svg`, `react-native-svg`, `react-native-view-shot` | Yes | Yes |
| Share, files | `expo-sharing`, `expo-file-system` | Yes | Partial |
| Open UPI app | `expo-intent-launcher`, `Linking` | Yes | Message only |
| SMS | Local Expo module `modules/sms-inbox` | No | No |
| IDs | `expo-crypto` `randomUUID` | Yes | Yes |
| Animation | `react-native-reanimated` | Yes | Yes |
| Gestures, sheets | `react-native-gesture-handler`, `@gorhom/bottom-sheet` | Yes | Yes |
| Haptics | `expo-haptics` | Yes | No-op |
| Blur | `expo-blur` | Yes | Partial |
| Date picker | `react-native-ui-datepicker` | Yes | Yes |
| Tests | `jest-expo`, `@testing-library/react-native` | | |

## 12. Edge cases

- Two pending payments with the same amount and no UPI ID in the SMS: the oldest is confirmed first. The second waits for its own SMS.
- App closed during payment: the pending debit stays. The next open runs the SMS scan and the 30-minute auto-confirm.
- SMS arrives after the payment was auto-confirmed or marked as paid by hand: if it fits rules 1 to 4 for that entry, the entry's verification upgrades to `sms`. Otherwise it goes to To review.
- Same SMS read twice: skipped by `payment_signals.id` and the unique `upi_ref`.
- Clock moved backwards: `runCycle` never removes entries.
- Wallet archived with merchant memory: suggestion skipped.
- Manual expense dated last month: not allowed in MVP.
- Database write fails: show an error banner with retry. Never drop an entry silently.
- Outside-payment card, bapp payment pending with a different amount: no card (rule 4). The SMS goes to To review, and the pending payment auto-confirms after 30 minutes as usual.
- Outside-payment card, bapp opened before you choose: the SMS is saved for To review. Your later choice still applies at the next scan.
- Outside-payment card, chosen wallet archived before the scan: the choice is ignored and the SMS follows rules 2 and 3.
- Outside-payment card, app force-stopped: Android delivers no SMS to it until you open it once.
- Notification and SMS for one payment: one entry, one card (section 5, duplicate rule).
- Notification, SMS and bank email for one payment: one entry, whichever arrives first and however late the email is fetched (signal time).
- Two equal payments within 10 minutes with no references: each SMS pairs with one notification, oldest first.
- A UPI app updates its notification ("Processing", then "Paid"): one signal, from the version that parses.
- Notification listener disconnected (force stop): no notifications until bapp opens, which asks Android to reconnect it. SMS still work.
- A notification with no UPI ID and a name you assigned before: memory by name places it.
- Bank email arrives 2 hours after a payment started in bapp: the payment auto-confirmed at 30 minutes as Not verified. The email matches by signal time and raises verification to `email`.
- Bank email found by the night schedule, signal time 90 minutes ago: stale debit, no card. Merchant memory or brand places it, else To review.
- Same bank alert in both connected mailboxes: one signal.
- Gmail notification arrives 1 minute after a scheduled fetch: the fetch runs when the 2-minute gap ends.
- A scheduled run whose JS never starts (task not found): nothing fetched; the next run 30 minutes or 2 hours later tries again. The log shows "Background task not found".
- Pending payment and bapp closed 1 minute after return: the +2, +5 and +10 follow-ups do not run. The schedule or a Gmail notification finds the email.
- bapp opened and closed five times in 3 minutes: at most one fetch, and none if the last fetch was under 10 minutes ago.
- Debit from an account you ignored: dropped, no card, not in To review.
- Debit with no account number and two tracked accounts at that bank: To review.
- Gmail consent revoked: that mailbox stops; the other mailbox and SMS keep working.
- Daily fuse reached: no fetch until midnight. SMS and notifications still work.
- A bank changes its email format: those alerts count as unreadable and the Payment detection screen shows the count.
- The same unreadable alert read again (the overlap window, or a restart that lost fetch state): counted once, by its mailbox and message id.
- Reset app while a fetch is running: the fetch ends first, then the reset clears what it found.

## 13. Build order

| Phase | Scope | Done when |
|-------|-------|-----------|
| P0 | Scaffold Expo, TypeScript strict, Expo Router. Theme, motion and haptics tokens. Drizzle schema and first migration. Repos (SQLite and memory). Domain modules with unit tests: money, ledger, cycle, upiQr, categories, sms parse, sms match. | Web shows a themed empty Home. Domain tests pass. |
| P1 | Onboarding, Home, Wallet detail with filters, Add expense, Edit wallet, Entry detail. | Create wallets, see the first credit, add expenses, filter entries by direction and date. |
| P2 | Scan (camera, gallery, UPI link field), Pay, not-enough sheet, launch UPI app, share QR, pending banner, SMS matcher with the web "Simulate bank SMS" panel, 30-minute auto-confirm, To review. | On web: enter a UPI link, pay, simulate an SMS, see it confirm with a toast. |
| P3 | Settings, export, reset, archive and restore. | All settings rows work. |
| P4 | EAS custom Android build with real SMS. Tune the parser with your bank's SMS. | The flow works on your phone end to end. |
| P5 | Bank email: connected mailboxes, supported-bank parsers, tracked accounts, fetch triggers and limits, wallet card freshness (`.scratch/bank-email/spec.md`). Google verification. | On a phone: a ₹100 GPay payment with no SMS reaches the right wallet from its bank email. |
| Later | Supabase sync, widgets, analytics, quarterly and half-yearly periods, iOS, Outlook. | |

## 14. Open questions

1. Confirm or change assumed defaults A1 to A12.
2. Send 3 or 4 of your bank's UPI debit SMS (account digits masked) for parser tests.
3. P4 needs Expo's cloud build (EAS). That needs a free Expo account that you create, and an Android phone.
4. Answered by spike 06 on 2026-12-14 (Android API 37): yes to both. `AuthorizationRequest` with `setAccount` returns a `gmail.readonly` token for the chosen account. A WorkManager worker in a cold process gets a token with no UI from `getAuthorizationClient(applicationContext)`, including a new one from Google after `clearToken`. Not measured: token lifetime (Google says one hour) and job delays on Xiaomi, Oppo, Vivo and OnePlus.
5. Send masked debit alert emails from each bank you use, for parser tests.
6. Gmail `from:bank.in`: does it match any sender under `.bank.in`? Google's docs are silent. Check on a real inbox (ticket 19 phone checklist); if not, set `senderDomainSearch` to false in `src/repositories/mail/gmail.ts`.
