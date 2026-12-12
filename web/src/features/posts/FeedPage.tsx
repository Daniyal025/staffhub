import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { Input } from '@/components/ui/input';
import { LoadingRows } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { usePostsFeed, type PostsFeedParams } from './api';
import { Byline, PostChips } from './PostMeta';

const PAGE_SIZE = 20;
const FILTERS = [
  { label: 'All', kind: null },
  { label: 'News', kind: 'news' },
  { label: 'Announcements', kind: 'announcement' },
] as const;

export function FeedPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const kindParam = params.get('kind');
  const kind = kindParam === 'news' || kindParam === 'announcement' ? kindParam : undefined;
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const query: PostsFeedParams = {
    page,
    pageSize: PAGE_SIZE,
    ...(kind ? { kind } : {}),
    ...(q ? { q } : {}),
  };
  const feed = usePostsFeed(query);

  const hrefFor = (next: { kind?: string | null; q?: string; page?: number }) => {
    const search = new URLSearchParams();
    const k = next.kind === undefined ? kind : next.kind;
    const term = next.q ?? q;
    if (k) search.set('kind', k);
    if (term) search.set('q', term);
    if (next.page && next.page > 1) search.set('page', String(next.page));
    const s = search.toString();
    return s ? `?${s}` : '';
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-3xl">News</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav
          aria-label="Filter posts"
          className="flex gap-1 rounded-control border border-line bg-surface p-1"
        >
          {FILTERS.map((f) => {
            const active = (f.kind ?? undefined) === kind;
            return (
              <Link
                key={f.label}
                to={{ search: hrefFor({ kind: f.kind, page: 1 }) }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm font-semibold text-ink-muted hover:text-ink',
                  active && 'bg-primary-soft text-primary hover:text-primary',
                )}
              >
                {f.label}
              </Link>
            );
          })}
        </nav>
        <form
          role="search"
          className="w-full sm:w-72"
          onSubmit={(event) => {
            event.preventDefault();
            setParams(new URLSearchParams(hrefFor({ q: draft.trim(), page: 1 }).slice(1)));
          }}
        >
          <Input
            type="search"
            aria-label="Search news"
            placeholder="Search news"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </form>
      </div>
      {feed.isError ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : !feed.data ? (
        <LoadingRows label="Loading news" />
      ) : feed.data.items.length === 0 ? (
        <EmptyState
          title={
            q
              ? `No posts match "${q}".`
              : 'No posts yet. Announcements from your organisation will appear here.'
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {feed.data.items.map((post) => (
            <article
              key={post.id}
              className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
            >
              <PostChips post={post} />
              <h2 className="text-xl">
                <Link to={`/w/${slug}/posts/${post.id}`} className="hover:underline">
                  {post.title}
                </Link>
              </h2>
              {post.summary ? <p className="text-ink-muted">{post.summary}</p> : null}
              <Byline post={post} />
            </article>
          ))}
        </div>
      )}
      {feed.data ? (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={feed.data.total}
          onPage={(next) => {
            setParams(new URLSearchParams(hrefFor({ page: next }).slice(1)));
          }}
        />
      ) : null}
    </div>
  );
}
