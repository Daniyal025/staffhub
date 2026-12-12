import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export const dashboardKey = ['dashboard'] as const;

/** The signed-in person's home summary; changes elsewhere invalidate ['dashboard']. */
export function useDashboard() {
  return useQuery({
    queryKey: dashboardKey,
    queryFn: async () => unwrap(await api.GET('/api/v1/dashboard')),
  });
}
