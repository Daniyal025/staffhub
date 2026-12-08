import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import { sessionResponse } from '../auth/auth.schemas';
import { sandboxPersonaBody } from './sandbox.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });

registry.registerPath({
  method: 'post',
  path: '/api/v1/sandbox/persona',
  tags: ['Sandboxes'],
  summary: 'Switch between the demo owner and the demo employee',
  description:
    'Demo workspaces only. Signs you in as admin@staffhub.test (the owner) or employee@staffhub.test in the same workspace and answers with a session like login: web clients get the refresh token as the staffhub_rt cookie, clients sending X-Client-Type: mobile get it in the body. A real workspace answers 403 NOT_A_SANDBOX; an expired sandbox 403 WORKSPACE_EXPIRED.',
  security: bearerSecurity,
  request: { body: json(sandboxPersonaBody) },
  responses: {
    200: { description: 'Signed in as the chosen persona', ...json(sessionResponse) },
    ...problemResponses(400, 401, 403),
  },
});
