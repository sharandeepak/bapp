// Ticket 17, faster email detection: whether a Gmail app notification's sender name names a
// supported bank. The notification listener matches on the phone, so this has a Kotlin copy
// (modules/sms-inbox/.../GmailSenderMatch.kt). Both run the rows in
// modules/sms-inbox/contract/gmail-senders.json. Only the sender name is ever passed in.

/** Lower case, every run of characters that are not letters or digits as one space, trimmed. */
export function senderKey(text: string): string {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{Nd}]+/u)
    .filter((word) => word.length > 0)
    .join(' ');
}

/**
 * Whether a Gmail notification's sender name holds one of `names` as whole words, case and
 * punctuation aside: "HDFC Bank InstaAlerts" holds "HDFC Bank", "MyHDFC Bank" does not.
 */
export function senderMatches(title: string | null, names: readonly string[]): boolean {
  if (title === null) return false;
  const sender = ` ${senderKey(title)} `;
  return names.some((name) => {
    const key = senderKey(name);
    return key.length > 0 && sender.includes(` ${key} `);
  });
}
