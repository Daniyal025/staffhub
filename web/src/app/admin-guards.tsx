import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { api, unwrap } from '@/api/client';
import { useUser } from './session';
import { NoAccessPage } from './NoAccessPage';

/** /admin/*: admins and the owner. Everyone else is told so, and no admin request is sent. */
export function RequireAdmin() {
  const user = useUser();
  return user.role === 'employee' ? <NoAccessPage /> : <Outlet />;
}

/**
 * The owner, for telling admins who can change owner-only settings. The role filter covers
 * employees and admins only, and a workspace has at most 50 active people, so one page of 100
 * holds the owner.
 */
export function useWorkspaceOwner(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'users', 'owner'],
    enabled,
    queryFn: async () => {
      const page = unwrap(
        await api.GET('/api/v1/admin/users', {
          params: { query: { status: 'active', pageSize: 100 } },
        }),
      );
      return page.items.find((person) => person.role === 'owner') ?? null;
    },
  });
}

/** Says who the owner is, for an admin looking at an owner-only setting. */
export function OwnerOnlyNotice({ what = 'change these settings' }: { what?: string }) {
  const owner = useWorkspaceOwner();
  const name = owner.data?.fullName;
  return (
    <p className="rounded-control border border-line bg-surface px-3 py-2 text-ink-muted">
      {name ? `Only the owner, ${name}, can ${what}.` : `Only the workspace owner can ${what}.`}
    </p>
  );
}

/** Owner-only pages: admins see who the owner is instead; children render for the owner. */
export function RequireOwner({ fallback }: { fallback?: ReactNode }) {
  const user = useUser();
  if (user.role === 'owner') return <Outlet />;
  return fallback ?? <OwnerOnlyNotice />;
}
