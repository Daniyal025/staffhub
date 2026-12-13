import { createColumnHelper } from '@tanstack/react-table';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import type { Ticket } from '@/features/helpdesk/api';
import { OverdueChip, PRIORITY_LABELS, TicketStatus } from '@/features/helpdesk/TicketStatus';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { HelpdeskAdminNav } from './HelpdeskAdminNav';
import {
  TICKETS_PAGE_SIZE,
  useAdminCategories,
  useAssignees,
  useTicketQueue,
  type TicketQueueParams,
} from './api';

const FILTERS = [
  'status',
  'priority',
  'categoryId',
  'assigneeId',
  'unassigned',
  'overdue',
  'q',
] as const;
const column = createColumnHelper<Ticket>();

/** Every ticket in the workspace, filtered in the URL. */
export function QueuePage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  const settled = useDebouncedValue(draft.trim(), 250);
  const categories = useAdminCategories();
  const assignees = useAssignees();
  const value = (key: (typeof FILTERS)[number]) => params.get(key) ?? '';
  const unassigned = value('unassigned') === 'true';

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

  useEffect(() => {
    if (settled !== q) update({ q: settled });
    // Only the settled search text should write to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const filters: Omit<TicketQueueParams, 'page' | 'pageSize'> = {};
  for (const key of FILTERS) {
    const v = params.get(key);
    // Unassigned and an assignee contradict each other; Unassigned wins.
    if (v && !(key === 'assigneeId' && unassigned)) Object.assign(filters, { [key]: v });
  }
  const queue = useTicketQueue({ page, pageSize: TICKETS_PAGE_SIZE, ...filters });

  const columns = [
    column.accessor('reference', {
      header: 'Reference',
      cell: (info) => (
        <Link
          to={`/w/${slug}/helpdesk/tickets/${info.row.original.id}`}
          className="tabular font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.accessor('subject', { header: 'Subject' }),
    column.accessor((row) => row.requester.fullName, { id: 'requester', header: 'Requester' }),
    column.accessor('status', {
      header: 'Status',
      cell: (info) => (
        <span className="flex flex-wrap gap-2">
          <TicketStatus status={info.getValue()} />
          {info.row.original.isOverdue ? <OverdueChip /> : null}
        </span>
      ),
    }),
    column.accessor('priority', {
      header: 'Priority',
      cell: (info) => PRIORITY_LABELS[info.getValue()],
    }),
    column.accessor((row) => row.assignee?.fullName ?? 'Unassigned', {
      id: 'assignee',
      header: 'Assignee',
      cell: (info) =>
        info.row.original.assignee ? (
          info.getValue()
        ) : (
          <span className="text-ink-muted">Unassigned</span>
        ),
    }),
  ];

  const filtered = Object.keys(filters).length > 0;
  const select = (
    key: (typeof FILTERS)[number],
    label: string,
    children: React.ReactNode,
    disabled = false,
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`queue-${key}`}>{label}</Label>
      <Select
        id={`queue-${key}`}
        value={value(key)}
        disabled={disabled}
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
      <HelpdeskAdminNav />
      <h1 className="text-3xl">Ticket queue</h1>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5 sm:max-w-sm">
          <Label htmlFor="queue-q">Search tickets</Label>
          <Input
            id="queue-q"
            type="search"
            value={draft}
            placeholder="Reference or subject"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {select(
            'status',
            'Status',
            <>
              <option value="">Any status</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </>,
          )}
          {select(
            'priority',
            'Priority',
            <>
              <option value="">Any priority</option>
              {(['urgent', 'high', 'medium', 'low'] as const).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </>,
          )}
          {select(
            'categoryId',
            'Category',
            <>
              <option value="">All categories</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </>,
          )}
          {select(
            'assigneeId',
            'Assignee',
            <>
              <option value="">Anyone</option>
              {assignees.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </>,
            unassigned,
          )}
        </div>
        <div className="flex flex-wrap gap-6">
          {(
            [
              ['unassigned', 'Unassigned only'],
              ['overdue', 'Overdue only'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center gap-2">
              <Checkbox
                id={`queue-${key}`}
                checked={value(key) === 'true'}
                onChange={(event) => {
                  update({
                    [key]: event.target.checked ? 'true' : '',
                    ...(key === 'unassigned' && event.target.checked && { assigneeId: '' }),
                  });
                }}
              />
              <Label htmlFor={`queue-${key}`}>{label}</Label>
            </div>
          ))}
        </div>
      </div>
      {queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => queue.refetch()} />
      ) : !queue.data ? (
        <LoadingRows label="Loading tickets" />
      ) : (
        <DataTable
          caption="Tickets"
          columns={columns}
          data={queue.data.items}
          empty={
            <EmptyState
              title={filtered ? 'No tickets match these filters.' : 'No tickets yet.'}
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDraft('');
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
