import { addDays, countWorkingDays, utcToday, yearOf } from '../src/lib/working-days';

describe('countWorkingDays', () => {
  it.each([
    ['Mon–Fri', '2026-12-07', '2026-12-11', [], false, 5],
    ['Fri–Mon', '2026-12-11', '2026-12-14', [], false, 2],
    ['Weekend only', '2026-12-12', '2026-12-13', [], false, 0],
    ['Holiday midweek', '2026-12-07', '2026-12-11', ['2026-12-09'], false, 4],
    ['Holiday on a Saturday', '2026-12-07', '2026-12-13', ['2026-12-12'], false, 5],
    ['Half day, Wednesday', '2026-12-09', '2026-12-09', [], true, 0.5],
    ['Half day, Saturday', '2026-12-12', '2026-12-12', [], true, 0],
    ['Half day, holiday', '2026-12-25', '2026-12-25', ['2026-12-25'], true, 0],
    ['Year boundary', '2026-12-28', '2027-01-08', ['2027-01-01'], false, 9],
    ['Leap day', '2028-02-28', '2028-03-01', [], false, 3],
  ])('%s', (_name, start, end, holidays, halfDay, expected) => {
    expect(countWorkingDays(start, end, new Set(holidays), halfDay)).toBe(expected);
  });

  it('throws on an end before the start, a half day over two days, and 2026-02-30', () => {
    const none = new Set<string>();
    expect(() => countWorkingDays('2026-12-11', '2026-12-07', none, false)).toThrow(RangeError);
    expect(() => countWorkingDays('2026-12-07', '2026-12-08', none, true)).toThrow(RangeError);
    expect(() => countWorkingDays('2026-02-30', '2026-03-02', none, false)).toThrow(RangeError);
    expect(() => countWorkingDays('2026-12-07', '2026-12-7', none, false)).toThrow(RangeError);
  });
});

describe('date helpers', () => {
  it('utcToday uses the UTC date', () => {
    expect(utcToday(new Date('2026-12-09T23:30:00-05:00'))).toBe('2026-12-10');
  });

  it('addDays crosses months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('yearOf reads the calendar year', () => {
    expect(yearOf('2027-01-01')).toBe(2027);
  });
});
