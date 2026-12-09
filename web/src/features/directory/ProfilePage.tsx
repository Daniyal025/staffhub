import { format, parseISO } from 'date-fns';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { NotFoundHere } from '@/components/not-found-here';
import { PersonRow } from '@/components/person-row';
import { Avatar } from '@/components/ui/avatar';
import { LoadingRows } from '@/components/ui/skeleton';
import { useProfile } from './api';

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ProfilePage() {
  const { userId = '' } = useParams();
  const { slug } = useWorkspace();
  const profile = useProfile(userId);

  if (profile.isError) {
    return isApiError(profile.error) && profile.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that person."
        back={`/w/${slug}/directory`}
        backLabel="Back to the directory"
      />
    ) : (
      <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
    );
  }
  if (!profile.data) return <LoadingRows label="Loading the profile" />;
  const p = profile.data;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex items-center gap-5">
        <Avatar name={p.fullName} src={p.avatarUrl} size="lg" />
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">{p.fullName}</h1>
          <p className="text-lg text-ink-muted">{p.jobTitle}</p>
        </div>
      </div>
      <dl className="grid gap-4 rounded-panel border border-line bg-surface p-panel sm:grid-cols-2">
        <Detail label="Email">
          <a href={`mailto:${p.email}`} className="text-primary underline">
            {p.email}
          </a>
        </Detail>
        {p.phone ? (
          <Detail label="Phone">
            <a href={telHref(p.phone)} className="text-primary underline">
              {p.phone}
            </a>
          </Detail>
        ) : null}
        {p.extension ? <Detail label="Extension">{p.extension}</Detail> : null}
        {p.departmentId && p.departmentName ? (
          <Detail label="Department">
            <Link
              to={`/w/${slug}/directory?departmentId=${p.departmentId}`}
              className="text-primary underline"
            >
              {p.departmentName}
            </Link>
          </Detail>
        ) : null}
        {p.location ? <Detail label="Location">{p.location}</Detail> : null}
        {p.hiredOn ? (
          <Detail label="Joined">{format(parseISO(p.hiredOn), 'd MMMM yyyy')}</Detail>
        ) : null}
      </dl>
      {p.manager ? (
        <section aria-labelledby="profile-manager" className="flex flex-col gap-2">
          <h2 id="profile-manager" className="text-lg">
            Reports to
          </h2>
          <PersonRow person={p.manager} slug={slug} />
        </section>
      ) : null}
      {p.directReports.length > 0 ? (
        <section aria-labelledby="profile-reports" className="flex flex-col gap-2">
          <h2 id="profile-reports" className="text-lg">
            Direct reports
          </h2>
          <ul className="grid gap-1 sm:grid-cols-2">
            {p.directReports.map((person) => (
              <li key={person.id}>
                <PersonRow person={person} slug={slug} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
