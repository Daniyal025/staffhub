import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { defaultHandlers } from './contracts';
import { problem } from './fixtures';

/** A visitor with no session: refresh is refused, sign-out always works. */
const sessionHandlers = [
  http.post('/api/v1/auth/refresh', () => problem(401, 'REFRESH_INVALID')),
  http.post('/api/v1/auth/logout', () => new HttpResponse(null, { status: 204 })),
  http.post('/api/v1/auth/logout-all', () => new HttpResponse(null, { status: 204 })),
];

/**
 * The mock API for every test. It answers the committed API contract fixtures by default;
 * tests add or override handlers with server.use(...). Unmatched requests fail the test.
 */
export const server = setupServer(...sessionHandlers, ...defaultHandlers);
