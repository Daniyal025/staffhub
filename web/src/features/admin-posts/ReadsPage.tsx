import { format } from 'date-fns';
import { Link, useParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { PersonRow } from '@/components/person-row';
import { LoadingRows } from '@/components/ui/skeleton';
import { useAdminPost, useReadStatistics } from './api';

/** Who has acknowledged an announcement and who has not yet, as two lists. */
export function ReadsPage() {
  const { postId = '' } = useParams();
  const { slug } = useWorkspace();
  const post = useAdminPost(postId);
  const reads = useReadStatistics(postId);
  const failed = post.error ?? reads.error;

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={`/w/${slug}/admin/posts/${postId}`}
        className="self-start text-sm font-semibold text-primary underline"
      >
        Back to the post
      </Link>
      {failed ? (
        <ErrorState error={failed} onRetry={() => Promise.all([post.refetch(), reads.refetch()])} />
      ) : !post.data || !reads.data ? (
        <LoadingRows label="Loading who has read it" />
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Who has read "{post.data.title}"</h1>
            <p className="tabular text-lg">
              {`${String(reads.data.acknowledgedCount)} of ${String(reads.data.audienceCount)} people have acknowledged`}
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <section
              aria-labelledby="reads-done"
              className="rounded-panel border border-line bg-surface p-panel"
            >
              <h2 id="reads-done" className="mb-3 text-lg">
                Acknowledged
              </h2>
              {reads.data.acknowledged.length === 0 ? (
                <p className="text-ink-muted">No one yet.</p>
              ) : (
                <ul aria-labelledby="reads-done" className="flex flex-col gap-1">
                  {reads.data.acknowledged.map(({ user, acknowledgedAt }) => (
                    <li key={user.id}>
                      <PersonRow
                        person={user}
                        slug={slug}
                        detail={
                          <span className="text-sm text-ink-muted">
                            {format(new Date(acknowledgedAt), 'd MMM, HH:mm')}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section
              aria-labelledby="reads-pending"
              className="rounded-panel border border-line bg-surface p-panel"
            >
              <h2 id="reads-pending" className="mb-3 text-lg">
                Not yet acknowledged
              </h2>
              {reads.data.pending.length === 0 ? (
                <p className="text-ink-muted">Everyone has acknowledged it.</p>
              ) : (
                <ul aria-labelledby="reads-pending" className="flex flex-col gap-1">
                  {reads.data.pending.map((user) => (
                    <li key={user.id}>
                      <PersonRow person={user} slug={slug} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
