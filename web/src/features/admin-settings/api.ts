import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { useSession } from '@/app/session';

/** Active admins: who the owner can hand the workspace to. */
export function useActiveAdmins() {
  return useQuery({
    queryKey: ['admin', 'users', { role: 'admin', status: 'active', pageSize: 100 }],
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/admin/users', {
          params: { query: { role: 'admin', status: 'active', pageSize: 100 } },
        }),
      ).items,
  });
}

export function useLogoMutations() {
  const session = useSession();
  const refresh = () => session.refreshOrganization();
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('logo', file, file.name);
      unwrap(
        await api.PUT('/api/v1/admin/organization/logo', {
          body: form as unknown as { logo: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/organization/logo'));
    },
    onSuccess: refresh,
  });
  return { upload, remove };
}

/** Hands the workspace to another admin; the caller becomes an admin. */
export function useTransferOwnership() {
  const session = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      unwrap(await api.POST('/api/v1/admin/organization/transfer-ownership', { body: { userId } }));
      await Promise.all([session.refreshUser(), session.refreshOrganization()]);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
}

/** Schedules the workspace for deletion; the session then shows the pending-deletion page. */
export function useRequestDeletion() {
  const session = useSession();
  return useMutation({
    mutationFn: async (body: { password: string; confirmSlug: string }) => {
      unwrap(await api.POST('/api/v1/admin/organization/deletion', { body }));
      await session.refreshOrganization();
    },
  });
}
