import { format } from 'date-fns';
import { ArrowLeft, CircleCheck } from 'lucide-react';
import { useRef } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { useAcknowledge, usePost, type Post } from './api';
import { Markdown } from './Markdown';
import { Byline, PostChips } from './PostMeta';

function Acknowledgement({ post }: { post: Post }) {
  const acknowledge = useAcknowledge(post.id);
  const sent = useRef(false);
  if (!post.requiresAck) return null;
  if (post.acknowledgedAt) {
    return (
      <p className="flex items-center gap-2 rounded-panel border border-success/30 bg-success/10 p-panel">
        <CircleCheck aria-hidden="true" className="size-5 text-success" />
        Acknowledged on {format(new Date(post.acknowledgedAt), 'd MMMM yyyy')}.
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 rounded-panel border border-warning/30 bg-warning/10 p-panel">
      <p>Your organisation asks you to confirm you have read this.</p>
      <FormError error={acknowledge.error} />
      <Button
        disabled={acknowledge.isPending}
        onClick={() => {
          if (sent.current) return;
          sent.current = true;
          acknowledge.mutate(undefined, {
            onError: () => {
              sent.current = false;
            },
          });
        }}
      >
        Acknowledge
      </Button>
    </div>
  );
}

export function PostPage() {
  const { postId = '' } = useParams();
  const { slug } = useWorkspace();
  const post = usePost(postId);
  const back = (
    <Link
      to={`/w/${slug}/posts`}
      className="inline-flex items-center gap-1 self-start text-sm font-semibold text-primary underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Back to News
    </Link>
  );

  if (post.isError) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        {isApiError(post.error) && post.error.status === 404 ? (
          <p className="text-ink-muted">This post isn't available.</p>
        ) : (
          <ErrorState error={post.error} onRetry={() => void post.refetch()} />
        )}
      </div>
    );
  }
  if (!post.data) return <LoadingRows label="Loading the post" />;
  const data = post.data;

  return (
    <article className="flex max-w-3xl flex-col gap-5">
      {back}
      {data.coverUrl ? (
        <img
          src={data.coverUrl}
          alt=""
          className="aspect-[3/1] w-full rounded-panel border border-line object-cover"
        />
      ) : null}
      <PostChips post={data} />
      <h1 className="text-3xl">{data.title}</h1>
      <Byline post={data} />
      <Markdown source={data.bodyMd} />
      <Acknowledgement post={data} />
    </article>
  );
}
