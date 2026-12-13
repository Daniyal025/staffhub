import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type Department = components['schemas']['Department'];
export type DepartmentDetail = components['schemas']['DepartmentPage'];
export type DepartmentLink = components['schemas']['DepartmentLink'];
export type CreateDepartmentRequest = components['schemas']['CreateDepartmentRequest'];
export type UpdateDepartmentRequest = components['schemas']['UpdateDepartmentRequest'];
export type LinkRequest = components['schemas']['UpdateDepartmentLinkRequest'];

export function useAdminDepartments() {
  return useQuery({
    queryKey: ['admin', 'departments'],
    queryFn: async () => unwrap(await api.GET('/api/v1/departments')).items,
  });
}

/** What a department change moves: both lists, its pages, the directory and the counts. */
function invalidateDepartments(queryClient: QueryClient): Promise<unknown> {
  return Promise.all(
    [
      ['admin', 'departments'],
      ['departments'],
      ['department'],
      ['directory'],
      ['admin', 'dashboard'],
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export function useCreateDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateDepartmentRequest) =>
      unwrap(await api.POST('/api/v1/admin/departments', { body })),
    onSuccess: () => invalidateDepartments(queryClient),
  });
}

export function useUpdateDepartment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateDepartmentRequest) =>
      unwrap(await api.PATCH('/api/v1/admin/departments/{id}', { params: { path: { id } }, body })),
    onSuccess: () => invalidateDepartments(queryClient),
  });
}

export function useDeleteDepartment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/departments/{id}', { params: { path: { id } } }));
    },
    onSuccess: () => {
      // The department's own page is gone: drop it rather than refetch a 404.
      queryClient.removeQueries({ queryKey: ['department'] });
      return invalidateDepartments(queryClient);
    },
  });
}

/** Quick link writes; each one refreshes the department pages that show the links. */
export function useLinkMutations(departmentId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['department'] });
  const path = (linkId: string) => ({ path: { id: departmentId, linkId } });

  const create = useMutation({
    mutationFn: async (body: { label: string; url: string; position: number }) =>
      unwrap(
        await api.POST('/api/v1/admin/departments/{id}/links', {
          params: { path: { id: departmentId } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ linkId, body }: { linkId: string; body: LinkRequest }) =>
      unwrap(
        await api.PATCH('/api/v1/admin/departments/{id}/links/{linkId}', {
          params: path(linkId),
          body,
        }),
      ),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (linkId: string) => {
      unwrap(
        await api.DELETE('/api/v1/admin/departments/{id}/links/{linkId}', { params: path(linkId) }),
      );
    },
    onSuccess: refresh,
  });
  /** Swaps two links' positions: the moved link first, then its neighbour, in sequence. */
  const swap = useMutation({
    mutationFn: async ({
      moved,
      neighbour,
    }: {
      moved: DepartmentLink;
      neighbour: DepartmentLink;
    }) => {
      unwrap(
        await api.PATCH('/api/v1/admin/departments/{id}/links/{linkId}', {
          params: path(moved.id),
          body: { position: neighbour.position },
        }),
      );
      unwrap(
        await api.PATCH('/api/v1/admin/departments/{id}/links/{linkId}', {
          params: path(neighbour.id),
          body: { position: moved.position },
        }),
      );
    },
    onSettled: refresh,
  });
  return { create, update, remove, swap };
}
