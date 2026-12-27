import { format } from 'date-fns';
import { CircleCheck, Megaphone, Newspaper, Pin, TriangleAlert } from 'lucide-react';
import { StatusChip } from '@/components/status-chip';
import type { FeedPost } from './api';
import { productName } from '@/lib/product';

/** Kind, pin and acknowledgement chips for a post. */
export function PostChips({ post }: { post: FeedPost }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {post.kind === 'announcement' ? (
        <StatusChip tone="info" icon={Megaphone} label="Announcement" />
      ) : (
        <StatusChip tone="neutral" icon={Newspaper} label="News" />
      )}
      {post.isPinned ? <StatusChip tone="neutral" icon={Pin} label="Pinned" /> : null}
      {post.requiresAck ? (
        post.acknowledgedAt ? (
          <StatusChip tone="success" icon={CircleCheck} label="Acknowledged" />
        ) : (
          <StatusChip tone="warning" icon={TriangleAlert} label="Needs acknowledging" />
        )
      ) : null}
    </div>
  );
}

/** "Alex Morgan, 1 December 2026" with the department a post is for. */
export function Byline({ post }: { post: FeedPost }) {
  return (
    <p className="flex flex-wrap gap-x-3 text-sm text-ink-muted">
      <span>{post.author?.fullName ?? productName}</span>
      <time dateTime={post.publishedAt}>{format(new Date(post.publishedAt), 'd MMMM yyyy')}</time>
      {post.department ? <span>For {post.department.name}</span> : null}
    </p>
  );
}
