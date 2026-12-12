import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  api,
  lastRefreshProblem,
  onSignedOut,
  refreshSession,
  tokenStore,
  unwrap,
} from '@/api/client';
import type { ApiError } from '@/api/errors';
import type { Organization, PublicUser, Session } from '@/api/types';

export type ClosedReason = 'suspended' | 'expired' | 'pendingDeletion';

export interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  user?: PublicUser;
  organization?: Organization;
  /** Why the session's workspace refused it, when it did. */
  closed?: ClosedReason;
  /** True after the person signed out themselves (no "return to this page" afterwards). */
  signedOutByChoice?: boolean;
  /** Said on the sign-in page after signing out, such as "Your account has been deleted." */
  notice?: string;
}

export interface SessionValue extends SessionState {
  /** Starts a session from a login-shaped answer (login, verify, demo, persona switch). */
  signIn(session: SignedIn): Promise<Organization>;
  refreshUser(): Promise<void>;
  signOut(options?: { notice?: string }): Promise<void>;
  signOutEverywhere(): Promise<void>;
}

type SignedIn = Pick<Session, 'user' | 'accessToken'>;

const SessionContext = createContext<SessionValue | null>(null);

/** A session to start from instead of restoring one (tests). */
export const InitialSessionContext = createContext<SessionState | undefined>(undefined);

const CLOSED: Record<string, ClosedReason> = {
  WORKSPACE_SUSPENDED: 'suspended',
  WORKSPACE_EXPIRED: 'expired',
  WORKSPACE_PENDING_DELETION: 'pendingDeletion',
};

const closedFrom = (problem: ApiError | null): ClosedReason | undefined =>
  problem ? CLOSED[problem.code] : undefined;

async function loadOrganization(): Promise<Organization> {
  return unwrap(await api.GET('/api/v1/organization'));
}

/** Restores the session from the refresh cookie, once per page load. */
async function restore(): Promise<SessionState> {
  try {
    const session = await refreshSession();
    if (!session) return { status: 'signedOut', closed: closedFrom(lastRefreshProblem()) };
    return { status: 'signedIn', user: session.user, organization: await loadOrganization() };
  } catch {
    tokenStore.set(null);
    return { status: 'signedOut' };
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const initial = useContext(InitialSessionContext);
  const [state, setState] = useState<SessionState>(initial ?? { status: 'loading' });
  const queryClient = useQueryClient();

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    void restore().then((restored) => {
      if (!cancelled) setState(restored);
    });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  useEffect(
    () =>
      onSignedOut(() => {
        queryClient.clear();
        setState({ status: 'signedOut', closed: closedFrom(lastRefreshProblem()) });
      }),
    [queryClient],
  );

  const signIn = useCallback(
    async (session: SignedIn) => {
      tokenStore.set(session.accessToken);
      const organization = await loadOrganization();
      queryClient.clear();
      setState({ status: 'signedIn', user: session.user, organization });
      return organization;
    },
    [queryClient],
  );

  const refreshUser = useCallback(async () => {
    const { user } = unwrap(await api.GET('/api/v1/auth/me'));
    setState((current) => ({ ...current, user }));
  }, []);

  const finishSignOut = useCallback(
    (notice?: string) => {
      tokenStore.set(null);
      queryClient.clear();
      setState({ status: 'signedOut', signedOutByChoice: true, ...(notice ? { notice } : {}) });
    },
    [queryClient],
  );

  const signOut = useCallback(
    async (options?: { notice?: string }) => {
      try {
        await api.POST('/api/v1/auth/logout');
      } catch {
        // Signed out on this device either way; the cookie expires on its own.
      }
      finishSignOut(options?.notice);
    },
    [finishSignOut],
  );

  const signOutEverywhere = useCallback(async () => {
    unwrap(await api.POST('/api/v1/auth/logout-all'));
    finishSignOut();
  }, [finishSignOut]);

  const value = useMemo(
    () => ({ ...state, signIn, refreshUser, signOut, signOutEverywhere }),
    [state, signIn, refreshUser, signOut, signOutEverywhere],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}

/** The signed-in workspace; only for pages behind RequireSession. */
export function useWorkspace(): Organization {
  const { organization } = useSession();
  if (!organization) throw new Error('useWorkspace needs a signed-in workspace');
  return organization;
}

/** The signed-in person; only for pages behind RequireSession. */
export function useUser(): PublicUser {
  const { user } = useSession();
  if (!user) throw new Error('useUser needs a signed-in person');
  return user;
}
