import { formatDistanceStrict } from 'date-fns';
import { useNavigate } from 'react-router';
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
  const navigate = useNavigate();
  const markRead = useMarkRead();
  const now = useNow();
  const unread = notification.readAt === null;
  const href = notificationHref(slug, notification.link);

  return (
    <button
      type="button"
      onClick={() => {
        if (unread) markRead.mutate(notification.id);
        onOpen?.();
        if (href) void navigate(href);
      }}
      className={cn(
        'flex w-full items-start gap-3 rounded-control px-3 py-2 text-left hover:bg-ink/5',
        unread && 'bg-primary-soft/60',
      )}
    >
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
    </button>
  );
}
