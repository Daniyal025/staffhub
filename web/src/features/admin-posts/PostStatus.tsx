import { Archive, CircleCheck, Clock, Pencil } from 'lucide-react';
import { StatusChip } from '@/components/status-chip';
import type { AdminPost } from './api';

/** Published with a publish time still ahead: the API calls it published, people see it later. */
export function isScheduled(post: Pick<AdminPost, 'status' | 'publishedAt'>, now = new Date()) {
  return (
    post.status === 'published' &&
    post.publishedAt !== null &&
    new Date(post.publishedAt).getTime() > now.getTime()
  );
}

/** A post's state as a chip: draft, scheduled, published or archived. */
export function PostStatus({ post }: { post: Pick<AdminPost, 'status' | 'publishedAt'> }) {
  if (isScheduled(post)) return <StatusChip tone="info" icon={Clock} label="Scheduled" />;
  switch (post.status) {
    case 'draft':
      return <StatusChip tone="neutral" icon={Pencil} label="Draft" />;
    case 'published':
      return <StatusChip tone="success" icon={CircleCheck} label="Published" />;
    case 'archived':
      return <StatusChip tone="neutral" icon={Archive} label="Archived" />;
  }
}
