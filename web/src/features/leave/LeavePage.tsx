import { CalendarDays, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { clock } from '@/lib/clock';
import { useBalances, useMyLeaveRequests } from './api';
import { daysLabel, showRange, workingDaysLabel } from './dates';
import { LeaveStatus } from './LeaveStatus';

const PAGE_SIZE = 20;

function Balances({ year }: { year: number }) {
  const balances = useBalances(year);
  return (
    <section aria-labelledby="leave-balances" className="flex flex-col gap-3">
      <h2 id="leave-balances" className="text-xl">
        Balances for {year}
      </h2>
      {balances.isError ? (
        <ErrorState error={balances.error} onRetry={() => void balances.refetch()} />
      ) : !balances.data ? (
        <LoadingRows rows={2} label="Loading balances" />
      ) : balances.data.length === 0 ? (
        <p className="text-ink-muted">No leave types are set up yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {balances.data.map((b) => (
            <li
              key={b.leaveType.id}
              className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-4"
            >
              <span className="flex items-center gap-2 font-semibold">
                <span
                  aria-hidden="true"
                  className="size-3 rounded-full"
                  style={{ backgroundColor: b.leaveType.colour }}
                />
                {b.leaveType.name}
              </span>
              {b.available === null ? (
                <span className="tabular text-ink-muted">{daysLabel(b.approved)} taken</span>
              ) : (
                <span className="tabular">
                  {b.available} of {daysLabel(b.entitled)} available
                </span>
              )}
              {b.pending > 0 ? (
                <span className="tabular text-sm text-ink-muted">
                  {daysLabel(b.pending)} pending
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LeavePage() {
  const { slug } = useWorkspace();
  const thisYear = clock.now().getFullYear();
  const [params, setParams] = useSearchParams();
  const year = Number(params.get('year')) || thisYear;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const requests = useMyLeaveRequests({ year, page, pageSize: PAGE_SIZE });
  const base = `/w/${slug}/leave`;
  const requestButton = (
    <Link to={`${base}/new`} className={buttonVariants()}>
      <Plus aria-hidden="true" />
      Request leave
    </Link>
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Leave</h1>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leave-year">Year</Label>
            <Select
              id="leave-year"
              value={String(year)}
              onChange={(event) => {
                setParams({ year: event.target.value });
              }}
            >
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
          <Link to={`${base}/calendar`} className={buttonVariants({ variant: 'secondary' })}>
            <CalendarDays aria-hidden="true" />
            Team calendar
          </Link>
          {requestButton}
        </div>
      </div>
      <Balances year={year} />
      <section aria-labelledby="leave-requests" className="flex flex-col gap-3">
        <h2 id="leave-requests" className="text-xl">
          Your requests
        </h2>
        {requests.isError ? (
          <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
        ) : !requests.data ? (
          <LoadingRows label="Loading your requests" />
        ) : requests.data.items.length === 0 ? (
          <EmptyState
            title={
              year === thisYear
                ? "You haven't requested any leave this year."
                : `You didn't request any leave in ${year}.`
            }
            action={year === thisYear ? requestButton : undefined}
          />
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full text-left">
              <thead className="border-b border-line text-sm text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Dates
                  </th>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Working days
                  </th>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {requests.data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <Link
                        to={`${base}/requests/${r.id}`}
                        className="font-semibold text-primary underline"
                      >
                        {showRange(r.startDate, r.endDate)}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{r.leaveType.name}</td>
                    <td className="tabular px-4 py-3">{workingDaysLabel(r.workingDays)}</td>
                    <td className="px-4 py-3">
                      <LeaveStatus status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {requests.data ? (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={requests.data.total}
            onPage={(next) => {
              setParams({ year: String(year), page: String(next) });
            }}
          />
        ) : null}
      </section>
    </div>
  );
}
