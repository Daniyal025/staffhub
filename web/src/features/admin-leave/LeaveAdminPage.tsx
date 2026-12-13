import { createColumnHelper } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useManagerOptions } from '@/features/admin-users/api';
import { useDepartments } from '@/features/departments/api';
import { LeaveStatus } from '@/features/leave/LeaveStatus';
import type { LeaveRequest } from '@/features/leave/api';
import { showRange, workingDaysLabel } from '@/features/leave/dates';
import { downloadFile } from '@/lib/download';
import { ColourDot, LeaveAdminNav } from './LeaveAdminNav';
import { LEAVE_PAGE_SIZE, useAdminLeaveTypes, useLeaveQueue, type LeaveQueueParams } from './api';

const FILTERS = ['status', 'userId', 'departmentId', 'leaveTypeId', 'from', 'to'] as const;
const column = createColumnHelper<LeaveRequest>();

/** Every leave request in the workspace, filtered in the URL, with a CSV export. */
export function LeaveAdminPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const people = useManagerOptions();
  const departments = useDepartments();
  const types = useAdminLeaveTypes();
  const [exportError, setExportError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);

  const filters: Omit<LeaveQueueParams, 'page' | 'pageSize'> = {};
  for (const key of FILTERS) {
    const value = params.get(key);
    if (value) Object.assign(filters, { [key]: value });
  }
  const queue = useLeaveQueue({ page, pageSize: LEAVE_PAGE_SIZE, ...filters });
  const value = (key: (typeof FILTERS)[number]) => params.get(key) ?? '';

  const update = (changes: Record<string, string>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, v] of Object.entries(changes)) {
          if (v) next.set(key, v);
          else next.delete(key);
        }
        if (!('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const columns = [
    column.accessor((row) => row.user.fullName, {
      id: 'person',
      header: 'Person',
      cell: (info) => (
        <Link
          to={`/w/${slug}/leave/requests/${info.row.original.id}`}
          className="font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.accessor((row) => row.leaveType.name, {
      id: 'type',
      header: 'Type',
      cell: (info) => (
        <span className="inline-flex items-center gap-2">
          <ColourDot colour={info.row.original.leaveType.colour} />
          {info.getValue()}
        </span>
      ),
    }),
    column.display({
      id: 'dates',
      header: 'Dates',
      cell: (info) => showRange(info.row.original.startDate, info.row.original.endDate),
    }),
    column.accessor('workingDays', {
      header: 'Working days',
      cell: (info) => workingDaysLabel(info.getValue()),
    }),
    column.accessor('status', {
      header: 'Status',
      cell: (info) => <LeaveStatus status={info.getValue()} />,
    }),
  ];

  const filtered = Object.keys(filters).length > 0;
  const select = (key: (typeof FILTERS)[number], label: string, children: React.ReactNode) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`leave-${key}`}>{label}</Label>
      <Select
        id={`leave-${key}`}
        value={value(key)}
        onChange={(event) => {
          update({ [key]: event.target.value });
        }}
      >
        {children}
      </Select>
    </div>
  );

  return (
    <>
      <LeaveAdminNav />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Leave requests</h1>
        <Button
          variant="secondary"
          disabled={exporting}
          onClick={() => {
            setExporting(true);
            setExportError(null);
            downloadFile('/api/v1/admin/leave/requests/export.csv', filters, 'staffhub-leave.csv')
              .catch(setExportError)
              .finally(() => {
                setExporting(false);
              });
          }}
        >
          <Download aria-hidden="true" />
          Export CSV
        </Button>
      </div>
      <FormError error={exportError} />
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {select(
          'status',
          'Status',
          <>
            <option value="">Any status</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </>,
        )}
        {select(
          'userId',
          'Person',
          <>
            <option value="">Everyone</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </>,
        )}
        {select(
          'departmentId',
          'Department',
          <>
            <option value="">All departments</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </>,
        )}
        {select(
          'leaveTypeId',
          'Type',
          <>
            <option value="">All types</option>
            {types.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </>,
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="leave-from">From</Label>
          <Input
            id="leave-from"
            type="date"
            value={value('from')}
            onChange={(event) => {
              update({ from: event.target.value });
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="leave-to">To</Label>
          <Input
            id="leave-to"
            type="date"
            value={value('to')}
            onChange={(event) => {
              update({ to: event.target.value });
            }}
          />
        </div>
      </div>
      {queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => queue.refetch()} />
      ) : !queue.data ? (
        <LoadingRows label="Loading leave requests" />
      ) : (
        <DataTable
          caption="Leave requests"
          columns={columns}
          data={queue.data.items}
          empty={
            <EmptyState
              title={filtered ? 'No requests match these filters.' : 'No leave requests yet.'}
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      update(Object.fromEntries(FILTERS.map((key) => [key, ''])));
                    }}
                  >
                    Clear the filters
                  </Button>
                ) : null
              }
            />
          }
          page={{
            page: queue.data.page,
            pageSize: queue.data.pageSize,
            total: queue.data.total,
            onPage: (next) => {
              update({ page: String(next) });
            },
          }}
        />
      )}
    </>
  );
}
