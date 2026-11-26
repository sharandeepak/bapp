// Pure period helpers. SPEC.md section 2: periods use the device's local time zone.
import type { PeriodKey } from '@/types/ledger';

const pad = (n: number) => String(n).padStart(2, '0');

function toDate(iso: string): Date {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a valid time: "${iso}"`);
  return date;
}

function parseKey(key: PeriodKey): [year: number, month: number] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) throw new Error(`Not a period key: "${key}"`);
  const [year, month] = key.split('-').map(Number);
  return [year, month];
}

function parseDay(day: string): [year: number, month: number, date: number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const [year, month, date] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
  const check = new Date(year, month - 1, date);
  if (!match || check.getMonth() !== month - 1 || check.getDate() !== date) throw new Error(`Not a day: "${day}"`);
  return [year, month, date];
}

/** "2026-12" for the local calendar month that contains `iso`. Throws on an invalid time. */
export function periodKeyOf(iso: string): PeriodKey {
  const date = toDate(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/** The period after `key`: "2026-12" -> "2027-01". */
export function nextPeriodKey(key: PeriodKey): PeriodKey {
  const [year, month] = parseKey(key);
  return month === 12 ? `${year + 1}-01` : `${year}-${pad(month + 1)}`;
}

/** The period before `key`: "2027-01" -> "2026-12". For "Last month" and "Last 3 months" filters. */
export function previousPeriodKey(key: PeriodKey): PeriodKey {
  const [year, month] = parseKey(key);
  return month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`;
}

/** Every period after `from` up to and including `to`, in order. Empty when `to` is not after `from`. */
export function periodsBetween(from: PeriodKey, to: PeriodKey): PeriodKey[] {
  parseKey(to);
  const keys: PeriodKey[] = [];
  for (let key = nextPeriodKey(from); key <= to; key = nextPeriodKey(key)) keys.push(key);
  return keys;
}

/** ISO 8601 UTC start of the local month `key` (inclusive bound for queries). */
export function periodStart(key: PeriodKey): string {
  const [year, month] = parseKey(key);
  return new Date(year, month - 1, 1).toISOString();
}

/** ISO 8601 UTC last millisecond of the local month `key` (inclusive bound for queries). */
export function periodEnd(key: PeriodKey): string {
  const [year, month] = parseKey(key);
  return new Date(new Date(year, month, 1).getTime() - 1).toISOString();
}

/** "2026-12-15" for the local calendar day that contains `iso`. For grouping entries by day. */
export function dayKeyOf(iso: string): string {
  const date = toDate(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ISO 8601 UTC start of the local day "2026-12-15" (inclusive bound for the custom date range). */
export function dayStart(day: string): string {
  const [year, month, date] = parseDay(day);
  return new Date(year, month - 1, date).toISOString();
}

/** ISO 8601 UTC last millisecond of the local day "2026-12-15" (inclusive bound for the custom date range). */
export function dayEnd(day: string): string {
  const [year, month, date] = parseDay(day);
  return new Date(new Date(year, month - 1, date + 1).getTime() - 1).toISOString();
}
