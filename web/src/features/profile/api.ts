import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { useSession } from '@/app/session';

export interface ContactDetails {
  phone: string | null;
  extension: string | null;
  location: string | null;
}

/** Saves phone, extension and location; the directory shows the new values at once. */
export function useUpdateContact(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: ContactDetails) =>
      unwrap(await api.PATCH('/api/v1/me/profile', { body })),
    onSuccess: (profile) => {
      queryClient.setQueryData(['directory', 'profile', userId], profile);
      void queryClient.invalidateQueries({ queryKey: ['directory'] });
    },
  });
}

/** Uploads or removes the photo, then refreshes the signed-in user so the top bar follows. */
export function useAvatar() {
  const queryClient = useQueryClient();
  const session = useSession();
  const after = async () => {
    await session.refreshUser();
    void queryClient.invalidateQueries({ queryKey: ['directory'] });
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('avatar', file, file.name);
      return unwrap(
        await api.PUT('/api/v1/me/avatar', {
          body: form as unknown as { avatar: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },
    onSuccess: after,
  });
  const remove = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/me/avatar'));
    },
    onSuccess: after,
  });
  return { upload, remove };
}

/** Changes the password; the API ends other sessions and returns a fresh one for this device. */
export function useChangePassword() {
  const session = useSession();
  return useMutation({
    mutationFn: async (body: { currentPassword: string; newPassword: string }) => {
      const fresh = unwrap(await api.POST('/api/v1/auth/change-password', { body }));
      await session.signIn(fresh);
    },
  });
}

export const ACCOUNT_DELETED = 'Your account has been deleted.';

/** Deletes the signed-in account (the password is asked again), then signs out here. */
export function useDeleteAccount() {
  const session = useSession();
  return useMutation({
    mutationFn: async (password: string) => {
      unwrap(await api.DELETE('/api/v1/me', { body: { password } }));
      await session.signOut({ notice: ACCOUNT_DELETED, force: true });
    },
  });
}
