import { addDays, isValid, isWeekend, parseISO } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartments } from '@/features/departments/api';
import { clock } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { ISO_DATE, useLeaveCalendar } from './api';
import { isoDate, showDate } from './dates';

const DAYS = 14;

export function CalendarPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const today = isoDate(clock.now());
  const fromParam = params.get('from') ?? '';
  const from =
    ISO_DATE.test(fromParam) &&
    isValid(parseISO(fromParam)) &&
    isoDate(parseISO(fromParam)) === fromParam
      ? fromParam
      : today;
  const departmentId = params.get('departmentId') ?? '';
  const days = Array.from({ length: DAYS }, (_, i) => isoDate(addDays(parseISO(from), i)));
  const to = days[DAYS - 1] ?? from;
  const calendar = useLeaveCalendar(from, to, departmentId);
  const departments = useDepartments();

  const go = (changes: { from?: string; departmentId?: string }) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value && !(key === 'from' && value === today)) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };
  const shift = (by: number) => isoDate(addDays(parseISO(from), by));

  const holidays = new Map((calendar.data?.holidays ?? []).map((h) => [h.date, h.name]));
  const closed = (day: string) =>
    holidays.has(day) ? 'holiday' : isWeekend(parseISO(day)) ? 'weekend' : undefined;
  const people = new Map<
    string,
    {
      name: string;
      department: string | null;
      entries: { start: string; end: string; half: boolean }[];
    }
  >();
  for (const entry of calendar.data?.items ?? []) {
    const person = people.get(entry.user.id) ?? {
      name: entry.user.fullName,
      department: entry.department?.name ?? null,
      entries: [],
    };
    person.entries.push({ start: entry.startDate, end: entry.endDate, half: entry.halfDay });
    people.set(entry.user.id, person);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          to={`/w/${slug}/leave`}
          className="self-start text-sm font-semibold text-primary underline"
        >
          Back to Leave
        </Link>
        <h1 className="text-3xl">Team calendar</h1>
        <p className="text-ink-muted">
          Who's away. It shows dates only, never the kind of leave or why.
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              go({ from: shift(-DAYS) });
            }}
          >
            <ChevronLeft aria-hidden="true" />
            Previous 14 days
          </Button>
          {from !== today ? (
            <Button
              variant="ghost"
              onClick={() => {
                go({ from: today });
              }}
            >
              Today
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => {
              go({ from: shift(DAYS) });
            }}
          >
            Next 14 days
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <div className="flex flex-col gap-1.5 sm:w-64">
          <Label htmlFor="calendar-department">Department</Label>
          <Select
            id="calendar-department"
            value={departmentId}
            onChange={(event) => {
              go({ departmentId: event.target.value });
            }}
          >
            <option value="">All departments</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {calendar.isError ? (
        <ErrorState error={calendar.error} onRetry={() => calendar.refetch()} />
      ) : !calendar.data ? (
        <LoadingRows label="Loading the calendar" />
      ) : people.size === 0 ? (
        <EmptyState title="No one is away in these two weeks." />
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">
              Who's away, {showDate(from)} to {showDate(to)}
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 bg-surface px-3 py-2 text-left font-semibold"
                >
                  Person
                </th>
                {days.map((day) => {
                  const kind = closed(day);
                  return (
                    <th
                      key={day}
                      scope="col"
                      data-closed={kind}
                      className={cn(
                        'min-w-16 px-1 py-2 text-center align-bottom text-xs font-semibold',
                        kind && 'bg-ink/5 text-ink-muted',
                      )}
                    >
                      {showDate(day)}
                      {kind === 'holiday' ? (
                        <span className="block font-normal">{holidays.get(day)}</span>
                      ) : null}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...people.entries()].map(([id, person]) => (
                <tr key={id}>
                  <th
                    scope="row"
                    className="sticky left-0 bg-surface px-3 py-2 text-left font-normal"
                  >
                    <span className="block font-semibold whitespace-nowrap">{person.name}</span>
                    {person.department ? (
                      <span className="block text-xs text-ink-muted">{person.department}</span>
                    ) : null}
                  </th>
                  {days.map((day) => {
                    const kind = closed(day);
                    const entry = kind
                      ? undefined
                      : person.entries.find((e) => e.start <= day && day <= e.end);
                    return (
                      <td key={day} className={cn('p-1 text-center', kind && 'bg-ink/5')}>
                        {entry ? (
                          <span
                            className={cn(
                              'block rounded-control px-1 py-1 text-xs font-semibold',
                              entry.half
                                ? 'border border-primary/40 bg-primary-soft text-primary'
                                : 'bg-primary text-on-primary',
                            )}
                          >
                            {entry.half ? 'Half day' : 'Away'}
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
