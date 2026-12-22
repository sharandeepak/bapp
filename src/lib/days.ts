// Local calendar days as "YYYY-MM-DD" text. A day has no time zone, so its arithmetic runs in UTC,
// where every day is 24 hours long. Only `atTime` turns a day into a moment, in the phone's zone.
const DAY_MS = 86_400_000;
const utcOf = (day: string) => Date.parse(`${day}T00:00:00.000Z`);

export function addDays(day: string, n: number): string {
  return new Date(utcOf(day) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / DAY_MS);
}

/** The moment it is `time` ("20:00") on `day`, on this phone. */
export function atTime(day: string, time: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year, month - 1, date, hours, minutes).toISOString();
}

/** 1 Monday to 7 Sunday. */
export function weekdayOf(day: string): number {
  return new Date(utcOf(day)).getUTCDay() || 7;
}

/** Whether `value` is a real day written "YYYY-MM-DD". */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = utcOf(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
