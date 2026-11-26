// Payment and SMS types from SPEC.md sections 3, 5 and 6.
import type { Paise } from './ledger';

/** SPEC.md section 6: a parsed `upi://pay?...` QR. */
export type ParsedQr = {
  /** The scanned string, byte for byte. Rebuilding it can break a signed QR. */
  raw: string;
  payeeUpiId: string; // pa
  payeeName: string | null; // pn, URL-decoded
  mcc: string | null; // mc
  amount: Paise | null; // am; when present the amount is locked
  note: string | null; // tn
  ref: string | null; // tr
};

export type QrParseError = 'not_upi' | 'missing_payee' | 'invalid_amount' | 'over_limit';

export type MerchantMemory = {
  upiId: string; // stored lower-case
  walletId: string;
  lastName: string;
};

export type BankSmsStatus = 'matched' | 'unassigned' | 'assigned' | 'ignored';

/** A raw message from the SMS inbox. Never stored: only parsed fields are saved. */
export type InboxSms = {
  id: string; // Android SMS id
  sender: string;
  body: string;
  receivedAt: string;
};

/** SPEC.md section 5: what `parseBankSms` extracts from a debit SMS. */
export type ParsedDebitSms = {
  amount: Paise;
  payeeUpiId: string | null;
  payeeName: string | null;
  upiRef: string | null;
};

/** Row of the `bank_sms` table. */
export type BankSms = ParsedDebitSms & {
  id: string;
  receivedAt: string;
  sender: string;
  status: BankSmsStatus;
  entryId: string | null;
};
