import { useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { NotFoundHere } from '@/components/not-found-here';
import { PersonRow } from '@/components/person-row';
import { SafeLink } from '@/components/safe-link';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDepartment } from './api';

export function DepartmentPage() {
  const { deptSlug = '' } = useParams();
  const { slug } = useWorkspace();
  const department = useDepartment(deptSlug);

  if (department.isError) {
    return isApiError(department.error) && department.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that department."
        back={`/w/${slug}/departments`}
        backLabel="Back to departments"
      />
    ) : (
      <ErrorState error={department.error} onRetry={() => void department.refetch()} />
    );
  }
  if (!department.data) return <LoadingRows label="Loading the department" />;
  const d = department.data;
  const links = [...d.links].sort((a, b) => a.position - b.position);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">{d.name}</h1>
        {d.description ? <p className="max-w-prose text-ink-muted">{d.description}</p> : null}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="dept-people"
          className="rounded-panel border border-line bg-surface p-panel"
        >
          <h2 id="dept-people" className="mb-3 text-lg">
            People
          </h2>
          {d.members.length === 0 ? (
            <p className="text-ink-muted">No one is in this department yet.</p>
          ) : (
            <ul className="grid gap-1 sm:grid-cols-2">
              {d.members.map((person) => (
                <li key={person.id}>
                  <PersonRow
                    person={person}
                    slug={slug}
                    detail={
                      d.head?.id === person.id ? (
                        <span className="text-sm font-semibold text-primary">
                          Head of department
                        </span>
                      ) : null
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section
          aria-labelledby="dept-links"
          className="self-start rounded-panel border border-line bg-surface p-panel"
        >
          <h2 id="dept-links" className="mb-3 text-lg">
            Quick links
          </h2>
          {links.length === 0 ? (
            <p className="text-ink-muted">No links yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {links.map((link) => (
                <li key={link.id}>
                  <SafeLink href={link.url}>{link.label}</SafeLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
