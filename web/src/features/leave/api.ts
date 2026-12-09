import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export function useLeaveTypes() {
  return useQuery({
    queryKey: ['leave', 'types'],
    queryFn: async () => unwrap(await api.GET('/api/v1/leave/types')).items,
  });
}

export function useHolidays(year: number) {
  return useQuery({
    queryKey: ['leave', 'holidays', year],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/holidays', { params: { query: { year } } })).items,
  });
}

export function useLeaveApprovals(params: { page?: number; pageSize?: number }, enabled = true) {
  return useQuery({
    queryKey: ['leave', 'approvals', params],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/approvals', { params: { query: params } })),
  });
}
