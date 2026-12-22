import { addDays, atTime, daysBetween, isDay, weekdayOf } from './days';

// SPEC.md section 15: charge dates are local days. Tests run in India (UTC+5:30).
describe('days', () => {
  it.each([
    { case: 'over a month end', day: '2026-12-30', n: 3, expected: '2027-01-02' },
    { case: 'back over a leap day', day: '2028-03-01', n: -1, expected: '2028-02-29' },
    { case: 'none', day: '2026-12-16', n: 0, expected: '2026-12-16' },
  ])('addDays $case', ({ day, n, expected }) => {
    expect(addDays(day, n)).toBe(expected);
    expect(daysBetween(day, expected)).toBe(n);
  });

  it.each([
    { day: '2026-12-13', time: '09:00', expected: '2026-12-13T03:30:00.000Z' },
    { day: '2026-12-13', time: '00:00', expected: '2026-12-12T18:30:00.000Z' },
  ])('atTime $day $time', ({ day, time, expected }) => {
    expect(atTime(day, time)).toBe(expected);
  });

  it.each([
    { case: 'Monday is 1', day: '2026-12-14', expected: 1 },
    { case: 'Sunday is 7', day: '2026-12-20', expected: 7 },
  ])('weekdayOf: $case', ({ day, expected }) => {
    expect(weekdayOf(day)).toBe(expected);
  });

  it.each([
    { value: '2026-12-16', expected: true },
    { value: '2028-02-29', expected: true },
    { value: '2026-02-29', expected: false },
    { value: '2026-13-01', expected: false },
    { value: '16-12-2026', expected: false },
    { value: '', expected: false },
  ])('isDay "$value" is $expected', ({ value, expected }) => {
    expect(isDay(value)).toBe(expected);
  });
});
