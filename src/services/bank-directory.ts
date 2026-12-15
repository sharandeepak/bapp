// .scratch/bank-email/spec.md, "Bank coverage" and "Finding banks with unknown senders": every bank on
// the coverage table, supported or not, so the daily discovery search can count and name alerts from a
// bank bapp cannot read yet. A bank is supported only when it has a profile in bank-profiles.ts with
// the same id; ticket 18 adds those profiles and reuses these ids.
//
// Domains: the bank's website host from RBI's list of bank websites
// (https://www.rbi.org.in/Scripts/BankLinks.aspx, page updated 14 December 2026), without `www.`,
// plus the domains of its known alert senders. A bank's mail domain can differ from its website
// (HDFC mails from hdfcbank.bank.in, its website is hdfc.bank.in), so both are listed when known.
// Senders: the spec's coverage table, from open-source parsers built from real mail. Every sender
// is unconfirmed until a sample proves it; senders of partners (Jupiter) and credit cards are left out.
import type { DirectoryBank } from '@/types/mail';

/** The 53 banks of the coverage table, in the table's order. */
export const BANK_DIRECTORY: readonly DirectoryBank[] = [
  // Public sector
  {
    id: 'sbi',
    name: 'State Bank of India',
    domains: ['sbi.bank.in', 'sbi.co.in'],
    senders: ['cbsalerts.sbi@alerts.sbi.bank.in', 'yonosbi@alerts.sbi.bank.in', 'cbsalerts.sbi@alerts.sbi.co.in', 'yonosbi@alerts.sbi.co.in'],
  },
  { id: 'bob', name: 'Bank of Baroda', domains: ['bankofbaroda.bank.in'], senders: ['no-reply@bankofbaroda.bank.in'] },
  { id: 'boi', name: 'Bank of India', domains: ['bankofindia.bank.in'], senders: ['hoboiomni@bankofindia.bank.in'] },
  { id: 'bom', name: 'Bank of Maharashtra', domains: ['bankofmaharashtra.bank.in'], senders: [] },
  { id: 'canara', name: 'Canara Bank', domains: ['canarabank.bank.in'], senders: [] },
  { id: 'central', name: 'Central Bank of India', domains: ['centralbank.bank.in'], senders: [] },
  { id: 'indian', name: 'Indian Bank', domains: ['indianbank.bank.in'], senders: [] },
  { id: 'iob', name: 'Indian Overseas Bank', domains: ['iob.bank.in'], senders: [] },
  { id: 'psb', name: 'Punjab & Sind Bank', domains: ['punjabandsind.bank.in'], senders: [] },
  { id: 'pnb', name: 'Punjab National Bank', domains: ['pnb.bank.in'], senders: [] },
  { id: 'uco', name: 'UCO Bank', domains: ['uco.bank.in'], senders: [] },
  {
    id: 'union',
    name: 'Union Bank of India',
    domains: ['unionbankonline.bank.in', 'unionbankofindia.bank.in'],
    senders: ['noreplyunionbankofindia@unionbankofindia.bank.in'],
  },
  // Private sector
  { id: 'hdfc', name: 'HDFC Bank', domains: ['hdfc.bank.in', 'hdfcbank.bank.in', 'hdfcbank.net'], senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'] },
  { id: 'icici', name: 'ICICI Bank', domains: ['icici.bank.in', 'icicibank.com'], senders: ['customernotification@icici.bank.in'] },
  { id: 'axis', name: 'Axis Bank', domains: ['axis.bank.in', 'axisbank.com'], senders: ['alerts@axis.bank.in', 'axisbank.alerts@axis.bank.in', 'alerts@axisbank.com'] },
  { id: 'kotak', name: 'Kotak Mahindra Bank', domains: ['kotak.bank.in', 'kotak.com'], senders: ['bankalerts@kotak.bank.in', 'bankalerts@kotak.com', 'alerts@kotak.com'] },
  {
    id: 'idfc',
    name: 'IDFC FIRST Bank',
    domains: ['idfcfirst.bank.in', 'idfcfirstbank.com'],
    senders: ['transaction.alerts@idfcfirstbank.com', 'transaction-alerts@idfcfirstbank.com'],
  },
  { id: 'indusind', name: 'IndusInd Bank', domains: ['indusind.bank.in', 'indusind.com'], senders: ['transactionalert@indusind.com', 'alerts@indusind.com'] },
  { id: 'yes', name: 'YES Bank', domains: ['yes.bank.in', 'yesbank.in'], senders: ['alerts@yes.bank.in', 'alerts@yesbank.in'] },
  { id: 'rbl', name: 'RBL Bank', domains: ['rbl.bank.in', 'rblbank.com'], senders: ['alerts@rbl.bank.in', 'rblalerts@rbl.bank.in', 'rblalerts@rblbank.com'] },
  { id: 'dcb', name: 'DCB Bank', domains: ['dcb.bank.in'], senders: ['alerts@dcb.bank.in'] },
  { id: 'federal', name: 'Federal Bank', domains: ['federal.bank.in'], senders: [] },
  { id: 'idbi', name: 'IDBI Bank', domains: ['idbi.bank.in'], senders: [] },
  { id: 'bandhan', name: 'Bandhan Bank', domains: ['bandhan.bank.in'], senders: [] },
  { id: 'csb', name: 'CSB Bank', domains: ['csb.bank.in'], senders: [] },
  { id: 'cub', name: 'City Union Bank', domains: ['cityunionbank.bank.in'], senders: [] },
  { id: 'dhanlaxmi', name: 'Dhanlaxmi Bank', domains: ['dhan.bank.in'], senders: [] },
  { id: 'jkb', name: 'Jammu & Kashmir Bank', domains: ['jkb.bank.in'], senders: [] },
  { id: 'karnataka', name: 'Karnataka Bank', domains: ['karnatakabank.bank.in'], senders: [] },
  { id: 'kvb', name: 'Karur Vysya Bank', domains: ['kvb.bank.in'], senders: [] },
  { id: 'nainital', name: 'Nainital Bank', domains: ['nainitalbank.bank.in'], senders: [] },
  { id: 'sib', name: 'South Indian Bank', domains: ['southindianbank.bank.in'], senders: [] },
  { id: 'tmb', name: 'Tamilnad Mercantile Bank', domains: ['tmb.bank.in'], senders: [] },
  // Small finance
  { id: 'au', name: 'AU Small Finance Bank', domains: ['au.bank.in'], senders: [] },
  { id: 'equitas', name: 'Equitas Small Finance Bank', domains: ['equitas.bank.in'], senders: ['esfb-alerts@equitas.bank.in'] },
  { id: 'slice', name: 'slice Small Finance Bank', domains: ['slice.bank.in'], senders: ['noreply@slice.bank.in'] },
  { id: 'capital', name: 'Capital Small Finance Bank', domains: ['capital.bank.in'], senders: [] },
  { id: 'esaf', name: 'ESAF Small Finance Bank', domains: ['esaf.bank.in'], senders: [] },
  { id: 'suryoday', name: 'Suryoday Small Finance Bank', domains: ['suryoday.bank.in'], senders: [] },
  { id: 'ujjivan', name: 'Ujjivan Small Finance Bank', domains: ['ujjivansfb.bank.in'], senders: [] },
  { id: 'utkarsh', name: 'Utkarsh Small Finance Bank', domains: ['utkarsh.bank.in'], senders: [] },
  { id: 'jana', name: 'Jana Small Finance Bank', domains: ['jana.bank.in'], senders: [] },
  { id: 'shivalik', name: 'Shivalik Small Finance Bank', domains: ['shivalik.bank.in'], senders: [] },
  { id: 'unity', name: 'Unity Small Finance Bank', domains: ['unity.bank.in'], senders: [] },
  // Payments
  { id: 'ippb', name: 'India Post Payments Bank', domains: ['ippbonline.bank.in'], senders: [] },
  { id: 'airtel', name: 'Airtel Payments Bank', domains: ['airtelpayments.bank.in'], senders: [] },
  { id: 'fino', name: 'Fino Payments Bank', domains: ['fino.bank.in'], senders: [] },
  { id: 'nsdl', name: 'NSDL Payments Bank', domains: ['nsdlpayments.bank.in'], senders: [] },
  // Foreign banks with retail savings accounts
  { id: 'dbs', name: 'DBS Bank India', domains: ['dbs.bank.in', 'dbs.com'], senders: ['digibankalerts@dbs.com', 'digibankconnect@dbs.com'] },
  { id: 'hsbc', name: 'HSBC', domains: ['hsbc.bank.in', 'mail.hsbc.co.in'], senders: ['hsbc@mail.hsbc.co.in', 'hsbc@hsbc.bank.in'] },
  { id: 'sc', name: 'Standard Chartered', domains: ['sc.bank.in'], senders: [] },
  { id: 'deutsche', name: 'Deutsche Bank', domains: ['deutsche.bank.in'], senders: [] },
  { id: 'sbm', name: 'SBM Bank India', domains: ['sbm.bank.in', 'sbmbank.co.in'], senders: ['info@sbmbank.co.in'] },
];
