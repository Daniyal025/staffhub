import { z } from 'zod';
import { bearerSecurity, problemResponses, refreshCookie, registry } from '../../openapi/registry';
import {
  changePasswordBody,
  loginBody,
  meResponse,
  refreshRequest,
  sessionResponse,
} from './auth.schemas';

export const clientType = z.object({
  'X-Client-Type': z.enum(['mobile']).optional().meta({
    description: 'Send "mobile" to receive the refresh token in the body instead of a cookie.',
  }),
});

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const session = { description: 'Signed in', ...json(sessionResponse) };
const tags = ['Auth'];

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/login',
  tags,
  summary: 'Sign in to a workspace with email and password',
  description:
    'Answers 404 WORKSPACE_NOT_FOUND for a workspace that does not exist or is not open, and 403 WORKSPACE_SUSPENDED for a suspended one.',
  request: { headers: clientType, body: json(loginBody) },
  responses: { 200: session, ...problemResponses(400, 401, 403, 404, 429) },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/refresh',
  tags,
  summary: 'Rotate the refresh token and get a new access token',
  description:
    'Each refresh token works once. Reusing one more than 30 s after rotation revokes the whole session (REFRESH_REUSED); within 30 s it returns REFRESH_RACE so the client can retry with the newer token. A session whose workspace has closed answers 403: WORKSPACE_SUSPENDED for a suspended workspace, WORKSPACE_EXPIRED for a sandbox past its lifetime. The tokens are kept, so the session works again if a suspended workspace is restored.',
  security: [{ [refreshCookie.name]: [] }, {}],
  request: { headers: clientType, body: { ...json(refreshRequest), required: false } },
  responses: { 200: session, ...problemResponses(400, 401, 403) },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/logout',
  tags,
  summary: 'End the current session (idempotent)',
  request: { headers: clientType, body: { ...json(refreshRequest), required: false } },
  responses: { 204: { description: 'Signed out' } },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/logout-all',
  tags,
  summary: 'End every session for the current user',
  security: bearerSecurity,
  responses: { 204: { description: 'All sessions ended' }, ...problemResponses(401) },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/me',
  tags,
  summary: 'The signed-in user',
  security: bearerSecurity,
  responses: {
    200: { description: 'Current user', ...json(meResponse) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/change-password',
  tags,
  summary: 'Change password; ends all other sessions and returns a new one',
  security: bearerSecurity,
  request: { headers: clientType, body: json(changePasswordBody) },
  responses: { 200: session, ...problemResponses(400, 401, 403, 429) },
});
