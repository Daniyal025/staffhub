import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export function useDepartments() {
  return useQuery({
    queryKey: ['departments'],
    queryFn: async () => unwrap(await api.GET('/api/v1/departments')).items,
  });
}

export function useDepartment(slug: string) {
  return useQuery({
    queryKey: ['department', slug],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/departments/{slug}', { params: { path: { slug } } })),
  });
}
