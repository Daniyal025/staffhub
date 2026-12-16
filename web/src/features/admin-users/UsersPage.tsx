import { createColumnHelper } from '@tanstack/react-table';
import { CircleCheck, CircleMinus, Download, Upload, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { StatusChip } from '@/components/status-chip';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartments } from '@/features/departments/api';
import { downloadFile } from '@/lib/download';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { InviteDialog } from './InviteDialog';
import { USERS_PAGE_SIZE, useAdminUsers, type AdminUser, type AdminUsersParams } from './api';

const ROLE_LABEL: Record<AdminUser['role'], string> = {
  employee: 'Employee',
  admin: 'Admin',
  owner: 'Owner',
};

/** A person's status as a chip: deleted accounts, deactivated ones and active ones. */
export function UserStatus({ user }: { user: Pick<AdminUser, 'isActive' | 'isDeleted'> }) {
  if (user.isDeleted) return <StatusChip tone="neutral" icon={UserX} label="Deleted account" />;
  return user.isActive ? (
    <StatusChip tone="success" icon={CircleCheck} label="Active" />
  ) : (
    <StatusChip tone="neutral" icon={CircleMinus} label="Deactivated" />
  );
}

const column = createColumnHelper<AdminUser>();

export function UsersPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const search = params.get('search') ?? '';
  const departmentId = params.get('departmentId') ?? '';
  const role = params.get('role') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(search);
  const settled = useDebouncedValue(draft.trim(), 250);
  const departments = useDepartments();
  const [exportError, setExportError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);

  const update = (changes: Record<string, string>) => {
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

  useEffect(() => {
    if (settled !== search) update({ search: settled });
    // Only the settled search text should write to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const filters = {
    ...(search && { search }),
    ...(departmentId && { departmentId }),
    ...(role && { role: role as AdminUsersParams['role'] }),
    ...(status && { status: status as AdminUsersParams['status'] }),
  };
  const users = useAdminUsers({ page, pageSize: USERS_PAGE_SIZE, ...filters });

  const columns = [
    column.accessor('fullName', {
      header: 'Name',
      cell: (info) => (
        <Link
          to={`/w/${slug}/admin/users/${info.row.original.id}`}
          className="font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.accessor('email', { header: 'Email' }),
    column.accessor('departmentName', {
      header: 'Department',
      cell: (info) => info.getValue() ?? <span className="text-ink-muted">None</span>,
    }),
    column.accessor('role', { header: 'Role', cell: (info) => ROLE_LABEL[info.getValue()] }),
    column.display({
      id: 'status',
      header: 'Status',
      cell: (info) => <UserStatus user={info.row.original} />,
    }),
  ];

  const filtered = Object.keys(filters).length > 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Users</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={exporting}
            onClick={() => {
              setExporting(true);
              setExportError(null);
              downloadFile('/api/v1/admin/users/export.csv', filters, 'staffhub-users.csv')
                .catch(setExportError)
                .finally(() => {
                  setExporting(false);
                });
            }}
          >
            <Download aria-hidden="true" />
            Export CSV
          </Button>
          <Link
            to={`/w/${slug}/admin/users/import`}
            className={buttonVariants({ variant: 'secondary' })}
          >
            <Upload aria-hidden="true" />
            Import from CSV
          </Link>
          <InviteDialog />
        </div>
      </div>
      <FormError error={exportError} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="users-search">Search people</Label>
          <Input
            id="users-search"
            type="search"
            placeholder="Name or email"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="users-department">Department</Label>
          <Select
            id="users-department"
            value={departmentId}
            onChange={(event) => {
              update({ departmentId: event.target.value });
            }}
          >
            <option value="">All departments</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="users-role">Role</Label>
          <Select
            id="users-role"
            value={role}
            onChange={(event) => {
              update({ role: event.target.value });
            }}
          >
            <option value="">All roles</option>
            <option value="employee">Employee</option>
            <option value="admin">Admin</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="users-status">Status</Label>
          <Select
            id="users-status"
            value={status}
            onChange={(event) => {
              update({ status: event.target.value });
            }}
          >
            <option value="">Everyone</option>
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
          </Select>
        </div>
      </div>
      {users.isError ? (
        <ErrorState error={users.error} onRetry={() => users.refetch()} />
      ) : !users.data ? (
        <LoadingRows label="Loading people" />
      ) : (
        <DataTable
          caption="People in this workspace"
          columns={columns}
          data={users.data.items}
          empty={
            <EmptyState
              title={filtered ? 'No one matches these filters.' : 'No one here yet.'}
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDraft('');
                      update({ search: '', departmentId: '', role: '', status: '' });
                    }}
                  >
                    Clear the filters
                  </Button>
                ) : null
              }
            />
          }
          page={{
            page: users.data.page,
            pageSize: users.data.pageSize,
            total: users.data.total,
            onPage: (next) => {
              update({ page: String(next) });
            },
          }}
        />
      )}
    </>
  );
}
