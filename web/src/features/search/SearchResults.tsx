import { format } from 'date-fns';
import { FileText, Newspaper } from 'lucide-react';
import { Link } from 'react-router';
import type { components } from '@/api/schema';
import { Avatar } from '@/components/ui/avatar';

export type SearchResultsData = components['schemas']['SearchResults'];

const isEmpty = (r: SearchResultsData) =>
  r.people.length === 0 && r.posts.length === 0 && r.documents.length === 0;

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="px-2 text-sm font-semibold text-ink-muted">{title}</h3>
      <ul className="flex flex-col">{children}</ul>
    </div>
  );
}

const rowClasses = 'flex items-center gap-3 rounded-control px-2 py-2 hover:bg-ink/5';

/** Results grouped as People, Posts and Documents, each row linking to its page. */
export function SearchResults({
  slug,
  q,
  results,
  onNavigate,
}: {
  slug: string;
  q: string;
  results: SearchResultsData;
  onNavigate?: () => void;
}) {
  if (isEmpty(results)) {
    return <p className="px-2 py-3 text-ink-muted">Nothing matches "{q.trim()}".</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {results.people.length > 0 ? (
        <Group title="People">
          {results.people.map((person) => (
            <li key={person.id}>
              <Link
                to={`/w/${slug}/directory/${person.id}`}
                className={rowClasses}
                onClick={onNavigate}
              >
                <Avatar name={person.fullName} src={person.avatarUrl} size="sm" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{person.fullName}</span>
                  <span className="truncate text-sm text-ink-muted">
                    {[person.jobTitle, person.department?.name].filter(Boolean).join(', ')}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {results.posts.length > 0 ? (
        <Group title="Posts">
          {results.posts.map((post) => (
            <li key={post.id}>
              <Link to={`/w/${slug}/posts/${post.id}`} className={rowClasses} onClick={onNavigate}>
                <Newspaper aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{post.title}</span>
                  <span className="text-sm text-ink-muted">
                    {format(new Date(post.publishedAt), 'd MMM yyyy')}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {results.documents.length > 0 ? (
        <Group title="Documents">
          {results.documents.map((doc) => (
            <li key={doc.id}>
              <Link
                to={`/w/${slug}/documents/${doc.id}`}
                className={rowClasses}
                onClick={onNavigate}
              >
                <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{doc.title}</span>
                  <span className="text-sm text-ink-muted">
                    {doc.folder ? `In ${doc.folder.name}` : 'Not in a folder'}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
    </div>
  );
}
