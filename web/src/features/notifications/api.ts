import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export interface NotificationParams {
  page?: number;
  pageSize?: number;
  unread?: boolean;
}

export const unreadCountKey = ['notifications', 'unread-count'] as const;

export function useNotifications(params: NotificationParams, enabled = true) {
  return useQuery({
    queryKey: ['notifications', params],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/notifications', {
          params: {
            query: {
              page: params.page,
              pageSize: params.pageSize,
              ...(params.unread ? { unread: 'true' as const } : {}),
            },
          },
        }),
      ),
  });
}

/** The bell's count, asked for every minute while the page is visible. */
export function useUnreadCount() {
  return useQuery({
    queryKey: unreadCountKey,
    queryFn: async () => unwrap(await api.GET('/api/v1/notifications/unread-count')).count,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.POST('/api/v1/notifications/{id}/read', { params: { path: { id } } }));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await api.POST('/api/v1/notifications/read-all')),
    onSuccess: () => {
      queryClient.setQueryData(unreadCountKey, 0);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

/** Where a notification opens: its API link inside this workspace, or nowhere. */
export function notificationHref(slug: string, link: string | null): string | null {
  if (!link?.startsWith('/') || link.startsWith('//')) return null;
  return `/w/${slug}${link}`;
}
