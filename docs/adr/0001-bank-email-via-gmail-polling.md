# Publish on Play and read bank emails through on-device Gmail polling

bapp will publish on Google Play for about 10,000 users. From 1 Jan 2027 banks may stop SMS alerts for transactions of ₹500 or less (RBI/2026-27/167) but must email every transaction, and UPI apps do not notify on outgoing payments. So bank email becomes a third payment signal. The phone reads it with the restricted `gmail.readonly` scope, searching only supported bank senders, from up to two connected mailboxes. There is no server, no Pub/Sub, and no Gmail labels or filters. Keeping mail data on the device avoids running a backend and, we expect, the CASA security assessment, which Google ties to storing or sending restricted data through servers.

## Consequences

- Fetches are best effort under Android background limits. A wallet card opens in real time only when the Gmail app notifies for the bank email. Otherwise the schedule finds the debit later, and it is placed by merchant memory, by brand, or in To review.
- Google verification is repeated every year and may be refused for a budget app, so bank email stays optional. The app works on SMS and UPI notifications alone.
- Email text must never leave the phone, crash reports and logs included.

## Considered options

- Gmail push through Pub/Sub: needs a server.
- Account Aggregator: needs an RBI-regulated FIU. No personal UPI history API exists.
- UPI app notifications alone: UPI apps do not notify on outgoing payments.
- Bank SMS alone: gaps for small payments from 2027.
- Parsing the Gmail app's notification text as a signal: faster, but it depends on Gmail's notification layout and on each bank's preview text. The notification only asks for a fetch.
- Usage access or an accessibility service to fetch when a UPI app closes: usage access is poll-only and needs an always-on service. Accessibility for this purpose is a Play policy risk.
