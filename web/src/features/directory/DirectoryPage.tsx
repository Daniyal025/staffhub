import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useUser, useWorkspace } from '@/app/session';
import { Button, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { Avatar } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartments } from '@/features/departments/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDirectory } from './api';

const PAGE_SIZE = 25;

export function DirectoryPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const isAdmin = useUser().role !== 'employee';
  const q = params.get('q') ?? '';
  const departmentId = params.get('departmentId') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const settled = useDebouncedValue(draft.trim(), 250);
  const departments = useDepartments();

  const update = (changes: Record<string, string>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        next.delete('page');
        if (changes.page) next.set('page', changes.page);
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

  const directory = useDirectory({
    page,
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(departmentId ? { departmentId } : {}),
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl">Directory</h1>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="directory-q">Search people</Label>
          <Input
            id="directory-q"
            type="search"
            placeholder="Name, job title or email"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5 sm:w-64">
          <Label htmlFor="directory-department">Department</Label>
          <Select
            id="directory-department"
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
      </div>
      {directory.isError ? (
        <ErrorState error={directory.error} onRetry={() => directory.refetch()} />
      ) : !directory.data ? (
        <LoadingRows label="Loading the directory" />
      ) : directory.data.items.length === 0 ? (
        <EmptyState
          title={q ? `No one matches "${q}".` : 'No one here yet.'}
          action={
            q ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDraft('');
                  update({ q: '' });
                }}
              >
                Clear the search
              </Button>
            ) : isAdmin ? (
              <Link to={`/w/${slug}/admin/users`} className={buttonVariants()}>
                Invite people
              </Link>
            ) : (
              <p className="text-sm text-ink-muted">Ask an admin to invite your colleagues.</p>
            )
          }
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {directory.data.items.map((person) => (
            <li
              key={person.id}
              className="flex items-start gap-3 rounded-panel border border-line bg-surface p-4"
            >
              <Avatar name={person.fullName} src={person.avatarUrl} />
              <div className="flex min-w-0 flex-col">
                <Link
                  to={`/w/${slug}/directory/${person.id}`}
                  className="font-semibold hover:underline"
                >
                  {person.fullName}
                </Link>
                <span className="text-sm text-ink-muted">
                  {[person.jobTitle, person.departmentName].filter(Boolean).join(', ')}
                </span>
                <a
                  href={`mailto:${person.email}`}
                  className="truncate text-sm text-primary underline"
                >
                  {person.email}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
      {directory.data ? (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={directory.data.total}
          onPage={(next) => {
            update({ page: String(next) });
          }}
        />
      ) : null}
    </div>
  );
}
