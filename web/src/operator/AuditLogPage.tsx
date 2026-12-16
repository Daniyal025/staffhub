import { format } from 'date-fns';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { LoadingRows } from '@/components/ui/skeleton';
import { usePlatformAudit } from './api';

/** What each platform action did (see api/src/platform: recordPlatformAudit callers). */
const PHRASES: Record<string, string> = {
  'operator.login': 'signed in to the console',
  'operator.login_failed': 'failed to sign in to the console',
  'workspace.suspended': 'suspended a workspace',
  'workspace.reactivated': 'reactivated a workspace',
  'workspace.purged': 'deleted a workspace for good',
  'abuse_report.resolved': 'resolved an abuse report',
};

export function describePlatformAction(
  action: string,
  byOperator: boolean,
  details: Record<string, unknown> = {},
): string {
  const who = byOperator ? 'An operator' : 'A clean-up job';
  const phrase =
    action === 'abuse_report.resolved' && details.status === 'dismissed'
      ? 'dismissed an abuse report'
      : PHRASES[action];
  return phrase ? `${who} ${phrase}.` : `${who}: ${action}.`;
}

function detailText(details: Record<string, unknown>): string | null {
  const parts = Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  return parts.length ? parts.join('; ') : null;
}

export function OperatorAuditLogPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const log = usePlatformAudit(page);

  return (
    <>
      <h1 className="text-3xl">Audit log</h1>
      {log.isError ? (
        <ErrorState error={log.error} onRetry={() => log.refetch()} />
      ) : !log.data ? (
        <LoadingRows label="Loading the audit log" />
      ) : log.data.items.length === 0 ? (
        <EmptyState title="Nothing has happened on the platform yet." />
      ) : (
        <>
          <ul
            aria-label="Platform audit entries"
            className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface"
          >
            {log.data.items.map((entry) => {
              const details = detailText(entry.details);
              return (
                <li key={entry.id} className="flex flex-col gap-1 px-4 py-3">
                  <span>
                    {describePlatformAction(entry.action, entry.operatorId !== null, entry.details)}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {format(new Date(entry.createdAt), 'd MMM yyyy, HH:mm')}
                    {entry.targetId ? ` · ${entry.targetType} ${entry.targetId}` : ''}
                  </span>
                  {details ? <span className="text-sm">{details}</span> : null}
                </li>
              );
            })}
          </ul>
          <Pagination
            page={log.data.page}
            pageSize={log.data.pageSize}
            total={log.data.total}
            onPage={(next) => {
              setParams({ page: String(next) });
            }}
          />
        </>
      )}
    </>
  );
}
