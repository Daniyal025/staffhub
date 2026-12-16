import { format } from 'date-fns';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { Field, Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  OPERATOR_PAGE_SIZE,
  REPORT_STATUS,
  useAbuseReports,
  useResolveReport,
  type AbuseReport,
} from './api';

const CLOSE = {
  resolved: { verb: 'Resolve', variant: 'primary' },
  dismissed: { verb: 'Dismiss', variant: 'secondary' },
} as const;

function CloseReport({
  report,
  status,
}: {
  report: AbuseReport;
  status: 'resolved' | 'dismissed';
}) {
  const resolve = useResolveReport();
  const [note, setNote] = useState('');
  const { verb, variant } = CLOSE[status];
  const id = `note-${status}-${report.id}`;
  return (
    <ConfirmDialog
      trigger={
        <Button size="sm" variant={variant}>
          {verb}
        </Button>
      }
      title={`${verb} this report?`}
      description={
        status === 'resolved'
          ? 'Use this when you acted on it.'
          : 'Use this when it needs no action.'
      }
      confirmLabel={verb}
      onConfirm={() => resolve.mutateAsync({ id: report.id, status, note })}
    >
      <Field id={id} label="Note (optional)">
        <Textarea
          id={id}
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Field>
    </ConfirmDialog>
  );
}

const CATEGORY: Record<string, string> = {
  spam: 'Spam',
  phishing: 'Phishing',
  illegal: 'Illegal content',
  harassment: 'Harassment',
  other: 'Other',
};

export function AbuseReportsPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const raw = params.get('status') ?? '';
  const status = raw in REPORT_STATUS ? (raw as AbuseReport['status']) : undefined;
  const reports = useAbuseReports({
    page,
    pageSize: OPERATOR_PAGE_SIZE,
    ...(status && { status }),
  });

  const set = (changes: Record<string, string>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        if (!('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  return (
    <>
      <h1 className="text-3xl">Abuse reports</h1>
      <div className="flex flex-col gap-1.5 self-start">
        <Label htmlFor="reports-status">Status</Label>
        <Select
          id="reports-status"
          value={status ?? ''}
          onChange={(event) => {
            set({ status: event.target.value });
          }}
        >
          <option value="">Any status</option>
          {(Object.keys(REPORT_STATUS) as AbuseReport['status'][]).map((s) => (
            <option key={s} value={s}>
              {REPORT_STATUS[s].label}
            </option>
          ))}
        </Select>
      </div>
      {reports.isError ? (
        <ErrorState error={reports.error} onRetry={() => reports.refetch()} />
      ) : !reports.data ? (
        <LoadingRows label="Loading abuse reports" />
      ) : reports.data.items.length === 0 ? (
        <EmptyState title="No abuse reports here." />
      ) : (
        <>
          <ul aria-label="Abuse reports" className="flex flex-col gap-3">
            {reports.data.items.map((report) => {
              const chip = REPORT_STATUS[report.status];
              return (
                <li
                  key={report.id}
                  className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-panel"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold">
                      {CATEGORY[report.category] ?? report.category} in {report.workspaceSlug}
                    </span>
                    <StatusChip tone={chip.tone} icon={chip.icon} label={chip.label} />
                    <span className="text-sm text-ink-muted">
                      {format(new Date(report.createdAt), 'd MMM yyyy, HH:mm')}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap">{report.details}</p>
                  <p className="text-sm text-ink-muted">From {report.reporterEmail}</p>
                  {report.resolutionNote ? (
                    <p className="text-sm">Note: {report.resolutionNote}</p>
                  ) : null}
                  {report.status === 'open' ? (
                    <div className="flex gap-2">
                      <CloseReport report={report} status="resolved" />
                      <CloseReport report={report} status="dismissed" />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Pagination
            page={reports.data.page}
            pageSize={reports.data.pageSize}
            total={reports.data.total}
            onPage={(next) => {
              set({ page: String(next) });
            }}
          />
        </>
      )}
    </>
  );
}
