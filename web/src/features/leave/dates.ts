import { format, parseISO } from 'date-fns';

/** An ISO date (yyyy-MM-dd) as "Mon 14 Dec". */
export const showDate = (iso: string) => format(parseISO(iso), 'EEE d MMM');

/** "Mon 14 Dec to Wed 16 Dec", or one date when they match. */
export const showRange = (start: string, end: string) =>
  start === end ? showDate(start) : `${showDate(start)} to ${showDate(end)}`;

/** "3 working days", "1 working day", "Half a working day". */
export const workingDaysLabel = (days: number) => {
  if (days === 0.5) return 'Half a working day';
  return `${days} working ${days === 1 ? 'day' : 'days'}`;
};

export const daysLabel = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

/** A local Date as yyyy-MM-dd. */
export const isoDate = (date: Date) => format(date, 'yyyy-MM-dd');
