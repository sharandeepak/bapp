import { SAMPLE_PAYMENTS } from '@/repositories/sms-inbox/samples';
import type { MailMessage } from '@/types/mail';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The made-up month of `sampleSms`, as the bank's emails for the same payments, so a development
 * build shows one payment told twice counted once.
 */
export function sampleEmails(now: string): MailMessage[] {
  return SAMPLE_PAYMENTS.map(([payee, rupees, daysAgo], i) => {
    const receivedAt = new Date(Date.parse(now) - daysAgo * 24 * 60 * 60_000);
    const day = `${pad(receivedAt.getDate())}-${pad(receivedAt.getMonth() + 1)}-${pad(receivedAt.getFullYear() % 100)}`;
    const vpa = payee.includes('@') ? payee : `${payee.toLowerCase().replace(/[^a-z]/g, '')}@hdfcbank`;
    return {
      id: `sample-${i}`,
      from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>',
      subject: 'You have done a UPI txn. Check details!',
      body: `Dear Customer,\n\nRs.${rupees}.00 has been debited from account 1234 to VPA ${vpa}${payee.includes('@') ? '' : ` ${payee}`} on ${day}. Your UPI transaction reference number is ${600000000000 + i}.\n\nWarm Regards,\nHDFC Bank`,
      sentAt: receivedAt.toISOString(),
      receivedAt: receivedAt.toISOString(),
    };
  });
}
