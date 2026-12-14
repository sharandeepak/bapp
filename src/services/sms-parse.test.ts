import { isBankSender, parseSmsAccount } from './sms-parse';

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

// SPEC.md section 5, tracked accounts: the bank and account last four of a bank SMS. The bank comes
// from the sender header; the account from "A/C *1234", "a/c **1234", "AC X1234" and similar.
describe('parseSmsAccount', () => {
  it.each<{ case: string; sender: string; body: string; expected: { bankId: string | null; accountLast4: string | null } }>([
    { case: 'HDFC "Sent" format, A/C *1234', sender: 'AX-HDFCBK', body: 'Sent Rs.200.00\nFrom HDFC Bank A/C *1234\nTo SHARMA TEA STALL\nOn 20/12/26\nRef 612345678901', expected: { bankId: 'hdfc', accountLast4: '1234' } },
    { case: 'HDFC older format, a/c **5678', sender: 'VM-HDFCBK', body: 'Rs.200.00 debited from a/c **5678 on 20-12-26 to VPA tea@okaxis(UPI Ref No 612345678901).', expected: { bankId: 'hdfc', accountLast4: '5678' } },
    { case: 'SBI, A/C X1234', sender: 'BZ-SBIUPI', body: 'Dear UPI user A/C X1234 debited by 200.0 on date 20Dec26 trf to SHARMA TEA Refno 612345678903.', expected: { bankId: 'sbi', accountLast4: '1234' } },
    { case: 'Axis, A/c no. XX1234', sender: 'AX-AXISBK', body: 'INR 499.00 debited\nA/c no. XX1234\n20-12-26, 10:00:01\nUPI/P2M/612345678904/SHARMA TEA STALL', expected: { bankId: 'axis', accountLast4: '1234' } },
    { case: 'Kotak, AC X1234', sender: 'AD-KOTAKB', body: 'Sent Rs.2,000.00 from Kotak Bank AC X1234 to tea@okaxis on 20-12-26.UPI Ref 612345678905.', expected: { bankId: 'kotak', accountLast4: '1234' } },
    { case: 'Federal, A/c XX9876', sender: 'AX-FEDBNK', body: 'Rs 99.5 Dr from A/c XX9876 for UPI/P2A/612345678907/RAVI KUMAR', expected: { bankId: 'federal', accountLast4: '9876' } },
    { case: 'ICICI with the -S suffix shows three digits: no account', sender: 'JD-ICICIT-S', body: 'ICICI Bank Acct XX123 debited for Rs 1,250.50 on 20-Dec-26; SHARMA TEA credited. UPI:612345678902.', expected: { bankId: 'icici', accountLast4: null } },
    { case: 'ICICI with four digits', sender: 'JD-ICICIB', body: 'ICICI Bank Acct XX4321 debited for Rs 120.00 on 20-Dec-26; TEA credited. UPI:612345678902.', expected: { bankId: 'icici', accountLast4: '4321' } },
    { case: 'a long masked number keeps its last four', sender: 'AX-HDFCBK', body: 'Rs.200.00 debited from A/c XXXXXXXX004321 via UPI. Ref 612345678901', expected: { bankId: 'hdfc', accountLast4: '4321' } },
    { case: '"account ending 1234"', sender: 'AX-HDFCBK', body: 'Rs.200.00 debited from your account ending 1234 via UPI. Ref 612345678901', expected: { bankId: 'hdfc', accountLast4: '1234' } },
    { case: 'no account in the text', sender: 'AX-HDFCBK', body: 'You paid ₹75 to Sharma Tea via UPI. Ref 612345678906', expected: { bankId: 'hdfc', accountLast4: null } },
    { case: 'a 12-digit reference is not an account', sender: 'AX-HDFCBK', body: 'Rs.75 debited via UPI Ref 612345678906 to tea@okaxis', expected: { bankId: 'hdfc', accountLast4: null } },
    { case: 'lower-case header with surrounding spaces', sender: ' vm-hdfcbk ', body: 'Rs.200.00 debited from a/c **1234 via UPI.', expected: { bankId: 'hdfc', accountLast4: '1234' } },
    { case: 'an unknown bank header: account kept, no bank', sender: 'AX-ZZBANK', body: 'Rs.200.00 debited from a/c **1234 via UPI.', expected: { bankId: null, accountLast4: '1234' } },
    { case: 'a personal number: no bank', sender: '+919876543210', body: 'Rs.200.00 debited from a/c **1234 via UPI.', expected: { bankId: null, accountLast4: '1234' } },
  ])('$case', ({ sender, body, expected }) => {
    expect(parseSmsAccount(sender, body)).toEqual(expected);
  });
});
