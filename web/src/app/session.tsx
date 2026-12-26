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
import { ApiError, isApiError } from '@/api/errors';
import type { Organization, PublicUser, Session } from '@/api/types';
import { productName } from '@/lib/product';

export type ClosedReason = 'suspended' | 'expired' | 'pendingDeletion';

export interface SessionState {
  /** unreachable: the API could not be reached when restoring the session. */
  status: 'loading' | 'signedOut' | 'signedIn' | 'unreachable';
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
  /** Reloads the workspace (name, logo, status) after a change to it. */
  refreshOrganization(): Promise<void>;
  /**
   * Revokes the session on the server, then here. Rejects, and stays signed in, when the server
   * can't be reached, unless force is set (the account is already gone).
   */
  signOut(options?: { notice?: string; force?: boolean }): Promise<void>;
  /** Tries to restore the session again after the API could not be reached. */
  retry: () => void;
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
  } catch (error) {
    tokenStore.set(null);
    return unreachable(error) ? { status: 'unreachable' } : { status: 'signedOut' };
  }
}

/** A network failure or a server error: the API is down, not the session gone. */
function unreachable(error: unknown): boolean {
  return isApiError(error) && (error.code === 'NETWORK' || error.status >= 500);
}

export const SIGN_OUT_FAILED = `Sign-out didn't reach ${productName}. Check your connection and try again.`;

export function SessionProvider({ children }: { children: ReactNode }) {
  const initial = useContext(InitialSessionContext);
  const [state, setState] = useState<SessionState>(initial ?? { status: 'loading' });
  const queryClient = useQueryClient();

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    void restore().then((restored) => {
      if (!cancelled) setState(restored);
    });
    return () => {
      cancelled = true;
    };
  }, [initial, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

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

  const refreshOrganization = useCallback(async () => {
    const organization = await loadOrganization();
    setState((current) => ({ ...current, organization }));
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
    async (options?: { notice?: string; force?: boolean }) => {
      try {
        const { response } = await api.POST('/api/v1/auth/logout');
        if (response.status >= 500)
          throw new ApiError({ status: response.status, code: 'INTERNAL' });
      } catch (error) {
        // A cookie left valid on a shared computer would sign the next person back in.
        if (!options?.force) throw error;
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
    () => ({
      ...state,
      signIn,
      refreshUser,
      refreshOrganization,
      signOut,
      signOutEverywhere,
      retry,
    }),
    [state, signIn, refreshUser, refreshOrganization, signOut, signOutEverywhere, retry],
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
