import { formatDistanceStrict } from 'date-fns';
import { Link } from 'react-router';
import type { components } from '@/api/schema';
import { useWorkspace } from '@/app/session';
import { useNow } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { notificationHref, useMarkRead } from './api';

export type Notification = components['schemas']['Notification'];

/** One notification: opening it marks it read and goes to what it is about. */
export function NotificationItem({
  notification,
  onOpen,
}: {
  notification: Notification;
  onOpen?: () => void;
}) {
  const { slug } = useWorkspace();
  const markRead = useMarkRead();
  const now = useNow();
  const unread = notification.readAt === null;
  const href = notificationHref(slug, notification.link);

  const className = cn(
    'flex w-full items-start gap-3 rounded-control px-3 py-2 text-left hover:bg-ink/5',
    unread && 'bg-primary-soft/60',
  );
  const open = () => {
    if (unread) markRead.mutate(notification.id);
    onOpen?.();
  };
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'mt-2 size-2 shrink-0 rounded-full',
          unread ? 'bg-primary' : 'bg-transparent',
        )}
      />
      <span className="flex min-w-0 flex-col">
        <span className={cn(unread && 'font-semibold')}>{notification.title}</span>
        {notification.body ? (
          <span className="truncate text-sm text-ink-muted">{notification.body}</span>
        ) : null}
        <span className="text-xs text-ink-muted">
          {formatDistanceStrict(new Date(notification.createdAt), now, { addSuffix: true })}
          {unread ? <span className="sr-only">, unread</span> : null}
        </span>
      </span>
    </>
  );

  // A link when it points somewhere, so it opens in a new tab and reads as a link.
  return href ? (
    <Link to={href} onClick={open} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={open} className={className}>
      {content}
    </button>
  );
}
