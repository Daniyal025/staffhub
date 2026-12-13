import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

/** The admin overview: queues, headcount, storage and seats. */
export function useAdminDashboard() {
  return useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: async () => unwrap(await api.GET('/api/v1/admin/dashboard')),
  });
}
