import { addDays, countWorkingDays, utcToday, yearOf } from '../../lib/working-days';
import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL, mulberry32, type SeedPerson } from './people';

/** Holidays seeded for the year of `now` and the next one, as month-day pairs. */
export const SEED_HOLIDAYS: { monthDay: string; name: string }[] = [
  { monthDay: '01-01', name: "New Year's Day" },
  { monthDay: '05-01', name: 'Labour Day' },
  { monthDay: '12-25', name: 'Christmas Day' },
  { monthDay: '12-26', name: 'Boxing Day' },
];

/** The seeded holiday dates for the year of `now` and the next. */
export function seedHolidayDates(now: Date): { date: string; name: string }[] {
  const year = yearOf(utcToday(now));
  return [year, year + 1].flatMap((y) =>
    SEED_HOLIDAYS.map((h) => ({ date: `${String(y)}-${h.monthDay}`, name: h.name })),
  );
}

export type SeedLeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface SeedLeaveRequest {
  email: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  workingDays: number;
  reason: string;
  status: SeedLeaveStatus;
  createdAt: Date;
  decidedAt: Date | null;
  decidedByEmail: string | null;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const PAST_DAYS = 90;
const UPCOMING_DAYS = 60;
const PENDING_COUNT = 6;
/** Per request; with one request per type per person, no default balance can go negative. */
const MAX_DAYS = 3;

const REASONS: Record<string, string[]> = {
  Annual: ['Family holiday', 'Visiting relatives', 'Long weekend away', 'Rest and recharge'],
  Sick: ['Unwell', 'Medical appointment', 'Recovering from flu'],
  Casual: ['Personal errand', 'Moving house', 'Family event'],
  Study: ['Exam preparation', 'Course workshop'],
  Unpaid: ['Personal matter'],
};

const PAST_TYPES = ['Annual', 'Sick', 'Casual', 'Sick', 'Annual', 'Study'];
const PENDING_TYPES = ['Annual', 'Casual', 'Study'];

/** The time of day a seeded event happened: between 08:00 and 17:59 UTC on `date`. */
function atWorkHour(date: string, rand: () => number): Date {
  return new Date(Date.parse(`${date}T08:00:00.000Z`) + Math.floor(rand() * 10 * HOUR_MS));
}

/**
 * About three months of leave for the generated people and the demo employee, deterministic for
 * one seed and one time. No request crosses a new year, no person's requests overlap, each person
 * has at most one request per type of at most three working days, and the decider is the person's
 * manager (the demo admin when they have none), deciding between the request and its start.
 */
export function generateLeave(
  seed: number,
  now: Date,
  people: SeedPerson[],
  holidays: ReadonlySet<string>,
): SeedLeaveRequest[] {
  const rand = mulberry32(seed ^ 0x1ea7e);
  const int = (n: number): number => Math.floor(rand() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;
  const today = utcToday(now);
  const nowMs = now.getTime();

  const requests: SeedLeaveRequest[] = [];
  const ranges = new Map<string, [string, string][]>();
  const typesUsed = new Map<string, Set<string>>();
  const managerOf = new Map<string, string>(
    people.map((p) => [p.email, p.managerEmail ?? DEMO_ADMIN_EMAIL]),
  );
  const itManager = people.find((p) => p.departmentSlug === 'it-services' && p.isManager);
  managerOf.set(DEMO_EMPLOYEE_EMAIL, itManager?.email ?? DEMO_ADMIN_EMAIL);

  /** A free range of 1–3 working days starting `fromDay`–`toDay` days from today, or null. */
  function findRange(email: string, fromDay: number, toDay: number): [string, string] | null {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const start = addDays(today, fromDay + int(toDay - fromDay + 1));
      if (countWorkingDays(start, start, holidays, false) === 0) continue;
      const want = 1 + int(MAX_DAYS);
      let end = start;
      while (countWorkingDays(start, end, holidays, false) < want) {
        const next = addDays(end, 1);
        if (yearOf(next) !== yearOf(start)) break;
        end = next;
      }
      // Trim trailing weekend or holiday days so the range ends on a working day.
      while (end > start && countWorkingDays(end, end, holidays, false) === 0) {
        end = addDays(end, -1);
      }
      const taken = ranges.get(email) ?? [];
      if (taken.some(([s, e]) => start <= e && end >= s)) continue;
      return [start, end];
    }
    return null;
  }

  function add(
    email: string,
    typeName: string,
    window: [number, number],
    status: SeedLeaveStatus,
    timing: 'past' | 'upcoming',
  ): boolean {
    const used = typesUsed.get(email) ?? new Set<string>();
    if (used.has(typeName)) return false;
    const range = findRange(email, window[0], window[1]);
    if (!range) return false;
    const [startDate, endDate] = range;
    const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
    let createdAt: Date;
    let decidedAt: Date | null = null;
    if (timing === 'past') {
      createdAt = atWorkHour(addDays(startDate, -(3 + int(18))), rand);
    } else {
      createdAt = new Date(nowMs - (1 + int(20 * 24)) * HOUR_MS);
    }
    if (status === 'approved' || status === 'rejected') {
      const latest = Math.min(startMs, nowMs);
      decidedAt = new Date(
        createdAt.getTime() + Math.floor(rand() * (latest - createdAt.getTime())),
      );
    }
    used.add(typeName);
    typesUsed.set(email, used);
    ranges.set(email, [...(ranges.get(email) ?? []), range]);
    requests.push({
      email,
      leaveTypeName: typeName,
      startDate,
      endDate,
      halfDay: false,
      workingDays: countWorkingDays(startDate, endDate, holidays, false),
      reason: pick(REASONS[typeName] ?? ['']),
      status,
      createdAt,
      decidedAt,
      decidedByEmail: decidedAt ? (managerOf.get(email) ?? DEMO_ADMIN_EMAIL) : null,
    });
    return true;
  }

  // The demo employee: one approved past Annual request and one pending upcoming one.
  add(DEMO_EMPLOYEE_EMAIL, 'Annual', [-60, -20], 'approved', 'past');
  add(DEMO_EMPLOYEE_EMAIL, 'Casual', [7, 30], 'pending', 'upcoming');

  for (const person of people) {
    if (rand() < 0.5) {
      const count = 1 + int(2);
      for (let i = 0; i < count; i += 1) {
        const roll = rand();
        const status: SeedLeaveStatus =
          roll < 0.75 ? 'approved' : roll < 0.9 ? 'rejected' : 'cancelled';
        add(person.email, pick(PAST_TYPES), [-PAST_DAYS, -2], status, 'past');
      }
    }
    if (rand() < 0.2) add(person.email, 'Annual', [1, UPCOMING_DAYS], 'approved', 'upcoming');
  }

  // About six pending requests, each from a team with a different manager.
  const managersWithPending = new Set<string>([managerOf.get(DEMO_EMPLOYEE_EMAIL) ?? '']);
  let pending = 0;
  for (const person of people) {
    if (pending >= PENDING_COUNT) break;
    const manager = managerOf.get(person.email) ?? DEMO_ADMIN_EMAIL;
    if (managersWithPending.has(manager)) continue;
    if (add(person.email, pick(PENDING_TYPES), [3, 45], 'pending', 'upcoming')) {
      managersWithPending.add(manager);
      pending += 1;
    }
  }
  return requests;
}
