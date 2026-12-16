import { createColumnHelper } from '@tanstack/react-table';
import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { StatusChip } from '@/components/status-chip';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import {
  OPERATOR_PAGE_SIZE,
  useWorkspaces,
  WORKSPACE_STATUS,
  type OperatorWorkspace,
  type WorkspaceStatus,
} from './api';

const column = createColumnHelper<OperatorWorkspace>();

export function WorkspaceStatusChip({ status }: { status: WorkspaceStatus }) {
  const { label, tone, icon } = WORKSPACE_STATUS[status];
  return <StatusChip tone={tone} icon={icon} label={label} />;
}

export function WorkspacesPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const statusParam = params.get('status') ?? '';
  const status = statusParam in WORKSPACE_STATUS ? (statusParam as WorkspaceStatus) : undefined;
  const q = params.get('q') ?? '';
  const demos = params.get('demos') === 'true';
  const [draft, setDraft] = useState(q);
  const settled = useDebouncedValue(draft.trim(), 250);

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

  const list = useWorkspaces({
    page,
    pageSize: OPERATOR_PAGE_SIZE,
    ...(status && { status }),
    ...(q && { q }),
    ...(demos && { includeSandboxes: 'true' as const }),
  });

  const columns = [
    column.accessor('name', {
      header: 'Workspace',
      cell: (info) => (
        <Link
          to={`/operator/workspaces/${info.row.original.id}`}
          className="font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.accessor('slug', {
      header: 'URL name',
      cell: (info) => (
        <span>
          {info.getValue()}
          {info.row.original.isSandbox ? <span className="text-ink-muted"> (demo)</span> : null}
        </span>
      ),
    }),
    column.accessor('status', {
      header: 'Status',
      cell: (info) => <WorkspaceStatusChip status={info.getValue()} />,
    }),
    column.display({
      id: 'people',
      header: 'People',
      cell: (info) =>
        `${String(info.row.original.userCount)} of ${String(info.row.original.maxUsers)}`,
    }),
    column.accessor('createdAt', {
      header: 'Created',
      cell: (info) => format(new Date(info.getValue()), 'd MMM yyyy'),
    }),
    column.accessor('lastActiveAt', {
      header: 'Last active',
      cell: (info) => {
        const at = info.getValue();
        return at ? format(new Date(at), 'd MMM yyyy') : 'Never';
      },
    }),
  ];

  return (
    <>
      <h1 className="text-3xl">Workspaces</h1>
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-60 flex-col gap-1.5">
          <Label htmlFor="ws-q">Search workspaces</Label>
          <Input
            id="ws-q"
            type="search"
            placeholder="Name or URL name"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ws-status">Status</Label>
          <Select
            id="ws-status"
            value={status ?? ''}
            onChange={(event) => {
              update({ status: event.target.value });
            }}
          >
            <option value="">Any status</option>
            {(Object.keys(WORKSPACE_STATUS) as WorkspaceStatus[]).map((s) => (
              <option key={s} value={s}>
                {WORKSPACE_STATUS[s].label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <Checkbox
            id="ws-demos"
            checked={demos}
            onChange={(event) => {
              update({ demos: event.target.checked ? 'true' : '' });
            }}
          />
          <Label htmlFor="ws-demos">Include demos</Label>
        </div>
      </div>
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <LoadingRows label="Loading workspaces" />
      ) : (
        <DataTable
          caption="Workspaces"
          columns={columns}
          data={list.data.items}
          empty={<EmptyState title="No workspaces match." />}
          page={{
            page: list.data.page,
            pageSize: list.data.pageSize,
            total: list.data.total,
            onPage: (next) => {
              update({ page: String(next) });
            },
          }}
        />
      )}
    </>
  );
}
