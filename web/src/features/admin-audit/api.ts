import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export interface AuditLogParams {
  page?: number;
  pageSize?: number;
  entityType?: string;
  actorId?: string;
  from?: string;
  to?: string;
}

export const AUDIT_PAGE_SIZE = 20;

export function useAuditLog(params: AuditLogParams) {
  return useQuery({
    queryKey: ['admin', 'audit-log', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/audit-log', { params: { query: params } })),
  });
}
