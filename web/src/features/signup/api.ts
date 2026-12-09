import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { useDebouncedValue } from '@/lib/use-debounced-value';

/** Asks whether a workspace name is free, 400 ms after typing stops. */
export function useWorkspaceAvailability(name: string) {
  const settled = useDebouncedValue(name.trim().toLowerCase(), 400);
  return useQuery({
    queryKey: ['workspace-availability', settled],
    enabled: settled.length > 0,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/signup/workspace-availability', {
          params: { query: { workspace: settled } },
        }),
      ),
    staleTime: 60_000,
  });
}
