// The in-app amount keypad (SPEC.md section 4 step 3): what each key does to the typed rupees.

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'delete';

/** Six digits hold the UPI limit, ₹1,00,000. */
const MAX_WHOLE_DIGITS = 6;
const MAX_DECIMALS = 2;

/** The text after `key`. A key that would make an amount no one can pay, such as a third decimal, changes nothing. */
export function nextAmountText(text: string, key: KeypadKey): string {
  if (key === 'delete') return text.slice(0, -1);
  if (key === '.') return text.includes('.') ? text : `${text || '0'}.`;
  const [whole, decimals] = text.split('.');
  if (decimals !== undefined) return decimals.length < MAX_DECIMALS ? text + key : text;
  if (whole === '0') return key;
  return whole.length < MAX_WHOLE_DIGITS ? text + key : text;
}
