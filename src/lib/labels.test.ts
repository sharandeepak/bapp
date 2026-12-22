import { clockTime, weekdayDay, dayHeading, daysUpTo, greetingFor, monthName, monthYear, rangeLabel, shortDateOf, shortDay, spaceDigits, timeMeta } from './labels';

// Tests run with TZ=Asia/Kolkata (UTC+5:30), so 04:54 UTC is 10:24 am local.

// design/README.md: entry row meta "10:24 am, 26 Nov".
describe('timeMeta', () => {
  it.each<{ case: string; iso: string; expected: string }>([
    { case: 'morning', iso: '2026-11-26T04:54:00.000Z', expected: '10:24 am, 26 Nov' },
    { case: 'afternoon', iso: '2026-11-25T14:10:00.000Z', expected: '7:40 pm, 25 Nov' },
    { case: 'local midnight is 12 am', iso: '2026-10-31T18:30:00.000Z', expected: '12:00 am, 1 Nov' },
    { case: 'local noon is 12 pm', iso: '2026-11-24T06:30:00.000Z', expected: '12:00 pm, 24 Nov' },
    { case: 'single digit minutes pad', iso: '2026-11-25T03:35:00.000Z', expected: '9:05 am, 25 Nov' },
  ])('$case', ({ iso, expected }) => {
    expect(timeMeta(iso)).toBe(expected);
  });
});

// design/README.md: day sections "Today", "Yesterday", "24 Nov".
describe('dayHeading', () => {
  it.each<{ case: string; day: string; today: string; expected: string }>([
    { case: 'same day is Today', day: '2026-11-26', today: '2026-11-26', expected: 'Today' },
    { case: 'day before is Yesterday', day: '2026-11-25', today: '2026-11-26', expected: 'Yesterday' },
    { case: 'Yesterday across a month edge', day: '2026-10-31', today: '2026-11-01', expected: 'Yesterday' },
    { case: 'Yesterday across a year edge', day: '2025-12-31', today: '2026-01-01', expected: 'Yesterday' },
    { case: 'earlier this year shows day and month', day: '2026-11-24', today: '2026-11-26', expected: '24 Nov' },
    { case: 'another year adds the year', day: '2025-12-20', today: '2026-01-05', expected: '20 Dec 2025' },
  ])('$case', ({ day, today, expected }) => {
    expect(dayHeading(day, today)).toBe(expected);
  });
});

describe('shortDay', () => {
  it.each<{ case: string; day: string; expected: string }>([
    { case: 'two digit day', day: '2026-11-20', expected: '20 Nov' },
    { case: 'leading zero dropped', day: '2026-01-05', expected: '5 Jan' },
  ])('$case', ({ day, expected }) => {
    expect(shortDay(day)).toBe(expected);
  });
});

// SPEC.md F7 "Applies from 1 Jan", design "Resets 1 Dec": the local date of an ISO time.
describe('shortDateOf', () => {
  it.each<{ case: string; iso: string; expected: string }>([
    { case: 'local midnight on the 1st', iso: '2026-11-30T18:30:00.000Z', expected: '1 Dec' },
    { case: 'new year', iso: '2026-12-31T18:30:00.000Z', expected: '1 Jan' },
  ])('$case', ({ iso, expected }) => {
    expect(shortDateOf(iso)).toBe(expected);
  });
});

describe('monthName and monthYear', () => {
  it.each<{ case: string; key: string; name: string; withYear: string }>([
    { case: 'November', key: '2026-11', name: 'November', withYear: 'November 2026' },
    { case: 'January', key: '2027-01', name: 'January', withYear: 'January 2027' },
  ])('$case', ({ key, name, withYear }) => {
    expect(monthName(key)).toBe(name);
    expect(monthYear(key)).toBe(withYear);
  });
});

// design `detail-range`: "Show 10 – 20 Nov" (U+2013 en dash between spaces).
describe('rangeLabel', () => {
  it.each<{ case: string; from: string; to: string; expected: string }>([
    { case: 'same month shares the month', from: '2026-11-10', to: '2026-11-20', expected: '10 – 20 Nov' },
    { case: 'one day', from: '2026-11-10', to: '2026-11-10', expected: '10 Nov' },
    { case: 'two months', from: '2026-10-28', to: '2026-11-03', expected: '28 Oct – 3 Nov' },
    { case: 'two years', from: '2025-12-28', to: '2026-01-03', expected: '28 Dec 2025 – 3 Jan 2026' },
  ])('$case', ({ from, to, expected }) => {
    expect(rangeLabel(from, to)).toBe(expected);
  });
});

describe('greetingFor', () => {
  it.each<{ case: string; iso: string; expected: string }>([
    { case: '4:59 am is evening', iso: '2026-11-25T23:29:00.000Z', expected: 'Good evening' },
    { case: '5 am is morning', iso: '2026-11-25T23:30:00.000Z', expected: 'Good morning' },
    { case: '11:59 am is morning', iso: '2026-11-26T06:29:00.000Z', expected: 'Good morning' },
    { case: 'noon is afternoon', iso: '2026-11-26T06:30:00.000Z', expected: 'Good afternoon' },
    { case: '5 pm is evening', iso: '2026-11-26T11:30:00.000Z', expected: 'Good evening' },
  ])('$case', ({ iso, expected }) => {
    expect(greetingFor(iso)).toBe(expected);
  });
});

// SPEC.md F6: the expense date is any day of the current month up to today.
describe('daysUpTo', () => {
  it.each<{ case: string; today: string; expected: string[] }>([
    { case: 'the 1st has one day', today: '2026-11-01', expected: ['2026-11-01'] },
    { case: 'the 3rd lists 1 to 3', today: '2026-11-03', expected: ['2026-11-01', '2026-11-02', '2026-11-03'] },
  ])('$case', ({ today, expected }) => {
    expect(daysUpTo(today)).toEqual(expected);
  });

  it.each<{ case: string; today: string; length: number; last: string }>([
    { case: 'the 31st lists the whole month', today: '2026-12-31', length: 31, last: '2026-12-31' },
    { case: 'leap day', today: '2028-02-29', length: 29, last: '2028-02-29' },
  ])('$case', ({ today, length, last }) => {
    const days = daysUpTo(today);
    expect({ length: days.length, first: days[0], last: days[days.length - 1] }).toEqual({ length, first: `${today.slice(0, 7)}-01`, last });
  });
});

// design `entry-confirmed`: UPI ref "6024 1187 3392".
describe('spaceDigits', () => {
  it.each<{ case: string; ref: string; expected: string }>([
    { case: '12 digits in fours', ref: '602411873392', expected: '6024 1187 3392' },
    { case: 'short tail stays', ref: '12345', expected: '1234 5' },
    { case: 'empty stays empty', ref: '', expected: '' },
  ])('$case', ({ ref, expected }) => {
    expect(spaceDigits(ref)).toBe(expected);
  });
});

describe('clockTime', () => {
  it.each([['00:00', '12:00 am'], ['09:05', '9:05 am'], ['12:00', '12:00 pm'], ['20:30', '8:30 pm']])('%s', (time, expected) => {
    expect(clockTime(time)).toBe(expected);
  });
});

describe('weekdayDay', () => {
  it.each([['2026-11-28', 'Sat 28 Nov'], ['2026-12-06', 'Sun 6 Dec']])('%s', (day, expected) => {
    expect(weekdayDay(day)).toBe(expected);
  });
});
