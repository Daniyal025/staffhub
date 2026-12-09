import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

/** The public name of a workspace, for its sign-in page. */
export function useWorkspaceInfo(slug: string) {
  return useQuery({
    queryKey: ['workspace-info', slug],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/workspaces/{slug}', { params: { path: { slug } } })),
    staleTime: Infinity,
  });
}
