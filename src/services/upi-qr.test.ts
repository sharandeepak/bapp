import type { ParsedQr } from '@/types/payments';

import { parseUpiQr, type QrParseResult } from './upi-qr';

const qr = (raw: string, fields: Partial<ParsedQr>): QrParseResult => ({
  ok: true,
  qr: { raw, payeeUpiId: 'tea@okaxis', payeeName: null, mcc: null, amount: null, note: null, ref: null, ...fields },
});

const SIGNED = 'upi://pay?pa=shop@ybl&pn=Big%20Shop&mc=5411&tr=TR123&am=250.00&cu=INR&sign=AbC%2B%2F%3D%3D';

// SPEC.md section 6: QR parsing
describe('parseUpiQr', () => {
  it.each<{ case: string; text: string; expected: QrParseResult }>([
    { case: 'minimal QR with only pa', text: 'upi://pay?pa=tea@okaxis', expected: qr('upi://pay?pa=tea@okaxis', {}) },
    {
      case: 'every field is read',
      text: 'upi://pay?pa=tea@okaxis&pn=Tea%20Stall&mc=5812&am=200&tn=Chai&tr=ORD1',
      expected: qr('upi://pay?pa=tea@okaxis&pn=Tea%20Stall&mc=5812&am=200&tn=Chai&tr=ORD1', { payeeName: 'Tea Stall', mcc: '5812', amount: 20000, note: 'Chai', ref: 'ORD1' }),
    },
    { case: 'scheme is case-insensitive', text: 'UPI://PAY?pa=tea@okaxis', expected: qr('UPI://PAY?pa=tea@okaxis', {}) },
    { case: 'mixed-case scheme', text: 'Upi://Pay?pa=tea@okaxis', expected: qr('Upi://Pay?pa=tea@okaxis', {}) },
    { case: 'parameter names are case-insensitive', text: 'upi://pay?PA=tea@okaxis&PN=Tea', expected: qr('upi://pay?PA=tea@okaxis&PN=Tea', { payeeName: 'Tea' }) },
    { case: 'pn plus sign is a space', text: 'upi://pay?pa=tea@okaxis&pn=Tea+Stall', expected: qr('upi://pay?pa=tea@okaxis&pn=Tea+Stall', { payeeName: 'Tea Stall' }) },
    { case: 'pn with encoded ampersand', text: 'upi://pay?pa=tea@okaxis&pn=Tea%20%26%20Snacks', expected: qr('upi://pay?pa=tea@okaxis&pn=Tea%20%26%20Snacks', { payeeName: 'Tea & Snacks' }) },
    { case: 'pn with UTF-8 bytes', text: 'upi://pay?pa=tea@okaxis&pn=%E0%A4%9A%E0%A4%BE%E0%A4%AF', expected: qr('upi://pay?pa=tea@okaxis&pn=%E0%A4%9A%E0%A4%BE%E0%A4%AF', { payeeName: 'चाय' }) },
    { case: 'malformed percent escape keeps the text', text: 'upi://pay?pa=tea@okaxis&pn=100%25%off', expected: qr('upi://pay?pa=tea@okaxis&pn=100%25%off', { payeeName: '100%25%off' }) },
    { case: 'encoded pa is decoded', text: 'upi://pay?pa=tea%40okaxis', expected: qr('upi://pay?pa=tea%40okaxis', {}) },
    { case: 'empty pn is null', text: 'upi://pay?pa=tea@okaxis&pn=', expected: qr('upi://pay?pa=tea@okaxis&pn=', {}) },
    { case: 'first repeated parameter wins', text: 'upi://pay?pa=tea@okaxis&pa=evil@ybl', expected: qr('upi://pay?pa=tea@okaxis&pa=evil@ybl', {}) },
    { case: 'raw is kept byte for byte, signature and all', text: SIGNED, expected: { ok: true, qr: { raw: SIGNED, payeeUpiId: 'shop@ybl', payeeName: 'Big Shop', mcc: '5411', amount: 25000, note: null, ref: 'TR123' } } },
    { case: 'one decimal place', text: 'upi://pay?pa=tea@okaxis&am=200.5', expected: qr('upi://pay?pa=tea@okaxis&am=200.5', { amount: 20050 }) },
    { case: 'smallest amount, 1 paisa', text: 'upi://pay?pa=tea@okaxis&am=0.01', expected: qr('upi://pay?pa=tea@okaxis&am=0.01', { amount: 1 }) },
    { case: 'zero amount leaves the amount open', text: 'upi://pay?pa=tea@okaxis&am=0.00', expected: qr('upi://pay?pa=tea@okaxis&am=0.00', {}) },
    { case: 'empty am leaves the amount open', text: 'upi://pay?pa=tea@okaxis&am=', expected: qr('upi://pay?pa=tea@okaxis&am=', {}) },
    { case: 'exactly the UPI limit is allowed', text: 'upi://pay?pa=tea@okaxis&am=100000', expected: qr('upi://pay?pa=tea@okaxis&am=100000', { amount: 10_000_000 }) },

    { case: 'empty text', text: '', expected: { ok: false, error: 'not_upi' } },
    { case: 'web link', text: 'https://example.com/pay?pa=tea@okaxis', expected: { ok: false, error: 'not_upi' } },
    { case: 'upi mandate link is not a payment', text: 'upi://mandate?pa=tea@okaxis', expected: { ok: false, error: 'not_upi' } },
    { case: 'upi://payx is not upi://pay', text: 'upi://payx?pa=tea@okaxis', expected: { ok: false, error: 'not_upi' } },
    { case: 'leading text before the scheme', text: 'scan upi://pay?pa=tea@okaxis', expected: { ok: false, error: 'not_upi' } },
    { case: 'upi://pay with no query', text: 'upi://pay', expected: { ok: false, error: 'missing_payee' } },
    { case: 'no pa', text: 'upi://pay?pn=Tea', expected: { ok: false, error: 'missing_payee' } },
    { case: 'empty pa', text: 'upi://pay?pa=&pn=Tea', expected: { ok: false, error: 'missing_payee' } },
    { case: 'blank pa', text: 'upi://pay?pa=%20%20', expected: { ok: false, error: 'missing_payee' } },
    { case: 'non-numeric amount', text: 'upi://pay?pa=tea@okaxis&am=abc', expected: { ok: false, error: 'invalid_amount' } },
    { case: 'negative amount', text: 'upi://pay?pa=tea@okaxis&am=-5', expected: { ok: false, error: 'invalid_amount' } },
    { case: 'three decimal places', text: 'upi://pay?pa=tea@okaxis&am=1.005', expected: { ok: false, error: 'invalid_amount' } },
    { case: 'exponent notation', text: 'upi://pay?pa=tea@okaxis&am=1e3', expected: { ok: false, error: 'invalid_amount' } },
    { case: 'one paisa past the UPI limit', text: 'upi://pay?pa=tea@okaxis&am=100000.01', expected: { ok: false, error: 'over_limit' } },
    { case: 'far above the UPI limit', text: 'upi://pay?pa=tea@okaxis&am=250000', expected: { ok: false, error: 'over_limit' } },
    { case: 'missing payee wins over a bad amount', text: 'upi://pay?am=abc', expected: { ok: false, error: 'missing_payee' } },
  ])('$case', ({ text, expected }) => {
    expect(parseUpiQr(text)).toEqual(expected);
  });
});
