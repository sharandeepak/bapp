import type { ParsedQr } from '@/types/payments';

import { parseUpiQr, prefillQrText, prefillQuery, type QrParseResult } from './upi-qr';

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

// SPEC.md section 4, "Prefilled": the query handed to the UPI app with the amount filled in
describe('prefillQuery', () => {
  it.each<{ case: string; raw: string; amount: number; note: string; expected: string | null }>([
    { case: 'adds the amount and currency', raw: 'upi://pay?pa=tea@okaxis&pn=Tea%20Stall', amount: 20000, note: '', expected: 'pa=tea@okaxis&pn=Tea%20Stall&am=200.00&cu=INR' },
    { case: 'paise keep two decimals', raw: 'upi://pay?pa=tea@okaxis', amount: 20050, note: '', expected: 'pa=tea@okaxis&am=200.50&cu=INR' },
    { case: 'smallest amount, 1 paisa', raw: 'upi://pay?pa=tea@okaxis', amount: 1, note: '', expected: 'pa=tea@okaxis&am=0.01&cu=INR' },
    { case: 'exactly the UPI limit', raw: 'upi://pay?pa=tea@okaxis', amount: 10_000_000, note: '', expected: 'pa=tea@okaxis&am=100000.00&cu=INR' },
    { case: 'empty am is filled in place', raw: 'upi://pay?pa=tea@okaxis&am=&cu=INR', amount: 5000, note: '', expected: 'pa=tea@okaxis&am=50.00&cu=INR' },
    { case: 'zero am is filled in place', raw: 'upi://pay?pa=tea@okaxis&am=0.00', amount: 5000, note: '', expected: 'pa=tea@okaxis&am=50.00&cu=INR' },
    { case: 'upper-case AM is replaced, not doubled', raw: 'upi://pay?pa=tea@okaxis&AM=0', amount: 5000, note: '', expected: 'pa=tea@okaxis&AM=50.00&cu=INR' },
    { case: 'shop-set amount keeps the signed QR byte for byte', raw: 'upi://pay?pa=shop@ybl&am=250.00&cu=INR&sign=AbC%2B%2F%3D%3D', amount: 25000, note: '', expected: 'pa=shop@ybl&am=250.00&cu=INR&sign=AbC%2B%2F%3D%3D' },
    { case: 'shop-set amount in another format is kept', raw: 'upi://pay?pa=shop@ybl&am=250', amount: 25000, note: '', expected: 'pa=shop@ybl&am=250&cu=INR' },
    { case: 'existing currency is kept', raw: 'upi://pay?pa=tea@okaxis&CU=INR', amount: 100, note: '', expected: 'pa=tea@okaxis&CU=INR&am=1.00' },
    { case: 'note is added, encoded', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: 'Chai & bun', expected: 'pa=tea@okaxis&am=1.00&cu=INR&tn=Chai%20%26%20bun' },
    { case: 'blank note is left out', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: '   ', expected: 'pa=tea@okaxis&am=1.00&cu=INR' },
    { case: "the shop's own note wins over ours", raw: 'upi://pay?pa=tea@okaxis&tn=Order%2042', amount: 100, note: 'Lunch', expected: 'pa=tea@okaxis&tn=Order%2042&am=1.00&cu=INR' },
    { case: 'a pair without = is kept as written', raw: 'upi://pay?pa=tea@okaxis&mode', amount: 100, note: '', expected: 'pa=tea@okaxis&mode&am=1.00&cu=INR' },
    { case: 'empty pairs are dropped', raw: 'upi://pay?pa=tea@okaxis&&pn=Tea&', amount: 100, note: '', expected: 'pa=tea@okaxis&pn=Tea&am=1.00&cu=INR' },
    { case: 'upper-case scheme', raw: 'UPI://PAY?pa=tea@okaxis', amount: 100, note: '', expected: 'pa=tea@okaxis&am=1.00&cu=INR' },
    { case: 'not a UPI link', raw: 'https://example.com/pay?pa=tea@okaxis', amount: 100, note: '', expected: null },
    { case: 'a second am is set too, so the app cannot read another amount', raw: 'upi://pay?pa=tea@okaxis&am=50.00&am=999.00', amount: 5000, note: '', expected: 'pa=tea@okaxis&am=50.00&am=50.00&cu=INR' },
    { case: 'empty tn is the shop setting none, filled in place', raw: 'upi://pay?pa=tea@okaxis&tn=&am=1.00', amount: 100, note: 'Chai', expected: 'pa=tea@okaxis&tn=Chai&am=1.00&cu=INR' },
    { case: 'blank tn is the shop setting none', raw: 'upi://pay?pa=tea@okaxis&tn=+', amount: 100, note: 'Chai', expected: 'pa=tea@okaxis&tn=Chai&am=1.00&cu=INR' },
    { case: 'upper-case TN from the shop wins over ours', raw: 'upi://pay?pa=tea@okaxis&TN=Order', amount: 100, note: 'Chai', expected: 'pa=tea@okaxis&TN=Order&am=1.00&cu=INR' },
    { case: 'empty cu is filled in place', raw: 'upi://pay?pa=tea@okaxis&cu=', amount: 100, note: '', expected: 'pa=tea@okaxis&cu=INR&am=1.00' },
    { case: 'note with plus and percent is encoded', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: '50% off + tip', expected: 'pa=tea@okaxis&am=1.00&cu=INR&tn=50%25%20off%20%2B%20tip' },
    { case: 'note with an emoji is encoded as UTF-8', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: 'Chai ☕', expected: 'pa=tea@okaxis&am=1.00&cu=INR&tn=Chai%20%E2%98%95' },
    { case: 'note cut mid-emoji drops the broken half instead of throwing', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: 'Tea \uD83D', expected: 'pa=tea@okaxis&am=1.00&cu=INR&tn=Tea' },
  ])('$case', ({ raw, amount, note, expected }) => {
    expect(prefillQuery(raw, amount, note)).toBe(expected);
  });

  it.each<{ case: string; amount: number }>([
    { case: 'zero', amount: 0 },
    { case: 'negative', amount: -100 },
    { case: 'fraction of a paisa', amount: 100.5 },
    { case: 'not a number', amount: Number.NaN },
  ])('rejects an amount that is not positive whole paise: $case', ({ amount }) => {
    expect(() => prefillQuery('upi://pay?pa=tea@okaxis', amount, '')).toThrow('Payment amount must be positive whole paise');
  });
});

// SPEC.md section 4, "Prefilled" for GPay: the QR drawn into the image sent to the app
describe('prefillQrText', () => {
  it.each<{ case: string; raw: string; amount: number; note: string; expected: { text: string; amountFilled: boolean } | null }>([
    { case: 'adds the amount to a plain QR', raw: 'upi://pay?pa=tea@okaxis&pn=Tea%20Stall', amount: 20000, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&pn=Tea%20Stall&am=200.00&cu=INR', amountFilled: true } },
    { case: 'the note goes along as tn', raw: 'upi://pay?pa=tea@okaxis', amount: 100, note: 'Chai', expected: { text: 'upi://pay?pa=tea@okaxis&am=1.00&cu=INR&tn=Chai', amountFilled: true } },
    { case: 'upper-case scheme becomes upi://pay', raw: 'UPI://PAY?pa=tea@okaxis', amount: 100, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&am=1.00&cu=INR', amountFilled: true } },
    { case: 'signed QR without an amount goes out unchanged: adding one breaks the signature', raw: 'upi://pay?pa=shop@ybl&mc=5411&sign=AbC%3D%3D', amount: 25000, note: 'Lunch', expected: { text: 'upi://pay?pa=shop@ybl&mc=5411&sign=AbC%3D%3D', amountFilled: false } },
    { case: 'signed QR with the shop-set amount goes out byte for byte', raw: 'upi://pay?pa=shop@ybl&am=250.00&sign=AbC%3D%3D', amount: 25000, note: '', expected: { text: 'upi://pay?pa=shop@ybl&am=250.00&sign=AbC%3D%3D', amountFilled: true } },
    { case: 'upper-case SIGN counts as signed', raw: 'upi://pay?pa=shop@ybl&SIGN=AbC', amount: 100, note: '', expected: { text: 'upi://pay?pa=shop@ybl&SIGN=AbC', amountFilled: false } },
    { case: 'an empty sign is not a signature', raw: 'upi://pay?pa=tea@okaxis&sign=', amount: 100, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&sign=&am=1.00&cu=INR', amountFilled: true } },
    { case: 'a bare sign with no = is not a signature', raw: 'upi://pay?pa=tea@okaxis&sign', amount: 100, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&sign&am=1.00&cu=INR', amountFilled: true } },
    { case: 'a sign of only spaces (+) is not a signature', raw: 'upi://pay?pa=tea@okaxis&sign=+%20', amount: 100, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&sign=+%20&am=1.00&cu=INR', amountFilled: true } },
    { case: 'an encoded sign name counts as signed', raw: 'upi://pay?pa=shop@ybl&%73ign=AbC', amount: 100, note: '', expected: { text: 'upi://pay?pa=shop@ybl&%73ign=AbC', amountFilled: false } },
    { case: 'a later sign pair counts even when the first is empty', raw: 'upi://pay?pa=shop@ybl&sign=&sign=AbC', amount: 100, note: '', expected: { text: 'upi://pay?pa=shop@ybl&sign=&sign=AbC', amountFilled: false } },
    { case: 'signature-like value in another pair is not a signature', raw: 'upi://pay?pa=tea@okaxis&tn=sign%3DAbC', amount: 100, note: '', expected: { text: 'upi://pay?pa=tea@okaxis&tn=sign%3DAbC&am=1.00&cu=INR', amountFilled: true } },
    { case: 'signed QR with a different shop amount reports it not filled', raw: 'upi://pay?pa=shop@ybl&am=250.00&sign=AbC', amount: 100, note: '', expected: { text: 'upi://pay?pa=shop@ybl&am=250.00&sign=AbC', amountFilled: false } },
    { case: 'not a UPI link', raw: 'https://example.com/pay?pa=tea@okaxis', amount: 100, note: '', expected: null },
  ])('$case', ({ raw, amount, note, expected }) => {
    expect(prefillQrText(raw, amount, note)).toEqual(expected);
  });

  it.each([
    { case: 'zero', amount: 0 },
    { case: 'negative', amount: -100 },
    { case: 'fractional paise', amount: 10.5 },
  ])('amount $case is an error, even for a signed QR', ({ amount }) => {
    expect(() => prefillQrText('upi://pay?pa=shop@ybl&sign=AbC', amount, '')).toThrow('Payment amount must be positive whole paise');
  });
});
