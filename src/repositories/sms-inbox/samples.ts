import type { InboxSms } from '@/types/payments';

/** Payee as an HDFC debit SMS prints it, rupees, and how many days ago. */
export const SAMPLE_PAYMENTS: readonly [string, number, number][] = [
  ['SWIGGY', 420, 1], ['BUNDL TECHNOLOGIES', 380, 6], ['Swiggy', 510, 12], ['ETERNAL LIMITED', 640, 20], ['Sharma Tea Stall', 40, 2], ['Sharma Tea Stall', 40, 9],
  ['UBER INDIA SYSTEMS', 310, 3], ['UBER INDIA SYSTEMS', 260, 15], ['HP PETROL PUMP', 1200, 11], ['NAMMA METRO', 200, 18],
  ['BLINKIT', 870, 4], ['AVENUE SUPERMARTS', 2140, 17], ['AIRTEL', 799, 8], ['BESCOM', 1460, 13],
  ['Apollo Pharmacy', 530, 10], ['AMAZON INDIA', 1899, 14], ['NETFLIX COM', 199, 19],
  ['RAHUL SHARMA', 1500, 5], ['q123456789@ybl', 260, 7],
];

/**
 * A month of made-up bank SMS for the fake reader, so onboarding's "Where it goes" and Category check
 * have something to show on web and in Expo Go. They stay out of `readSince`, so no scan ever makes one an entry.
 */
export function sampleSms(now: string): InboxSms[] {
  return SAMPLE_PAYMENTS.map(([payee, rupees, daysAgo], i) => ({
    id: `sample-${i}`,
    sender: 'AX-HDFCBK',
    body: `Sent Rs.${rupees}.00\nFrom HDFC Bank A/C *1234\nTo ${payee}\nRef ${600000000000 + i}\nNot You? SMS BLOCK UPI to 7308080808`,
    receivedAt: new Date(Date.parse(now) - daysAgo * 24 * 60 * 60_000).toISOString(),
  }));
}
