import { format, parseISO } from 'date-fns';
import { CalendarCheck, CircleCheckBig, Megaphone, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import type { components } from '@/api/schema';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { buttonVariants } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { useMyTickets } from '@/features/helpdesk/api';
import { useLeaveApprovals } from '@/features/leave/api';
import { usePostsFeed } from '@/features/posts/api';

type LeaveRequest = components['schemas']['LeaveRequest'];

export interface NeedsYouItem {
  kind: 'acknowledge' | 'decide' | 'confirm';
  title: string;
  /** A path inside the workspace, such as /posts/<id>. */
  href: string;
}

const dateRange = (r: Pick<LeaveRequest, 'startDate' | 'endDate'>) =>
  r.startDate === r.endDate
    ? format(parseISO(r.startDate), 'd MMM')
    : `${format(parseISO(r.startDate), 'd MMM')} to ${format(parseISO(r.endDate), 'd MMM')}`;

/** What is waiting on the signed-in person, in the order to deal with it. */
export function needsYouItems({
  unacknowledged,
  approvals,
  resolvedTickets,
}: {
  unacknowledged: { id: string; title: string }[];
  approvals: Pick<
    LeaveRequest,
    'id' | 'user' | 'leaveType' | 'startDate' | 'endDate' | 'createdAt'
  >[];
  resolvedTickets: { id: string; reference: string; subject: string }[];
}): NeedsYouItem[] {
  return [
    ...unacknowledged.map((post) => ({
      kind: 'acknowledge' as const,
      title: post.title,
      href: `/posts/${post.id}`,
    })),
    ...[...approvals]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((request) => ({
        kind: 'decide' as const,
        title: `${request.user.fullName}: ${request.leaveType.name}, ${dateRange(request)}`,
        href: `/leave/requests/${request.id}`,
      })),
    ...resolvedTickets.map((t) => ({
      kind: 'confirm' as const,
      title: `${t.reference} ${t.subject}`,
      href: `/helpdesk/tickets/${t.id}`,
    })),
  ];
}

const KINDS: Record<NeedsYouItem['kind'], { label: string; icon: LucideIcon }> = {
  acknowledge: { label: 'Read and acknowledge', icon: Megaphone },
  decide: { label: 'Leave to decide', icon: CalendarCheck },
  confirm: { label: 'Resolved: close or reopen it', icon: CircleCheckBig },
};

/** The queue at the top of Home. */
export function NeedsYou({ pendingApprovals }: { pendingApprovals: number }) {
  const { slug } = useWorkspace();
  const posts = usePostsFeed({ kind: 'announcement', pageSize: 20 });
  const approvals = useLeaveApprovals({ pageSize: 5 }, pendingApprovals > 0);
  const tickets = useMyTickets({ status: 'resolved', pageSize: 5 });
  const queries = [posts, tickets, ...(pendingApprovals > 0 ? [approvals] : [])];
  const failed = queries.find((q) => q.isError);

  let body: React.ReactNode;
  let waiting = 0;
  if (failed) {
    body = (
      <ErrorState
        error={failed.error}
        onRetry={() => {
          queries.filter((q) => q.isError).forEach((q) => void q.refetch());
        }}
      />
    );
  } else if (queries.some((q) => !q.data)) {
    body = <LoadingRows rows={3} label="Loading what needs you" />;
  } else {
    const items = needsYouItems({
      unacknowledged: (posts.data?.items ?? []).filter((p) => p.requiresAck && !p.acknowledgedAt),
      approvals: pendingApprovals > 0 ? (approvals.data?.items ?? []) : [],
      resolvedTickets: tickets.data?.items ?? [],
    });
    waiting = items.length;
    body =
      items.length === 0 ? (
        <p className="text-ink-muted">You're all caught up.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {items.map((item) => {
            const { label, icon: Icon } = KINDS[item.kind];
            return (
              <li key={item.href} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Icon aria-hidden="true" className="size-5 shrink-0 text-primary" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm text-ink-muted">{label}</span>
                  <span className="truncate font-semibold">{item.title}</span>
                </div>
                <Link
                  to={`/w/${slug}${item.href}`}
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  aria-label={`Open ${item.title}`}
                >
                  Open
                </Link>
              </li>
            );
          })}
        </ul>
      );
  }

  return (
    <section
      aria-labelledby="needs-you"
      className="rounded-panel border border-primary/20 bg-primary-soft p-panel"
    >
      <div className="mb-4 flex items-center gap-3">
        <h2 id="needs-you" className="text-xl">
          Needs you
        </h2>
        {waiting > 0 ? (
          <span className="rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-on-primary">
            {waiting} waiting
          </span>
        ) : null}
      </div>
      {body}
    </section>
  );
}
