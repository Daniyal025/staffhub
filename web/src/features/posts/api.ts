import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type Post = components['schemas']['FeedPostDetail'];
export type FeedPost = components['schemas']['FeedPost'];

export interface PostsFeedParams {
  page?: number;
  pageSize?: number;
  kind?: 'news' | 'announcement';
  q?: string;
}

export function usePostsFeed(params: PostsFeedParams) {
  return useQuery({
    queryKey: ['posts', params],
    placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.GET('/api/v1/posts', { params: { query: params } })),
  });
}

export function usePost(id: string) {
  return useQuery({
    queryKey: ['post', id],
    queryFn: async () => unwrap(await api.GET('/api/v1/posts/{id}', { params: { path: { id } } })),
  });
}

/** Confirms the reader has read an announcement; the post, feed and Home update in place. */
export function useAcknowledge(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(await api.POST('/api/v1/posts/{id}/acknowledge', { params: { path: { id } } })),
    onSuccess: ({ acknowledgedAt }) => {
      queryClient.setQueryData<Post>(['post', id], (post) =>
        post ? { ...post, acknowledgedAt } : post,
      );
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
