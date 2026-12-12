import { delay, http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import {
  api,
  onSignedOut,
  refreshSession,
  resetClientForTests,
  tokenStore,
  unwrap,
} from './client';
import { ApiError } from './errors';

const USER = {
  id: '2672652e-205e-4d37-8a21-5f370c74195d',
  email: 'sam@acme.test',
  fullName: 'Sam Rivera',
  role: 'employee',
  departmentId: null,
  jobTitle: 'Analyst',
  avatarUrl: null,
};
const session = (accessToken: string) => ({
  user: USER,
  accessToken,
  accessTokenExpiresAt: '2026-12-09T10:00:00.000Z',
  refreshTokenExpiresAt: '2026-12-23T09:00:00.000Z',
});
const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: 'about:blank', title: code, status, code, requestId: 'req-1', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );

/** Answers 401 TOKEN_EXPIRED to the old token and 200 to the refreshed one. */
const guarded =
  (body: object) =>
  ({ request }: { request: Request }) =>
    request.headers.get('Authorization') === 'Bearer fresh'
      ? HttpResponse.json(body)
      : problem(401, 'TOKEN_EXPIRED');

let refreshCalls = 0;
const refreshWith = (...answers: (() => Response)[]) =>
  http.post('/api/v1/auth/refresh', async () => {
    const answer = answers[Math.min(refreshCalls, answers.length - 1)];
    refreshCalls += 1;
    await delay(10);
    return answer!();
  });

beforeEach(() => {
  resetClientForTests();
  refreshCalls = 0;
  tokenStore.set('stale');
});

describe('api client', () => {
  it('sends the in-memory access token as a bearer token', async () => {
    let seen: string | null = null;
    server.use(
      http.get('/api/v1/auth/me', ({ request }) => {
        seen = request.headers.get('Authorization');
        return HttpResponse.json({ user: USER });
      }),
    );
    await api.GET('/api/v1/auth/me');
    expect(seen).toBe('Bearer stale');
  });

  it('on a 401 TOKEN_EXPIRED it refreshes once and retries the request', async () => {
    server.use(
      http.get('/api/v1/auth/me', guarded({ user: USER })),
      refreshWith(() => HttpResponse.json(session('fresh'))),
    );
    expect(unwrap(await api.GET('/api/v1/auth/me'))).toMatchObject({ user: { id: USER.id } });
    expect(refreshCalls).toBe(1);
    expect(tokenStore.get()).toBe('fresh');
  });

  it('three requests failing together share one refresh, and a POST body is resent intact', async () => {
    const postBodies: unknown[] = [];
    server.use(
      http.get('/api/v1/auth/me', guarded({ user: USER })),
      http.get('/api/v1/notifications/unread-count', guarded({ count: 2 })),
      http.post('/api/v1/leave/requests', async ({ request }) => {
        postBodies.push(await request.json());
        return guarded({ id: 'r1' })({ request });
      }),
      refreshWith(() => HttpResponse.json(session('fresh'))),
    );
    const body = {
      leaveTypeId: '7b0c5a8e-4f7e-4a59-9a39-6f0f0c3c1e11',
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      halfDay: false,
      reason: 'Family visit',
    };
    const [me, count, created] = await Promise.all([
      api.GET('/api/v1/auth/me'),
      api.GET('/api/v1/notifications/unread-count'),
      api.POST('/api/v1/leave/requests', { body }),
    ]);
    expect(refreshCalls).toBe(1);
    expect(me.response.status).toBe(200);
    expect(count.response.status).toBe(200);
    expect(created.response.status).toBe(200);
    expect(postBodies).toEqual([body, body]);
  });

  it('REFRESH_RACE is retried once, then succeeds', async () => {
    server.use(
      http.get('/api/v1/auth/me', guarded({ user: USER })),
      refreshWith(
        () => problem(401, 'REFRESH_RACE'),
        () => HttpResponse.json(session('fresh')),
      ),
    );
    expect(unwrap(await api.GET('/api/v1/auth/me'))).toMatchObject({ user: { id: USER.id } });
    expect(refreshCalls).toBe(2);
  });

  it('a refresh that fails signs out: listeners fire and the token is cleared', async () => {
    const signedOut = vi.fn();
    const stop = onSignedOut(signedOut);
    server.use(
      http.get('/api/v1/auth/me', guarded({ user: USER })),
      refreshWith(() => problem(401, 'REFRESH_EXPIRED')),
    );
    const result = await api.GET('/api/v1/auth/me');
    expect(() => unwrap(result)).toThrow(ApiError);
    expect(signedOut).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeNull();
    stop();
  });

  it('a 401 for a wrong password is not treated as an expired session', async () => {
    server.use(
      http.post('/api/v1/auth/change-password', () => problem(400, 'PASSWORD_INCORRECT')),
      http.post('/api/v1/auth/login', () => problem(401, 'INVALID_CREDENTIALS')),
      refreshWith(() => HttpResponse.json(session('fresh'))),
    );
    const result = await api.POST('/api/v1/auth/login', {
      body: { workspace: 'acme', email: 'sam@acme.test', password: 'wrong-password' },
    });
    expect(result.response.status).toBe(401);
    expect(refreshCalls).toBe(0);
  });

  it('a problem response becomes an ApiError with status, code and field errors', async () => {
    server.use(
      http.post('/api/v1/leave/requests', () =>
        problem(400, 'VALIDATION_FAILED', {
          detail: 'Check the highlighted fields',
          errors: [{ path: 'endDate', message: 'Must be on or after the start date' }],
        }),
      ),
    );
    const result = await api.POST('/api/v1/leave/requests', {
      body: {
        leaveTypeId: '7b0c5a8e-4f7e-4a59-9a39-6f0f0c3c1e11',
        startDate: '2026-12-16',
        endDate: '2026-12-14',
      },
    });
    let error: unknown;
    try {
      unwrap(result);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      detail: 'Check the highlighted fields',
      errors: [{ path: 'endDate', message: 'Must be on or after the start date' }],
      requestId: 'req-1',
    });
  });

  it('a network failure becomes ApiError status 0 code NETWORK', async () => {
    server.use(http.get('/api/v1/auth/me', () => HttpResponse.error()));
    await expect(api.GET('/api/v1/auth/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('refresh sends credentials same-origin and no X-Client-Type header', async () => {
    let credentials: string | undefined;
    let clientType: string | null = 'unset';
    server.use(
      http.post('/api/v1/auth/refresh', ({ request }) => {
        credentials = request.credentials;
        clientType = request.headers.get('X-Client-Type');
        return HttpResponse.json(session('fresh'));
      }),
    );
    expect(await refreshSession()).toMatchObject({ accessToken: 'fresh' });
    expect(credentials).toBe('same-origin');
    expect(clientType).toBeNull();
  });

  it('a refresh refused with 403 returns no session and keeps the problem', async () => {
    const { lastRefreshProblem } = await import('./client');
    server.use(http.post('/api/v1/auth/refresh', () => problem(403, 'WORKSPACE_SUSPENDED')));
    expect(await refreshSession()).toBeNull();
    expect(lastRefreshProblem()?.code).toBe('WORKSPACE_SUSPENDED');
  });
});
