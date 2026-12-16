import { format } from 'date-fns';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorState } from '@/components/error-state';
import { fileSize } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { Meter } from '@/components/meter';
import { NotFoundHere } from '@/components/not-found-here';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspace, useWorkspaceActions } from './api';
import { WorkspaceStatusChip } from './WorkspacesPage';

const when = (at: string | null) => (at ? format(new Date(at), 'd MMM yyyy, HH:mm') : 'Never');

/** Suspending needs a reason, which the platform audit log keeps. */
function SuspendDialog({
  name,
  onSuspend,
}: {
  name: string;
  onSuspend: (reason: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    if (pending) return;
    if (!reason.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onSuspend(reason.trim());
      setOpen(false);
      setReason('');
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          setError(null);
          setMissing(false);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="danger">Suspend workspace</Button>
      </DialogTrigger>
      <DialogContent
        title={`Suspend ${name}?`}
        description="Everyone in it is signed out and cannot sign in until it is reactivated."
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <FormError error={error} />
          <Field id="suspend-reason" label="Reason" error={missing ? 'Give a reason.' : undefined}>
            <Textarea
              id="suspend-reason"
              rows={3}
              maxLength={500}
              value={reason}
              {...(missing && { 'aria-invalid': true, 'aria-describedby': 'suspend-reason-error' })}
              onChange={(event) => {
                setReason(event.target.value);
                if (event.target.value.trim()) setMissing(false);
              }}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={pending}>
              Suspend
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One workspace's facts: people, storage and dates. Never anything posted or filed in it. */
export function WorkspacePage() {
  const { workspaceId = '' } = useParams();
  const workspace = useWorkspace(workspaceId);
  const { suspend, reactivate } = useWorkspaceActions(workspaceId);
  /** A change refused because the state moved: said on the page, which refetches the real state. */
  const [conflict, setConflict] = useState<unknown>(null);
  const change = async (run: () => Promise<unknown>) => {
    setConflict(null);
    try {
      await run();
    } catch (failure) {
      if (isApiError(failure) && failure.code === 'WORKSPACE_STATE_CONFLICT') {
        setConflict(failure);
        return;
      }
      throw failure;
    }
  };

  if (workspace.isError) {
    if (isApiError(workspace.error) && workspace.error.status === 404) {
      return (
        <NotFoundHere
          message="That workspace doesn't exist."
          back="/operator/workspaces"
          backLabel="Workspaces"
        />
      );
    }
    return <ErrorState error={workspace.error} onRetry={() => workspace.refetch()} />;
  }
  if (!workspace.data) return <LoadingRows label="Loading the workspace" />;
  const w = workspace.data;

  return (
    <>
      <Link
        to="/operator/workspaces"
        className="flex items-center gap-1 self-start text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Workspaces
      </Link>
      <h1 className="text-3xl">{w.name}</h1>
      <FormError error={conflict} />
      <section
        aria-labelledby="ws-status"
        className="flex flex-wrap items-center gap-4 rounded-panel border border-line bg-surface p-panel"
      >
        <h2 id="ws-status" className="text-lg">
          Status
        </h2>
        <WorkspaceStatusChip status={w.status} />
        <div className="ml-auto flex gap-2">
          {w.status === 'active' ? (
            <SuspendDialog
              name={w.name}
              onSuspend={(reason) => change(() => suspend.mutateAsync(reason))}
            />
          ) : null}
          {w.status === 'suspended' ? (
            <ConfirmDialog
              trigger={<Button>Reactivate workspace</Button>}
              title={`Reactivate ${w.name}?`}
              description="People can sign in again straight away."
              confirmLabel="Reactivate"
              onConfirm={() => change(() => reactivate.mutateAsync())}
            />
          ) : null}
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section
          aria-labelledby="ws-usage"
          className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
        >
          <h2 id="ws-usage" className="text-lg">
            Usage
          </h2>
          <Meter
            label="People"
            value={w.userCount}
            max={w.maxUsers}
            text={`${String(w.userCount)} of ${String(w.maxUsers)} people`}
          />
          <Meter
            label="Storage"
            value={w.storageUsedBytes}
            max={w.storageQuotaBytes}
            text={`${fileSize(w.storageUsedBytes)} of ${fileSize(w.storageQuotaBytes)}`}
          />
        </section>
        <section
          aria-labelledby="ws-facts"
          className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
        >
          <h2 id="ws-facts" className="text-lg">
            Details
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-ink-muted">URL name</dt>
            <dd>{w.slug}</dd>
            <dt className="text-ink-muted">Kind</dt>
            <dd>{w.isSandbox ? 'Demo' : 'Workspace'}</dd>
            <dt className="text-ink-muted">Template</dt>
            <dd className="capitalize">{w.template}</dd>
            <dt className="text-ink-muted">Created</dt>
            <dd>{when(w.createdAt)}</dd>
            <dt className="text-ink-muted">Last active</dt>
            <dd>{when(w.lastActiveAt)}</dd>
            {w.inactivityWarnedAt ? (
              <>
                <dt className="text-ink-muted">Warned of inactivity</dt>
                <dd>{when(w.inactivityWarnedAt)}</dd>
              </>
            ) : null}
            {w.deletionRequestedAt ? (
              <>
                <dt className="text-ink-muted">Deletion requested</dt>
                <dd>{when(w.deletionRequestedAt)}</dd>
              </>
            ) : null}
          </dl>
        </section>
      </div>
    </>
  );
}
