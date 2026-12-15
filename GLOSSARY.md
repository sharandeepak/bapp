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

**Wallet card**:
The small card bapp shows over other apps to place an outside payment in a wallet.
_Avoid_: Overlay, popup, outside-payment card

**Overlay**:
The short message bapp shows while handing off to a UPI app ("Opening GPay with ₹200 filled in").
_Avoid_: Using it for the wallet card

**Stale debit**:
An outside payment whose signal time is more than 10 minutes old when bapp learns of it. It never opens a wallet card.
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
The one fetch a day per mailbox that searches every supported bank, not only banks with tracked or undecided accounts, and counts alerts from unsupported banks. A mailbox's first sync is its discovery for that day.
_Avoid_: Full scan, deep sync

**Unsupported bank**:
A bank whose alerts reach the mailbox but which has no bank profile yet. Its alerts are counted from their sender alone; bapp reads one only when the user taps Share sample.
_Avoid_: Unknown bank (when the bank is named), unreadable bank

**Masked sample**:
The one part of an unreadable alert bapp keeps: the bank's sender address, subject and body with every digit replaced by `#`. Shared only when the user taps Share sample.
_Avoid_: Raw sample, email copy
