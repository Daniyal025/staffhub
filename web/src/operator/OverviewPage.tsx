import { Link } from 'react-router';
import { ErrorState } from '@/components/error-state';
import { Meter } from '@/components/meter';
import { LoadingRows } from '@/components/ui/skeleton';
import { useOverview, WORKSPACE_STATUS, type WorkspaceStatus } from './api';

const BY_STATUS: [
  WorkspaceStatus,
  'active' | 'pendingVerification' | 'suspended' | 'pendingDeletion',
][] = [
  ['active', 'active'],
  ['pending_verification', 'pendingVerification'],
  ['suspended', 'suspended'],
  ['pending_deletion', 'pendingDeletion'],
];

const panel = 'flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel';

export function OverviewPage() {
  const overview = useOverview();
  return (
    <>
      <h1 className="text-3xl">Overview</h1>
      {overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
      ) : !overview.data ? (
        <LoadingRows label="Loading the overview" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="ov-workspaces" className={panel}>
            <h2 id="ov-workspaces" className="text-lg">
              Workspaces
            </h2>
            <div className="grid grid-cols-2 gap-1">
              {BY_STATUS.map(([status, key]) => (
                <Link
                  key={status}
                  to={`/operator/workspaces?status=${status}`}
                  className="flex flex-col rounded-control px-3 py-2 hover:bg-ink/5"
                >
                  <span className="tabular text-2xl font-semibold">
                    {overview.data.workspaces[key]}
                  </span>{' '}
                  <span className="text-sm text-ink-muted">{WORKSPACE_STATUS[status].label}</span>
                </Link>
              ))}
            </div>
          </section>
          <section aria-labelledby="ov-reports" className={panel}>
            <h2 id="ov-reports" className="text-lg">
              Abuse reports
            </h2>
            <Link
              to="/operator/abuse-reports?status=open"
              className="flex flex-col self-start rounded-control px-3 py-2 hover:bg-ink/5"
            >
              <span className="tabular text-2xl font-semibold">
                {overview.data.abuseReports.open}
              </span>{' '}
              <span className="text-sm text-ink-muted">
                {overview.data.abuseReports.open === 1 ? 'open abuse report' : 'open abuse reports'}
              </span>
            </Link>
          </section>
          <section aria-labelledby="ov-demos" className={panel}>
            <h2 id="ov-demos" className="text-lg">
              Demos
            </h2>
            <Meter
              label="Live demos"
              value={overview.data.sandboxes.live}
              max={overview.data.sandboxes.cap}
              text={`${String(overview.data.sandboxes.live)} of ${String(overview.data.sandboxes.cap)} demos live`}
            />
          </section>
          <section aria-labelledby="ov-mail" className={panel}>
            <h2 id="ov-mail" className="text-lg">
              Mail
            </h2>
            <Meter
              label="Mail today"
              value={overview.data.mail.sentToday}
              max={overview.data.mail.globalCap}
              text={`${String(overview.data.mail.sentToday)} of ${String(overview.data.mail.globalCap)} emails sent today`}
            />
            <p className="text-sm text-ink-muted">{`${String(overview.data.mail.queued)} waiting to send`}</p>
          </section>
        </div>
      )}
    </>
  );
}
