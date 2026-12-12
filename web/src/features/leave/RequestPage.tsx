import { format } from 'date-fns';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useUser, useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { PersonRow } from '@/components/person-row';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useCancelLeave, useDecideLeave, useLeaveRequest, type LeaveRequest } from './api';
import { showRange, workingDaysLabel } from './dates';
import { LeaveStatus } from './LeaveStatus';
import { NOTE_REQUIRED } from './RejectDialog';

function CancelRequest({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const cancel = useCancelLeave(id);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="self-start">
          Cancel request
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Cancel this request?"
        description="The days go back to your balance, and your approver sees it was cancelled."
      >
        <FormError error={cancel.error} />
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="ghost">Keep it</Button>
          </DialogClose>
          <Button
            variant="danger"
            disabled={cancel.isPending}
            onClick={() => {
              cancel.mutate(undefined, {
                onSuccess: () => {
                  setOpen(false);
                },
              });
            }}
          >
            Cancel request
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Decide({ request }: { request: LeaveRequest }) {
  const decide = useDecideLeave();
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  return (
    <section
      aria-labelledby="leave-decide"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="leave-decide" className="text-lg">
        Your decision
      </h2>
      <FormError error={decide.error} />
      <Field
        id="leave-note"
        label="Note (optional to approve, needed to reject)"
        error={missing ? NOTE_REQUIRED : undefined}
      >
        <Textarea
          id="leave-note"
          rows={3}
          maxLength={500}
          value={note}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? 'leave-note-error' : undefined}
          onChange={(event) => {
            setNote(event.target.value);
            if (event.target.value.trim()) setMissing(false);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={decide.isPending}
          onClick={() => {
            decide.mutate({ id: request.id, action: 'approve', note });
          }}
        >
          Approve
        </Button>
        <Button
          variant="secondary"
          disabled={decide.isPending}
          onClick={() => {
            if (!note.trim()) {
              setMissing(true);
              return;
            }
            decide.mutate({ id: request.id, action: 'reject', note });
          }}
        >
          Reject
        </Button>
      </div>
    </section>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function RequestPage() {
  const { requestId = '' } = useParams();
  const { slug } = useWorkspace();
  const me = useUser();
  const request = useLeaveRequest(requestId);
  const back = `/w/${slug}/leave`;

  if (request.isError) {
    return isApiError(request.error) && request.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that request."
        back={back}
        backLabel="Back to Leave"
      />
    ) : (
      <ErrorState error={request.error} onRetry={() => void request.refetch()} />
    );
  }
  if (!request.data) return <LoadingRows label="Loading the request" />;
  const r = request.data;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Link to={back} className="self-start text-sm font-semibold text-primary underline">
        Back to Leave
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">{r.leaveType.name} leave</h1>
        <LeaveStatus status={r.status} />
      </div>
      {r.user.id !== me.id ? <PersonRow person={r.user} slug={slug} /> : null}
      <dl className="grid gap-4 rounded-panel border border-line bg-surface p-panel sm:grid-cols-2">
        <Detail label="Dates">
          {showRange(r.startDate, r.endDate)}
          {r.halfDay ? ' (half day)' : ''}
        </Detail>
        <Detail label="Working days">{workingDaysLabel(r.workingDays)}</Detail>
        {r.reason ? <Detail label="Reason">{r.reason}</Detail> : null}
        <Detail label="Requested">{format(new Date(r.createdAt), 'd MMMM yyyy')}</Detail>
        {r.decidedBy && r.decidedAt ? (
          <Detail label="Decided">
            {`${r.decidedBy.fullName}, ${format(new Date(r.decidedAt), 'd MMMM yyyy')}`}
          </Detail>
        ) : null}
        {r.decisionNote ? <Detail label="Note">{r.decisionNote}</Detail> : null}
      </dl>
      {r.canDecide ? <Decide request={r} /> : null}
      {r.canCancel ? <CancelRequest id={r.id} /> : null}
    </div>
  );
}
