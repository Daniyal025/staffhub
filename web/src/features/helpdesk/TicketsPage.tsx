import { formatDistanceStrict } from 'date-fns';
import { Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { buttonVariants } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { clock } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { useMyTickets, type Ticket, type TicketStatusValue } from './api';
import { OverdueChip, PRIORITY_LABELS, TicketStatus } from './TicketStatus';

const PAGE_SIZE = 20;
const FILTERS: { label: string; status: TicketStatusValue | null }[] = [
  { label: 'All', status: null },
  { label: 'Open', status: 'open' },
  { label: 'In progress', status: 'in_progress' },
  { label: 'Resolved', status: 'resolved' },
  { label: 'Closed', status: 'closed' },
];
const STATUSES = new Set<string>(['open', 'in_progress', 'resolved', 'closed']);

/** "Due in 2 days" or "Was due 3 hours ago" while the ticket is being worked on. */
export function dueLabel(ticket: Pick<Ticket, 'status' | 'dueAt'>, now: Date): string | null {
  if (ticket.status !== 'open' && ticket.status !== 'in_progress') return null;
  const due = new Date(ticket.dueAt);
  const distance = formatDistanceStrict(due, now);
  return due >= now ? `Due in ${distance}` : `Was due ${distance} ago`;
}

export function TicketsPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status') ?? '';
  const status = STATUSES.has(statusParam) ? (statusParam as TicketStatusValue) : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const tickets = useMyTickets({ page, pageSize: PAGE_SIZE, ...(status ? { status } : {}) });
  const now = clock.now();
  const base = `/w/${slug}/helpdesk`;
  const raise = (
    <Link to={`${base}/new`} className={buttonVariants()}>
      <Plus aria-hidden="true" />
      Raise ticket
    </Link>
  );
  const search = (next: { status?: TicketStatusValue | null; page?: number }) => {
    const s = new URLSearchParams();
    const st = next.status === undefined ? status : next.status;
    if (st) s.set('status', st);
    if (next.page && next.page > 1) s.set('page', String(next.page));
    const text = s.toString();
    return text ? `?${text}` : '';
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl">Helpdesk</h1>
          <p className="text-ink-muted">Ask for help with IT, facilities and anything else.</p>
        </div>
        {raise}
      </div>
      <nav
        aria-label="Filter tickets"
        className="flex flex-wrap gap-1 self-start rounded-control border border-line bg-surface p-1"
      >
        {FILTERS.map((f) => {
          const active = (f.status ?? undefined) === status;
          return (
            <Link
              key={f.label}
              to={{ search: search({ status: f.status }) }}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm font-semibold text-ink-muted hover:text-ink',
                active && 'bg-primary-soft text-primary hover:text-primary',
              )}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>
      {tickets.isError ? (
        <ErrorState error={tickets.error} onRetry={() => void tickets.refetch()} />
      ) : !tickets.data ? (
        <LoadingRows label="Loading your tickets" />
      ) : tickets.data.items.length === 0 ? (
        <EmptyState
          title={status ? 'No tickets with this status.' : "You haven't raised any tickets."}
          action={status ? undefined : raise}
        />
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full text-left">
            <thead className="border-b border-line text-sm text-ink-muted">
              <tr>
                {['Reference', 'Subject', 'Status', 'Priority', 'Due'].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tickets.data.items.map((t) => (
                <tr key={t.id}>
                  <td className="tabular px-4 py-3 whitespace-nowrap text-ink-muted">
                    {t.reference}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      to={`${base}/tickets/${t.id}`}
                      className="font-semibold text-primary underline"
                    >
                      {t.subject}
                    </Link>
                    <span className="block text-sm text-ink-muted">{t.category.name}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <TicketStatus status={t.status} />
                      {t.isOverdue ? <OverdueChip /> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">{PRIORITY_LABELS[t.priority]}</td>
                  <td className="px-4 py-3 text-sm whitespace-nowrap">{dueLabel(t, now) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tickets.data ? (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={tickets.data.total}
          onPage={(next) => {
            setParams(new URLSearchParams(search({ page: next }).slice(1)));
          }}
        />
      ) : null}
    </div>
  );
}
