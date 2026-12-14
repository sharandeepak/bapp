import { isBankSender } from './sms-parse';

// SPEC.md section 5, parsing: the sender must look like a bank sender ID.
describe('isBankSender', () => {
  it.each<{ case: string; sender: string; expected: boolean }>([
    { case: 'HDFC header', sender: 'AX-HDFCBK', expected: true },
    { case: 'ICICI header with the -S suffix', sender: 'JD-ICICIT-S', expected: true },
    { case: 'SBI UPI header', sender: 'BZ-SBIUPI', expected: true },
    { case: 'lower-case header', sender: 'ad-kotakb', expected: true },
    { case: 'surrounding spaces', sender: ' VM-HDFCBK ', expected: true },
    { case: 'personal number with country code', sender: '+919876543210', expected: false },
    { case: 'personal number', sender: '9876543210', expected: false },
    { case: 'saved contact name', sender: 'Ravi', expected: false },
    { case: 'empty', sender: '', expected: false },
    { case: 'header without the operator prefix', sender: 'HDFCBK', expected: false },
  ])('$case', ({ sender, expected }) => {
    expect(isBankSender(sender)).toBe(expected);
  });
});

// parseBankSms runs on the rows of modules/sms-inbox/contract/card-rules.json (card-contract.test.ts),
// which DebitSms.kt runs too.

// parseSmsAccount runs on the smsAccount rows of card-rules.json (card-contract.test.ts), which
// the card's Kotlin copy runs too.
