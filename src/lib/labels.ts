// Pure display labels for dates and references, in the device's time zone. Every layer may use them.
// Formats follow design/README.md: "10:24 am, 26 Nov", "Today", "Resets 1 Dec", "Show 10 – 20 Nov".

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const DASH = '–';

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parts = (day: string) => day.split('-').map(Number) as [number, number, number];

/** "10:24 am, 26 Nov" for an ISO time. */
export function timeMeta(iso: string): string {
  const date = new Date(iso);
  const hours = date.getHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${pad(date.getMinutes())} ${hours < 12 ? 'am' : 'pm'}, ${date.getDate()} ${SHORT[date.getMonth()]}`;
}

/** "9:00 am" for a local time "09:00". */
export function clockTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 === 0 ? 12 : hours % 12}:${pad(minutes)} ${hours < 12 ? 'am' : 'pm'}`;
}

/** "Fri" for a local day key. */
export function weekdayName(day: string): string {
  const [y, m, d] = parts(day);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(y, m - 1, d).getDay()];
}

/** "Fri 20 Nov". */
export const weekdayDay = (day: string) => `${weekdayName(day)} ${shortDay(day)}`;

/** "20 Nov" for a local day key "2026-11-20". */
export function shortDay(day: string): string {
  const [, month, date] = parts(day);
  return `${date} ${SHORT[month - 1]}`;
}

/** "Today", "Yesterday", "24 Nov", or "20 Dec 2025" outside today's year. */
export function dayHeading(day: string, today: string): string {
  if (day === today) return 'Today';
  const [y, m, d] = parts(today);
  if (day === keyOf(new Date(y, m - 1, d - 1))) return 'Yesterday';
  return day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : `${shortDay(day)} ${day.slice(0, 4)}`;
}

/** "1 Dec": the local date of an ISO time, for "Resets 1 Dec" and "Applies from 1 Jan". */
export function shortDateOf(iso: string): string {
  return shortDay(keyOf(new Date(iso)));
}

/** "November" for "2026-11". */
export function monthName(monthKey: string): string {
  return MONTHS[Number(monthKey.slice(5, 7)) - 1];
}

/** "November 2026" for "2026-11". */
export function monthYear(monthKey: string): string {
  return `${monthName(monthKey)} ${monthKey.slice(0, 4)}`;
}

/** "10 – 20 Nov", "28 Oct – 3 Nov", "28 Dec 2025 – 3 Jan 2026", or "10 Nov" for one day. */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return shortDay(from);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${shortDay(from)} ${from.slice(0, 4)} ${DASH} ${shortDay(to)} ${to.slice(0, 4)}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${parts(from)[2]} ${DASH} ${shortDay(to)}`;
  return `${shortDay(from)} ${DASH} ${shortDay(to)}`;
}

/** Home greeting by local hour: morning from 5, afternoon from 12, evening from 17. */
export function greetingFor(iso: string): string {
  const hour = new Date(iso).getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Local day keys from the 1st of `today`'s month up to `today`, oldest first. */
export function daysUpTo(today: string): string[] {
  const [y, m, d] = parts(today);
  return Array.from({ length: d }, (_, i) => keyOf(new Date(y, m - 1, i + 1)));
}

/** "6024 1187 3392": digits in groups of four, for a UPI reference. */
export function spaceDigits(ref: string): string {
  return ref.replace(/(.{4})(?=.)/g, '$1 ');
}
