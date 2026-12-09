/**
 * Calendar-date helpers for leave. Dates are `YYYY-MM-DD` strings and all arithmetic is in UTC, so
 * the server's time zone never shifts a day. Monday to Friday are working days.
 */

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Milliseconds since the epoch for midnight UTC on `date`; throws RangeError if it is not a real date. */
function toUtcMs(date: string): number {
  const match = DATE.exec(date);
  if (!match) throw new RangeError(`Not a YYYY-MM-DD date: ${date}`);
  const [, y, m, d] = match;
  const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
  if (new Date(ms).toISOString().slice(0, 10) !== date) {
    throw new RangeError(`Not a real date: ${date}`);
  }
  return ms;
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The UTC calendar date of `now`. */
export function utcToday(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** `date` moved by `days` (negative goes back). */
export function addDays(date: string, days: number): string {
  return fromUtcMs(toUtcMs(date) + days * DAY_MS);
}

/** The calendar year of `date`. */
export function yearOf(date: string): number {
  toUtcMs(date);
  return Number(date.slice(0, 4));
}

/**
 * The Monday-to-Friday dates from `start` to `end` inclusive that are not public holidays. A half
 * day is a single date and counts 0.5 when that date is a working day.
 */
export function countWorkingDays(
  start: string,
  end: string,
  holidays: ReadonlySet<string>,
  halfDay: boolean,
): number {
  const from = toUtcMs(start);
  const to = toUtcMs(end);
  if (to < from) throw new RangeError('The end date is before the start date');
  if (halfDay && from !== to) throw new RangeError('A half day must be a single date');
  let days = 0;
  for (let ms = from; ms <= to; ms += DAY_MS) {
    const weekday = new Date(ms).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (holidays.has(fromUtcMs(ms))) continue;
    days += 1;
  }
  return halfDay ? days / 2 : days;
}
