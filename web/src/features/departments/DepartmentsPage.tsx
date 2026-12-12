import { Link } from 'react-router';
import { useUser, useWorkspace } from '@/app/session';
import { buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartments } from './api';

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function DepartmentsPage() {
  const { slug } = useWorkspace();
  const departments = useDepartments();
  const isAdmin = useUser().role !== 'employee';
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl">Departments</h1>
      {departments.isError ? (
        <ErrorState error={departments.error} onRetry={() => departments.refetch()} />
      ) : !departments.data ? (
        <LoadingRows label="Loading departments" />
      ) : departments.data.length === 0 ? (
        <EmptyState
          title="No departments yet."
          action={
            isAdmin ? (
              <Link to={`/w/${slug}/admin/departments`} className={buttonVariants()}>
                Add a department
              </Link>
            ) : (
              <p className="text-sm text-ink-muted">Ask an admin to add your departments.</p>
            )
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {departments.data.map((d) => (
            <li
              key={d.id}
              className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-panel"
            >
              <h2 className="text-xl">
                <Link to={`/w/${slug}/departments/${d.slug}`} className="hover:underline">
                  {d.name}
                </Link>
              </h2>
              {d.description ? <p className="text-ink-muted">{d.description}</p> : null}
              <p className="flex flex-wrap gap-x-4 text-sm text-ink-muted">
                {d.head ? <span>Led by {d.head.fullName}</span> : null}
                <span className="tabular">{people(d.memberCount)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
