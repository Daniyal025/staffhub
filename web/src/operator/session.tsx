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
import { unwrap } from '@/api/client';
import { onOperatorEnded, operatorApi, operatorTokenStore } from './client';

export const OPERATOR_SESSION_ENDED = 'Your operator session ended. Sign in again.';

export interface OperatorLogin {
  email: string;
  password: string;
  totp: string;
}

export interface OperatorSessionValue {
  status: 'signedOut' | 'signedIn';
  email?: string;
  /** Said on the sign-in page after the API refused the token mid-use. */
  endedNotice?: string;
  signIn(body: OperatorLogin): Promise<void>;
  signOut(): void;
}

const OperatorSessionContext = createContext<OperatorSessionValue | null>(null);

export function OperatorSessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<
    Pick<OperatorSessionValue, 'status' | 'email' | 'endedNotice'>
  >(() => ({ status: operatorTokenStore.get() ? 'signedIn' : 'signedOut' }));

  useEffect(
    () =>
      onOperatorEnded(() => {
        queryClient.removeQueries({ queryKey: ['operator'] });
        setState({ status: 'signedOut', endedNotice: OPERATOR_SESSION_ENDED });
      }),
    [queryClient],
  );

  const signIn = useCallback(async (body: OperatorLogin) => {
    const session = unwrap(await operatorApi.POST('/api/v1/operator/auth/login', { body }));
    operatorTokenStore.set(session.accessToken);
    const me = unwrap(await operatorApi.GET('/api/v1/operator/auth/me'));
    setState({ status: 'signedIn', email: me.email });
  }, []);

  const signOut = useCallback(() => {
    operatorTokenStore.set(null);
    queryClient.removeQueries({ queryKey: ['operator'] });
    setState({ status: 'signedOut' });
  }, [queryClient]);

  const value = useMemo(() => ({ ...state, signIn, signOut }), [state, signIn, signOut]);
  return (
    <OperatorSessionContext.Provider value={value}>{children}</OperatorSessionContext.Provider>
  );
}

export function useOperatorSession(): OperatorSessionValue {
  const value = useContext(OperatorSessionContext);
  if (!value) throw new Error('useOperatorSession must be used inside OperatorSessionProvider');
  return value;
}
