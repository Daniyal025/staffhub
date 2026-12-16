import createClient from 'openapi-fetch';
import { ApiError } from '@/api/errors';
import type { paths } from '@/api/schema';

/**
 * The operator's bearer token, in memory only: the API has no operator refresh, so reloading the
 * page signs the operator out. It is kept apart from the workspace token and only this client
 * sends it.
 */
let operatorToken: string | null = null;
export const operatorTokenStore = {
  get: (): string | null => operatorToken,
  set: (token: string | null): void => {
    operatorToken = token;
  },
};

const endedListeners = new Set<() => void>();

/** Called when the operator API refuses the token (expired or revoked). */
export function onOperatorEnded(listener: () => void): () => void {
  endedListeners.add(listener);
  return () => endedListeners.delete(listener);
}

/** fetch for the operator client: adds the operator token; a 401 ends the operator session. */
export async function operatorFetch(input: Request): Promise<Response> {
  const token = operatorTokenStore.get();
  if (token) input.headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(input);
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK' });
  }
  if (response.status === 401 && token) {
    operatorTokenStore.set(null);
    endedListeners.forEach((listener) => {
      listener();
    });
  }
  return response;
}

export const operatorApi = createClient<paths>({
  baseUrl: typeof location === 'undefined' ? '' : location.origin,
  fetch: operatorFetch,
});

/** Clears module state between tests. */
export function resetOperatorClientForTests(): void {
  operatorToken = null;
  endedListeners.clear();
}
