import createClient from 'openapi-fetch';
import { ApiError } from './errors';
import type { paths } from './schema';
import type { Session } from './types';

/** The access token lives only in memory; the refresh token is an httpOnly cookie. */
let accessToken: string | null = null;
export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token;
  },
};

const signedOutListeners = new Set<() => void>();

/** Called when a request finds the session gone and a refresh cannot restore it. */
export function onSignedOut(listener: () => void): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

let refreshing: Promise<Session | null> | null = null;
let refreshProblem: ApiError | null = null;

/** Why the last refresh was refused (e.g. WORKSPACE_SUSPENDED), or null. */
export function lastRefreshProblem(): ApiError | null {
  return refreshProblem;
}

const REFRESH_URL = '/api/v1/auth/refresh';

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function send(input: Request): Promise<Response> {
  try {
    return await fetch(input);
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK' });
  }
}

async function refreshOnce(): Promise<Session | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await send(
      new Request(new URL(REFRESH_URL, location.origin), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
    if (response.ok) {
      const session = (await response.json()) as Session;
      tokenStore.set(session.accessToken);
      refreshProblem = null;
      return session;
    }
    const error = ApiError.from(await readBody(response), response.status);
    // Another tab rotated the cookie at the same moment: its new cookie is now set, so try once more.
    if (error.code === 'REFRESH_RACE' && attempt === 0) continue;
    if (response.status === 401 || response.status === 403) {
      tokenStore.set(null);
      refreshProblem = error;
      return null;
    }
    throw error;
  }
  return null;
}

/**
 * Exchanges the refresh cookie for a new session. Concurrent callers share one request.
 * Resolves null when the session is gone; rejects when the API could not be reached.
 */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= refreshOnce().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

const EXPIRED_CODES = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'UNAUTHENTICATED']);
/** A signed-in request refused for good: the workspace closed or the account was disabled. */
const SESSION_CLOSED_CODES = new Set([
  'WORKSPACE_SUSPENDED',
  'WORKSPACE_EXPIRED',
  'WORKSPACE_PENDING_DELETION',
  'ACCOUNT_DISABLED',
]);

function endSession(problem: ApiError | null): void {
  tokenStore.set(null);
  refreshProblem = problem;
  signedOutListeners.forEach((listener) => {
    listener();
  });
}

function withToken(request: Request): { request: Request; token: string | null } {
  const token = tokenStore.get();
  if (token) request.headers.set('Authorization', `Bearer ${token}`);
  return { request, token };
}

/** fetch for the API client: adds the token, and on an expired token refreshes once and retries. */
export async function authFetch(input: Request): Promise<Response> {
  const spare = input.clone();
  const first = withToken(input);
  const response = await send(first.request);
  if (response.status !== 401 && response.status !== 403) return response;

  const problem = ApiError.from(await readBody(response.clone()), response.status);
  // A demo that expired (or a workspace suspended) while open: its access token still verifies,
  // so every request says so until the session ends here.
  if (first.token && SESSION_CLOSED_CODES.has(problem.code)) {
    endSession(problem);
    return response;
  }
  if (response.status !== 401 || !EXPIRED_CODES.has(problem.code)) return response;

  // Another request may already have refreshed while this one was in flight.
  const current = tokenStore.get();
  const renewed =
    current && current !== first.token ? current : (await refreshSession())?.accessToken;
  if (!renewed) {
    endSession(lastRefreshProblem());
    return response;
  }
  return send(withToken(spare).request);
}

export const api = createClient<paths>({
  baseUrl: typeof location === 'undefined' ? '' : location.origin,
  fetch: authFetch,
});

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** The data of a successful call; throws ApiError for a failed one. */
export function unwrap<T>(result: FetchResult<T>): T {
  if (!result.response.ok) throw ApiError.from(result.error, result.response.status);
  return result.data as T;
}

/** Clears module state between tests. */
export function resetClientForTests(): void {
  accessToken = null;
  refreshing = null;
  refreshProblem = null;
  signedOutListeners.clear();
}
