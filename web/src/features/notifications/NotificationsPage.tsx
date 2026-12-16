import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { LoadingRows } from '@/components/ui/skeleton';
import { useMarkAllRead, useNotifications, useUnreadCount } from './api';
import { NotificationItem } from './NotificationItem';

const PAGE_SIZE = 20;

export function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useNotifications({
    page,
    pageSize: PAGE_SIZE,
    ...(unreadOnly ? { unread: true } : {}),
  });
  const unread = useUnreadCount();
  const markAll = useMarkAllRead();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Notifications</h1>
        {(unread.data ?? 0) > 0 ? (
          <Button
            variant="secondary"
            disabled={markAll.isPending}
            onClick={() => {
              markAll.mutate();
            }}
          >
            Mark all as read
          </Button>
        ) : null}
      </div>
      <label className="flex items-center gap-2 self-start">
        <Checkbox
          checked={unreadOnly}
          onChange={(event) => {
            setUnreadOnly(event.target.checked);
            setPage(1);
          }}
        />
        Unread only
      </label>
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <LoadingRows label="Loading notifications" />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          title={unreadOnly ? "You're all caught up." : 'No notifications yet.'}
          action={
            <p className="text-sm text-ink-muted">
              Leave decisions, ticket updates and new announcements appear here.
            </p>
          }
        />
      ) : (
        <div className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-2">
          {list.data.items.map((n) => (
            <NotificationItem key={n.id} notification={n} />
          ))}
        </div>
      )}
      {list.data ? (
        <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
      ) : null}
    </div>
  );
}
