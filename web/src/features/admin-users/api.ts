import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type AdminUser = components['schemas']['AdminUser'];
export type CreateAdminUserRequest = components['schemas']['CreateAdminUserRequest'];
export type UpdateAdminUserRequest = components['schemas']['UpdateAdminUserRequest'];

export interface AdminUsersParams {
  page?: number;
  pageSize?: number;
  search?: string;
  departmentId?: string;
  role?: 'employee' | 'admin';
  status?: 'active' | 'inactive' | 'all';
}

export const USERS_PAGE_SIZE = 20;

export function useAdminUsers(params: AdminUsersParams) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/users', { params: { query: params } })),
  });
}

export function useAdminUser(id: string) {
  return useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/users/{id}', { params: { path: { id } } })),
  });
}

/** Everyone who might be a manager: active people, by name (a workspace has at most 50). */
export function useManagerOptions() {
  return useQuery({
    queryKey: ['admin', 'users', { status: 'active', pageSize: 100 }],
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/admin/users', {
          params: { query: { status: 'active', pageSize: 100 } },
        }),
      ).items,
  });
}

/** What a change to people moves: the admin lists, the directory, departments and counts. */
export function invalidatePeople(queryClient: QueryClient): Promise<unknown> {
  return Promise.all(
    [
      ['admin', 'users'],
      ['admin', 'user'],
      ['directory'],
      ['departments'],
      ['department'],
      ['dashboard'],
      ['admin', 'dashboard'],
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export function useInviteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateAdminUserRequest) =>
      unwrap(await api.POST('/api/v1/admin/users', { body })),
    onSuccess: () => invalidatePeople(queryClient),
  });
}

export function useImportUsers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (users: CreateAdminUserRequest[]) =>
      unwrap(await api.POST('/api/v1/admin/users/import', { body: { users } })).created,
    onSuccess: () => invalidatePeople(queryClient),
  });
}

export function useUpdateUser(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateAdminUserRequest) =>
      unwrap(await api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id } }, body })),
    onSuccess: () => invalidatePeople(queryClient),
  });
}

export function useSetUserActive(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (active: boolean) =>
      unwrap(
        active
          ? await api.POST('/api/v1/admin/users/{id}/reactivate', { params: { path: { id } } })
          : await api.POST('/api/v1/admin/users/{id}/deactivate', { params: { path: { id } } }),
      ),
    onSuccess: () => invalidatePeople(queryClient),
  });
}

export function useSendResetLink(id: string) {
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/api/v1/admin/users/{id}/reset-password', { params: { path: { id } } }),
      ),
  });
}
