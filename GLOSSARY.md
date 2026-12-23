# bapp

A personal budget ledger that splits UPI spending into category wallets. It holds no money; it records spends it learns about from the bank and from payments started in the app.

## Payments and signals

**Payment signal**:
One report that money left a tracked account: a bank SMS, a UPI app notification or a bank email. Several signals can describe the same payment.
_Avoid_: Transaction, alert, message

**Signal source**:
Where a payment signal came from: bank SMS, UPI notification or bank email.
_Avoid_: Channel, provider

**Bank email**:
A debit alert email the bank sends for a transaction on a tracked account.
_Avoid_: Mail alert, transaction email

**Signal time**:
When the payment happened, as the signal states it. For a bank email, the transaction time printed in it, else the time the bank sent it. Never the time bapp read it.
_Avoid_: Received time, fetch time

**Tracked account**:
A bank account, named by bank and last four digits, whose debits the user chose to count.
_Avoid_: Linked account, source account

**Supported bank**:
A bank whose bank emails bapp knows how to find and read.
_Avoid_: Integrated bank, partner bank

**Beta bank**:
A bank whose bank emails bapp reads before a real sample proved their address and wording. Its emails can confirm a payment started in bapp; any other debit waits in To review.
_Avoid_: Unsupported bank, experimental bank

**Pending payment**:
A payment started in bapp that holds its amount until a signal confirms it or 30 minutes pass.
_Avoid_: Hold (in user-facing text), in-flight payment

**Auto-confirm**:
Counting a pending payment as spent when no signal arrives within 30 minutes. It is marked Not verified until a later signal arrives. It never chooses a wallet.
_Avoid_: Auto-assign, timeout

**Outside payment**:
A payment made in a UPI app without starting in bapp, known only from its signals.
_Avoid_: External payment, untracked payment

## Choosing a wallet

**Suggested wallet**:
The wallet bapp selects before the user picks, from the shop's name, the QR's category code or a shop-type word. There is none when none is known; "Other" is never one.
_Avoid_: Default wallet, remembered wallet

**Payee clue**:
What bapp knows about who was paid: the name, the UPI ID and, for a QR, its category code.
_Avoid_: Merchant info, payee data

**Shop list**:
The shop names and shop-type words that ship with bapp, by category. A shop's name makes bapp sure of the category.
_Avoid_: Brand database, merchant database

**Shop-type word**:
A word in a payee's name that says what it sells, such as "tea" or "medicals". It is a guess: it preselects a wallet and never adds a payment.
_Avoid_: Keyword, brand word

**Wallet card**:
The small card bapp shows over other apps to place an outside payment in a wallet. It works through the card queue one debit at a time.
_Avoid_: Overlay, popup, outside-payment card

**Card queue**:
The outside payments waiting on the wallet card, oldest first. The card shows the head with "1 of 3"; Add or Not a spend moves to the next; closing the card empties the queue.
_Avoid_: Card stack, backlog

**Overlay**:
The short message bapp shows while handing off to a UPI app ("Scan the QR again in Paytm and pay ₹200").
_Avoid_: Using it for the wallet card

**Stale debit**:
An outside payment too old for the wallet card when bapp learns of it: a bank SMS or UPI notification more than 10 minutes old, a bank email more than 24 hours old. It goes to its shop's wallet when bapp is sure of the shop, else To review.
_Avoid_: Late payment, old transaction

**Held debit**:
A debit from an account the user has not answered "Track its debits?" for. It is counted nowhere until Track places it as a stale debit or Ignore drops it.
_Avoid_: Pending debit, parked signal

**To review**:
The list of outside payments bapp could not place in a wallet on its own.
_Avoid_: Inbox, unassigned list

## Reading bank email

**Connected mailbox**:
An email account the user allowed bapp to search for bank emails. A user has at most two.
_Avoid_: Linked Gmail, inbox, email account

**Fetch**:
One search of the mailbox for new bank emails, and reading the ones it finds.
_Avoid_: Sync, poll, scan (scan is the SMS and notification read)

**Fetch trigger**:
An event that asks for a fetch: the schedule, opening bapp, the Refresh button, or a sign that a payment just happened.
_Avoid_: Hook, wake-up

**Daily fuse**:
The most mail-reading a device may do in one day. Reaching it stops fetches until local midnight. It guards against faults, not normal use.
_Avoid_: Daily limit, quota, rate limit (that is Google's)

**Unreadable alert**:
An email from a supported bank's sender that looks like a debit alert, but whose fields the parser cannot find, usually because the bank changed its template. Counted per bank, never placed.
_Avoid_: Failed email, parse error, broken email

**Daily discovery**:
The one fetch a day per mailbox that searches every supported and beta bank, not only banks with tracked or undecided accounts, and counts alerts from unsupported banks. A mailbox's first sync is its discovery for that day.
_Avoid_: Full scan, deep sync

**Unsupported bank**:
A bank whose alerts reach the mailbox but which has no bank profile yet. Its alerts are counted from their sender alone; bapp reads one only when the user taps Share sample.
_Avoid_: Unknown bank (when the bank is named), unreadable bank

**Masked sample**:
The one part of an unreadable alert bapp keeps: the bank's sender address, subject and body with every digit replaced by `#`. Shared only when the user taps Share sample.
_Avoid_: Raw sample, email copy

## Subscriptions

**Subscription**:
A plan that charges the user again and again on a cycle (weekly to yearly), tracked so bapp can remind before each charge. Its charges are ordinary debits in a wallet.
_Avoid_: Recurring payment, membership, plan (alone)

**Free trial**:
A subscription in its trial state. It charges first on its trial end date, at its price after the trial.
_Avoid_: Trial subscription, free plan

**Charge date**:
The local date the next charge of a subscription is due. For a free trial, the trial end date.
_Avoid_: Renewal date, due date, billing date

**Mandate**:
A UPI AutoPay permission the user gave a merchant to debit their account on a schedule. Revoking it stops future debits but does not cancel the plan with the merchant.
_Avoid_: AutoPay (alone), e-mandate, standing instruction

**Pre-debit notice**:
The message a bank must send at least 24 hours before a mandate debit, naming the merchant, amount, date and mandate reference (RBI E-mandate Framework 2026).
_Avoid_: Pre-debit alert, upcoming debit SMS

**Mandate notice**:
A message bapp reads that reports a mandate created, a pre-debit notice, or a mandate revoked. It is not a payment signal: no money has moved. bapp does not read them yet.
_Avoid_: Mandate signal, mandate alert

**Subscription find**:
A mandate notice for a merchant with no subscription, waiting for the user to say Track it or Not a subscription. Not built yet: subscriptions are added by hand.
_Avoid_: Detected subscription, suggestion

**Linked charge**:
A debit entry joined to the subscription it paid for.
_Avoid_: Subscription payment, matched charge

**Expected charge**:
A debit bapp writes as Not verified when no linked charge arrives within 3 days after a charge date. A later bank signal upgrades it.
_Avoid_: Assumed charge, auto charge

**Reminder**:
A phone notification before a charge date, asking Keep it or I cancelled it.
_Avoid_: Alert, nudge

**Repeat reminder**:
The reminder bapp sends each morning after the first one, until the user answers or the charge date comes.
_Avoid_: Nag, follow-up

**Final reminder**:
The last reminder before a charge. It rings as an alarm for a free trial or a charge at or above the alarm threshold.
_Avoid_: Alarm (alone), last call

**Calendar backup**:
An event per charge in a phone calendar the user picked, with the same reminders, so the calendar app warns even when bapp cannot run.
_Avoid_: Calendar sync, Google Calendar integration

**Reminder health**:
Whether reminders can fire: notification permission, the Alarms & reminders permission and battery optimisation.
_Avoid_: Reminder status, notification health

## Saving

**Savings goal**:
The one thing the user is saving for: a name, what it costs, and how much they set free for it each month. It is a promise kept by smaller wallets; bapp holds no money for it.
_Avoid_: Savings account, pot, jar

**Set free**:
Money taken out of the monthly wallets for the savings goal. "₹1,200 set free a month."
_Avoid_: Saved (nothing has been saved yet), cut, reduced

**Spending source**:
A place bapp can read the last 30 days of payments from: bank SMS or Gmail. A signal source tells of new payments; a spending source is read once, for the picture.
_Avoid_: Integration, provider

**Spending picture**:
The last 30 days of payments added up by shop and category. It is shown and thrown away, never added to a wallet.
_Avoid_: Report, history
