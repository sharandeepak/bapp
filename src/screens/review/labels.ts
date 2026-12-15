// Display labels for To review cards, in the design's format ("9:30 pm, 25 Nov").
import type { PaymentSignal } from '@/types/payments';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local time and day of an ISO time: "9:30 pm, 25 Nov". */
export function timeLabel(iso: string): string {
  const d = new Date(iso);
  const hours = d.getHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hour12}:${minutes} ${hours < 12 ? 'am' : 'pm'}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Where a bank email came from (spec story 55): "HDFC Bank · XX4321". Null for an SMS or notification. */
export function originLabel(sms: PaymentSignal): string | null {
  if (sms.source !== 'email') return null;
  return sms.accountLast4 ? `${sms.sender} · XX${sms.accountLast4}` : sms.sender;
}

/** The payee as the bank wrote it: name, else UPI ID, else the bank sender. */
export function payeeLabel(sms: PaymentSignal): string {
  return sms.payeeName ?? sms.payeeUpiId ?? sms.sender;
}
