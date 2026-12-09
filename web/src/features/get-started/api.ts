import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

const peopleCountKey = ['admin', 'users', 'count'] as const;

/** How many people the workspace has, counting the owner. */
export function usePeopleCount() {
  return useQuery({
    queryKey: peopleCountKey,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/users', { params: { query: { pageSize: 1 } } })).total,
  });
}

export interface InviteValues {
  fullName: string;
  email: string;
  role: 'employee' | 'admin';
}

/** Creates the person and emails them a link to choose a password. */
export function useInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: InviteValues) =>
      unwrap(await api.POST('/api/v1/admin/users', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
}
