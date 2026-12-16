import { Bell } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LoadingRows } from '@/components/ui/skeleton';
import { useMarkAllRead, useNotifications, useUnreadCount } from './api';
import { NotificationItem } from './NotificationItem';

export function unreadLabel(count: number | undefined): string {
  if (count === undefined) return 'Notifications';
  if (count === 0) return 'No unread notifications';
  return count === 1 ? '1 unread notification' : `${count} unread notifications`;
}

export function NotificationBell() {
  const { slug } = useWorkspace();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const latest = useNotifications({ page: 1, pageSize: 10 }, open);
  const markAll = useMarkAllRead();
  const count = unread.data ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={unreadLabel(unread.data)}
          className="relative"
        >
          <Bell aria-hidden="true" />
          {count > 0 ? (
            <span
              aria-hidden="true"
              className="tabular absolute top-1 right-1 min-w-4 rounded-full bg-primary px-1 text-xs leading-4 font-bold text-on-primary"
            >
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Notifications" className="w-96 max-w-[calc(100vw-1rem)]">
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <h2 className="text-base">Notifications</h2>
          {count > 0 ? (
            <Button
              variant="link"
              size="sm"
              disabled={markAll.isPending}
              onClick={() => {
                markAll.mutate();
              }}
            >
              Mark all as read
            </Button>
          ) : null}
        </div>
        <div className="flex max-h-96 flex-col gap-1 overflow-y-auto">
          {latest.isError ? (
            <ErrorState error={latest.error} onRetry={() => latest.refetch()} />
          ) : !latest.data ? (
            <LoadingRows rows={3} label="Loading notifications" />
          ) : latest.data.items.length === 0 ? (
            <EmptyState
              title="No notifications yet."
              action={
                <p className="text-sm text-ink-muted">
                  Leave decisions, ticket updates and new announcements appear here.
                </p>
              }
            />
          ) : (
            latest.data.items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                onOpen={() => {
                  setOpen(false);
                }}
              />
            ))
          )}
        </div>
        <div className="border-t border-line px-2 pt-2">
          <Link
            to={`/w/${slug}/notifications`}
            className="text-sm font-semibold text-primary underline"
            onClick={() => {
              setOpen(false);
            }}
          >
            See all notifications
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
