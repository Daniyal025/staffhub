import { format } from 'date-fns';
import { useState } from 'react';
import { Link } from 'react-router';
import { messageFor } from '@/api/messages';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useDecideLeave, useLeaveApprovals, type LeaveRequest } from './api';
import { showRange, workingDaysLabel } from './dates';
import { RejectDialog } from './RejectDialog';

const PAGE_SIZE = 20;

function Approval({ request, slug }: { request: LeaveRequest; slug: string }) {
  const decide = useDecideLeave();
  return (
    <article className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Avatar name={request.user.fullName} src={request.user.avatarUrl} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold">{request.user.fullName}</span>
          <span className="text-sm">
            {request.leaveType.name}, {showRange(request.startDate, request.endDate)}
            {request.halfDay ? ' (half day)' : ''}
          </span>
          <span className="tabular text-sm text-ink-muted">
            {workingDaysLabel(request.workingDays)}, requested{' '}
            {format(new Date(request.createdAt), 'd MMM')}
          </span>
          {request.reason ? <span className="text-sm text-ink-muted">{request.reason}</span> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={`/w/${slug}/leave/requests/${request.id}`}
          className="text-sm font-semibold text-primary underline"
          aria-label={`Review ${request.user.fullName}'s request`}
        >
          Review
        </Link>
        <Button
          size="sm"
          disabled={decide.isPending}
          onClick={() => {
            decide.mutate(
              { id: request.id, action: 'approve' },
              {
                onError: (error) => {
                  toast(messageFor(error), 'danger');
                },
              },
            );
          }}
        >
          Approve
        </Button>
        <RejectDialog requestId={request.id} who={request.user.fullName} />
      </div>
    </article>
  );
}

export function ApprovalsPage() {
  const { slug } = useWorkspace();
  const [page, setPage] = useState(1);
  const approvals = useLeaveApprovals({ page, pageSize: PAGE_SIZE });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">Approvals</h1>
        <p className="text-ink-muted">Leave waiting for your decision, oldest first.</p>
      </div>
      {approvals.isError ? (
        <ErrorState error={approvals.error} onRetry={() => void approvals.refetch()} />
      ) : !approvals.data ? (
        <LoadingRows label="Loading approvals" />
      ) : approvals.data.items.length === 0 ? (
        <EmptyState title="Nothing is waiting for you." />
      ) : (
        <div className="flex flex-col gap-3">
          {approvals.data.items.map((r) => (
            <Approval key={r.id} request={r} slug={slug} />
          ))}
        </div>
      )}
      {approvals.data ? (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={approvals.data.total}
          onPage={setPage}
        />
      ) : null}
    </div>
  );
}
