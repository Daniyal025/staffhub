import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { PostStatus } from './PostStatus';
import {
  POSTS_PAGE_SIZE,
  useAdminPosts,
  type AdminPostListItem,
  type AdminPostsParams,
} from './api';

const column = createColumnHelper<AdminPostListItem>();

export function PostsAdminPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const kind = params.get('kind') ?? '';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const settled = useDebouncedValue(draft.trim(), 250);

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
    if (settled !== q) update({ q: settled });
    // Only the settled search text should write to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const filters = {
    ...(status && { status: status as AdminPostsParams['status'] }),
    ...(kind && { kind: kind as AdminPostsParams['kind'] }),
    ...(q && { q }),
  };
  const posts = useAdminPosts({ page, pageSize: POSTS_PAGE_SIZE, ...filters });
  const filtered = Object.keys(filters).length > 0;

  const columns = [
    column.accessor('title', {
      header: 'Title',
      cell: (info) => (
        <Link
          to={`/w/${slug}/admin/posts/${info.row.original.id}`}
          className="font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.display({
      id: 'status',
      header: 'Status',
      cell: (info) => <PostStatus post={info.row.original} />,
    }),
    column.accessor('kind', {
      header: 'Kind',
      cell: (info) => (info.getValue() === 'news' ? 'News' : 'Announcement'),
    }),
    column.accessor('department', {
      header: 'Audience',
      cell: (info) => info.getValue()?.name ?? 'Everyone',
    }),
    column.display({
      id: 'reads',
      header: 'Acknowledgements',
      cell: (info) => {
        const post = info.row.original;
        if (!post.requiresAck) return <span className="text-ink-muted">Not asked</span>;
        return (
          <Link
            to={`/w/${slug}/admin/posts/${post.id}/reads`}
            className="tabular text-primary underline"
          >
            {post.acknowledgedCount} read
          </Link>
        );
      },
    }),
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Posts</h1>
        <Link to={`/w/${slug}/admin/posts/new`} className={buttonVariants()}>
          <Plus aria-hidden="true" />
          New post
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="posts-q">Search posts</Label>
          <Input
            id="posts-q"
            type="search"
            placeholder="Title or summary"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="posts-status">Status</Label>
          <Select
            id="posts-status"
            value={status}
            onChange={(event) => {
              update({ status: event.target.value });
            }}
          >
            <option value="">Any status</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="posts-kind">Kind</Label>
          <Select
            id="posts-kind"
            value={kind}
            onChange={(event) => {
              update({ kind: event.target.value });
            }}
          >
            <option value="">News and announcements</option>
            <option value="news">News</option>
            <option value="announcement">Announcements</option>
          </Select>
        </div>
      </div>
      {posts.isError ? (
        <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
      ) : !posts.data ? (
        <LoadingRows label="Loading posts" />
      ) : (
        <DataTable
          caption="Posts"
          columns={columns}
          data={posts.data.items}
          empty={
            <EmptyState
              title={filtered ? 'No posts match these filters.' : 'No posts yet.'}
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDraft('');
                      update({ status: '', kind: '', q: '' });
                    }}
                  >
                    Clear the filters
                  </Button>
                ) : (
                  <Link to={`/w/${slug}/admin/posts/new`} className={buttonVariants()}>
                    Write the first post
                  </Link>
                )
              }
            />
          }
          page={{
            page: posts.data.page,
            pageSize: posts.data.pageSize,
            total: posts.data.total,
            onPage: (next) => {
              update({ page: String(next) });
            },
          }}
        />
      )}
    </>
  );
}
