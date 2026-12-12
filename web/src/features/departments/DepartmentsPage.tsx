import { Link } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartments } from './api';

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function DepartmentsPage() {
  const { slug } = useWorkspace();
  const departments = useDepartments();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl">Departments</h1>
      {departments.isError ? (
        <ErrorState error={departments.error} onRetry={() => void departments.refetch()} />
      ) : !departments.data ? (
        <LoadingRows label="Loading departments" />
      ) : departments.data.length === 0 ? (
        <EmptyState title="No departments yet." />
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
