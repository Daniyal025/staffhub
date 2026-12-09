import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

/** People, posts and documents matching q; nothing is asked for an empty q. */
export function useSearch(q: string, limit: number) {
  const query = q.trim();
  return useQuery({
    queryKey: ['search', query, limit],
    enabled: query.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/search', { params: { query: { q: query, limit } } })),
  });
}
