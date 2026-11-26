import type { ParsedDebitSms } from '@/types/payments';

import { isBankSender, parseBankSms } from './sms-parse';

const AT = '2026-12-20T04:31:00.000Z';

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

const debit = (over: Partial<ParsedDebitSms>): ParsedDebitSms => ({ amount: 20000, payeeUpiId: null, payeeName: null, upiRef: null, ...over });

// SPEC.md section 5, parsing. Sample SMS are realistic bank formats with account digits masked.
describe('parseBankSms', () => {
  it.each<{ case: string; sender: string; body: string; expected: ParsedDebitSms | null }>([
    {
      case: 'HDFC multi-line "Sent" format: name and reference, no UPI ID',
      sender: 'AX-HDFCBK',
      body: 'Sent Rs.200.00\nFrom HDFC Bank A/C *1234\nTo SHARMA TEA STALL\nOn 20/12/26\nRef 612345678901\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
      expected: debit({ payeeName: 'SHARMA TEA STALL', upiRef: '612345678901' }),
    },
    {
      case: 'HDFC older "debited ... to VPA" format: UPI ID and reference, no name',
      sender: 'VM-HDFCBK',
      body: 'Rs.200.00 debited from a/c **1234 on 20-12-26 to VPA tea@okaxis(UPI Ref No 612345678901). Not you? Call on 18002586161 to report',
      expected: debit({ payeeUpiId: 'tea@okaxis', upiRef: '612345678901' }),
    },
    {
      case: 'ICICI: commas and paise, payee before "credited"',
      sender: 'JD-ICICIT-S',
      body: 'ICICI Bank Acct XX123 debited for Rs 1,250.50 on 20-Dec-26; SHARMA TEA credited. UPI:612345678902. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.',
      expected: debit({ amount: 125050, payeeName: 'SHARMA TEA', upiRef: '612345678902' }),
    },
    {
      case: 'SBI: amount without a currency mark, payee after "trf to"',
      sender: 'BZ-SBIUPI',
      body: 'Dear UPI user A/C X1234 debited by 200.0 on date 20Dec26 trf to SHARMA TEA Refno 612345678903. If not u? call 1800111109. -SBI',
      expected: debit({ payeeName: 'SHARMA TEA', upiRef: '612345678903' }),
    },
    {
      case: 'Axis: INR, payee in the UPI/P2M path, 12-digit phone number is not the reference',
      sender: 'AX-AXISBK',
      body: 'INR 499.00 debited\nA/c no. XX1234\n20-12-26, 10:00:01\nUPI/P2M/612345678904/SHARMA TEA STALL\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
      expected: debit({ amount: 49900, payeeName: 'SHARMA TEA STALL', upiRef: '612345678904' }),
    },
    {
      case: 'Kotak: thousands comma, UPI ID, reference',
      sender: 'AD-KOTAKB',
      body: 'Sent Rs.2,000.00 from Kotak Bank AC X1234 to tea@okaxis on 20-12-26.UPI Ref 612345678905. Not you, https://kotak.com/KBANKT/Fraud',
      expected: debit({ amount: 200000, payeeUpiId: 'tea@okaxis', upiRef: '612345678905' }),
    },
    {
      case: 'rupee sign and "paid"',
      sender: 'AX-HDFCBK',
      body: 'You paid ₹75 to Sharma Tea via UPI. Ref 612345678906',
      expected: debit({ amount: 7500, upiRef: '612345678906' }),
    },
    {
      case: '"Dr" means debit',
      sender: 'AX-FEDBNK',
      body: 'Rs 99.5 Dr from A/c XX1234 for UPI/P2A/612345678907/RAVI KUMAR',
      expected: debit({ amount: 9950, payeeName: 'RAVI KUMAR', upiRef: '612345678907' }),
    },
    {
      case: 'mixed-case UPI ID is kept as written',
      sender: 'AD-KOTAKB',
      body: 'Sent Rs.200.00 from Kotak Bank AC X1234 to Tea.Stall@OKAXIS on 20-12-26.UPI Ref 612345678905.',
      expected: debit({ payeeUpiId: 'Tea.Stall@OKAXIS', upiRef: '612345678905' }),
    },
    {
      case: 'no reference number is still a debit',
      sender: 'AX-HDFCBK',
      body: 'Rs.200.00 debited from a/c **1234 to VPA tea@okaxis via UPI.',
      expected: debit({ payeeUpiId: 'tea@okaxis' }),
    },
    {
      case: 'personal number is skipped',
      sender: '+919876543210',
      body: 'Rs.200.00 debited from a/c **1234 to VPA tea@okaxis (UPI Ref No 612345678901)',
      expected: null,
    },
    {
      case: 'HDFC credit is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.500.00 credited to HDFC Bank A/c XX1234 on 20-12-26 from VPA friend@oksbi (UPI 612345678908)',
      expected: null,
    },
    {
      case: 'ICICI credit is skipped',
      sender: 'JD-ICICIT-S',
      body: 'Dear Customer, Acct XX123 is credited with Rs 500.00 on 20-Dec-26 from FRIEND. UPI:612345678909-ICICI Bank.',
      expected: null,
    },
    {
      case: 'credit that mentions "sent" after "credited" is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.500 credited to a/c XX1234, sent by friend@oksbi via UPI. Ref 612345678910',
      expected: null,
    },
    {
      case: 'debit without UPI (ATM) is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.1500 debited from A/c XX1234 on 20-12-26 for ATM withdrawal',
      expected: null,
    },
    {
      case: 'OTP is skipped',
      sender: 'AX-HDFCBK',
      body: '482913 is the OTP to pay Rs.200.00 via UPI to tea@okaxis. Do not share it.',
      expected: null,
    },
    {
      case: 'autopay reminder ("will be debited") is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.199.00 will be debited from your A/c XX1234 on 25-12-26 for UPI Mandate to netflix@icici',
      expected: null,
    },
    {
      case: 'failed payment that says "if debited" is skipped',
      sender: 'AX-HDFCBK',
      body: 'Your UPI txn of Rs.200.00 to tea@okaxis has failed. If debited, amount will be refunded in 48 hrs. Ref 612345678901',
      expected: null,
    },
    {
      case: 'declined payment is skipped',
      sender: 'BZ-SBIUPI',
      body: 'Dear UPI user, Rs.200.00 to be debited from A/C X1234 to tea@okaxis is declined. Ref no 612345678901',
      expected: null,
    },
    {
      case: 'reversal of an earlier debit is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.200.00 debited earlier for UPI Ref No 612345678901 has been reversed to your a/c **1234',
      expected: null,
    },
    {
      case: 'debit without an amount is skipped',
      sender: 'AX-HDFCBK',
      body: 'Your A/c XX1234 is debited via UPI. Ref 612345678901',
      expected: null,
    },
    {
      case: 'zero amount is skipped',
      sender: 'AX-HDFCBK',
      body: 'Rs.0.00 debited from a/c **1234 via UPI. Ref 612345678901',
      expected: null,
    },
    {
      case: 'empty body is skipped',
      sender: 'AX-HDFCBK',
      body: '',
      expected: null,
    },
  ])('$case', ({ sender, body, expected }) => {
    expect(parseBankSms(sender, body, AT)).toEqual(expected);
  });
});
