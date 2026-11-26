import { amountInputOf, formatINR, parseAmountInput, UPI_LIMIT } from './money';

// SPEC.md section 2: paise, Indian grouping.
describe('formatINR', () => {
  it.each<{ case: string; paise: number; expected: string }>([
    { case: 'zero', paise: 0, expected: '₹0' },
    { case: 'whole rupees drop decimals', paise: 20000, expected: '₹200' },
    { case: 'paise shown with two digits', paise: 20005, expected: '₹200.05' },
    { case: 'thousand', paise: 100000, expected: '₹1,000' },
    { case: 'lakh uses Indian grouping', paise: 10000000, expected: '₹1,00,000' },
    { case: 'crore uses Indian grouping', paise: 1234567800, expected: '₹1,23,45,678' },
    { case: 'negative balance keeps the minus', paise: -6000, expected: '-₹60' },
    { case: 'negative with paise', paise: -16050, expected: '-₹160.50' },
    { case: 'one paisa', paise: 1, expected: '₹0.01' },
    { case: 'minus one paisa', paise: -1, expected: '-₹0.01' },
    { case: 'three digits take no comma', paise: 99900, expected: '₹999' },
    { case: 'UPI limit', paise: 10000000, expected: '₹1,00,000' },
  ])('$case', ({ paise, expected }) => {
    expect(formatINR(paise)).toBe(expected);
  });

  it.each<{ case: string; paise: number }>([
    { case: 'fraction of a paisa throws', paise: 100.5 },
    { case: 'NaN throws', paise: Number.NaN },
  ])('$case', ({ paise }) => {
    expect(() => formatINR(paise)).toThrow('whole paise');
  });
});

describe('parseAmountInput', () => {
  it.each<{ case: string; text: string; expected: number | null }>([
    { case: 'whole rupees', text: '200', expected: 20000 },
    { case: 'one decimal', text: '200.5', expected: 20050 },
    { case: 'two decimals', text: '200.05', expected: 20005 },
    { case: 'grouping and symbol ignored', text: '₹ 1,00,000', expected: 10000000 },
    { case: 'zero parses', text: '0', expected: 0 },
    { case: 'empty is null', text: '', expected: null },
    { case: 'three decimals is null', text: '1.234', expected: null },
    { case: 'negative is null', text: '-5', expected: null },
    { case: 'letters are null', text: '12a', expected: null },
    { case: 'trailing dot is null', text: '12.', expected: null },
    { case: 'leading dot is null', text: '.5', expected: null },
    { case: 'one paisa', text: '0.01', expected: 1 },
    { case: 'surrounding spaces are trimmed', text: ' 200 ', expected: 20000 },
    { case: 'space inside the number is null', text: '1 000', expected: null },
    { case: 'too large to hold exactly is null', text: '99999999999999999', expected: null },
  ])('$case', ({ text, expected }) => {
    expect(parseAmountInput(text)).toBe(expected);
  });

  it('UPI limit is ₹1,00,000', () => {
    expect(UPI_LIMIT).toBe(10000000);
  });
});

// SPEC.md section 2: integer paise to typed rupees, for prefilling the Edit wallet amount (F7).
describe('amountInputOf', () => {
  it.each<{ case: string; paise: number; expected: string }>([
    { case: 'zero', paise: 0, expected: '0' },
    { case: 'whole rupees drop decimals', paise: 100000, expected: '1000' },
    { case: 'paise keep two digits', paise: 100050, expected: '1000.50' },
    { case: 'one paisa', paise: 1, expected: '0.01' },
    { case: 'no grouping for a lakh', paise: 10000000, expected: '100000' },
  ])('$case', ({ paise, expected }) => {
    expect(amountInputOf(paise)).toBe(expected);
    expect(parseAmountInput(amountInputOf(paise))).toBe(paise);
  });

  it.each<{ case: string; paise: number }>([
    { case: 'negative throws', paise: -100 },
    { case: 'fraction of a paisa throws', paise: 10.5 },
  ])('$case', ({ paise }) => {
    expect(() => amountInputOf(paise)).toThrow();
  });
});
