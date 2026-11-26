import { dayEnd, dayKeyOf, dayStart, nextPeriodKey, periodEnd, periodKeyOf, periodsBetween, periodStart, previousPeriodKey } from './period';

// SPEC.md section 2: periods use the device's local time zone. Jest runs with TZ from package.json.
describe('periodKeyOf', () => {
  it.each<{ case: string; iso: string; expected: string }>([
    { case: 'middle of month', iso: '2026-12-15T06:00:00.000Z', expected: '2026-12' },
    { case: 'local midnight on the 1st belongs to the new month', iso: '2026-11-30T18:30:00.000Z', expected: '2026-12' },
    { case: 'one ms before local midnight stays in the old month', iso: '2026-11-30T18:29:59.999Z', expected: '2026-11' },
    { case: 'January pads the month', iso: '2027-01-10T06:00:00.000Z', expected: '2027-01' },
    { case: 'local new year belongs to the new year', iso: '2026-12-31T18:30:00.000Z', expected: '2027-01' },
  ])('$case', ({ iso, expected }) => {
    expect(periodKeyOf(iso)).toBe(expected);
  });

  it.each<{ case: string; iso: string }>([
    { case: 'empty time throws', iso: '' },
    { case: 'garbage time throws', iso: 'not a time' },
  ])('$case', ({ iso }) => {
    expect(() => periodKeyOf(iso)).toThrow('Not a valid time');
  });
});

describe('nextPeriodKey and previousPeriodKey', () => {
  it.each<{ case: string; key: string; next: string; previous: string }>([
    { case: 'middle of the year', key: '2026-11', next: '2026-12', previous: '2026-10' },
    { case: 'December rolls the year forward', key: '2026-12', next: '2027-01', previous: '2026-11' },
    { case: 'January rolls the year back', key: '2027-01', next: '2027-02', previous: '2026-12' },
  ])('$case', ({ key, next, previous }) => {
    expect(nextPeriodKey(key)).toBe(next);
    expect(previousPeriodKey(key)).toBe(previous);
  });

  it.each<{ case: string; key: string }>([
    { case: 'month 13 throws', key: '2026-13' },
    { case: 'month 0 throws', key: '2026-00' },
    { case: 'unpadded month throws', key: '2026-1' },
    { case: 'empty key throws', key: '' },
  ])('$case', ({ key }) => {
    expect(() => nextPeriodKey(key)).toThrow('Not a period key');
    expect(() => previousPeriodKey(key)).toThrow('Not a period key');
  });
});

describe('periodsBetween', () => {
  it.each<{ case: string; from: string; to: string; expected: string[] }>([
    { case: 'same period is empty', from: '2026-12', to: '2026-12', expected: [] },
    { case: 'one month later', from: '2026-11', to: '2026-12', expected: ['2026-12'] },
    { case: 'skipped months across a year, in order', from: '2026-11', to: '2027-02', expected: ['2026-12', '2027-01', '2027-02'] },
    { case: 'clock moved backwards is empty', from: '2026-12', to: '2026-10', expected: [] },
  ])('$case', ({ from, to, expected }) => {
    expect(periodsBetween(from, to)).toEqual(expected);
  });

  it('an invalid key throws instead of looping', () => {
    expect(() => periodsBetween('2026-11', '2026-1x')).toThrow('Not a period key');
  });
});

describe('periodStart and periodEnd', () => {
  it.each<{ case: string; key: string; start: string; end: string }>([
    { case: 'December in IST', key: '2026-12', start: '2026-11-30T18:30:00.000Z', end: '2026-12-31T18:29:59.999Z' },
    { case: 'February in a non-leap year', key: '2027-02', start: '2027-01-31T18:30:00.000Z', end: '2027-02-28T18:29:59.999Z' },
    { case: 'February in a leap year', key: '2028-02', start: '2028-01-31T18:30:00.000Z', end: '2028-02-29T18:29:59.999Z' },
  ])('$case', ({ key, start, end }) => {
    expect(periodStart(key)).toBe(start);
    expect(periodEnd(key)).toBe(end);
  });
});

// SPEC.md F4: entries grouped by day, custom date range, inclusive bounds.
describe('dayKeyOf', () => {
  it.each<{ case: string; iso: string; expected: string }>([
    { case: 'local midnight starts the day', iso: '2026-12-14T18:30:00.000Z', expected: '2026-12-15' },
    { case: 'one ms before local midnight is the day before', iso: '2026-12-14T18:29:59.999Z', expected: '2026-12-14' },
  ])('$case', ({ iso, expected }) => {
    expect(dayKeyOf(iso)).toBe(expected);
  });
});

describe('dayStart and dayEnd', () => {
  it.each<{ case: string; day: string; start: string; end: string }>([
    { case: 'a day in IST', day: '2026-12-15', start: '2026-12-14T18:30:00.000Z', end: '2026-12-15T18:29:59.999Z' },
    { case: 'last day of the year', day: '2026-12-31', start: '2026-12-30T18:30:00.000Z', end: '2026-12-31T18:29:59.999Z' },
  ])('$case', ({ day, start, end }) => {
    expect(dayStart(day)).toBe(start);
    expect(dayEnd(day)).toBe(end);
  });

  it.each<{ case: string; day: string }>([
    { case: '31 November throws', day: '2026-11-31' },
    { case: 'month 13 throws', day: '2026-13-01' },
    { case: 'garbage throws', day: 'today' },
  ])('$case', ({ day }) => {
    expect(() => dayStart(day)).toThrow('Not a day');
    expect(() => dayEnd(day)).toThrow('Not a day');
  });
});
