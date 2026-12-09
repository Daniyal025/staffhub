import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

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
