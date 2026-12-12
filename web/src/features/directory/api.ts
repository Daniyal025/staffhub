import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export interface DirectoryParams {
  page?: number;
  pageSize?: number;
  q?: string;
  departmentId?: string;
}

export function useDirectory(params: DirectoryParams) {
  return useQuery({
    queryKey: ['directory', params],
    placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.GET('/api/v1/directory', { params: { query: params } })),
  });
}

export function useProfile(id: string) {
  return useQuery({
    queryKey: ['directory', 'profile', id],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/directory/{id}', { params: { path: { id } } })),
  });
}
